/**
 * Where the agents work, as the spine sees it.
 *
 * - `localAgentSide`: one OS user (the manual setup). Agents write straight
 *   into the job folder and the spine's worktree.
 * - `isolatedAgentSide`: the agents have their own OS user, clone and files.
 *   The spine never opens any of them: it asks `serveExchange`, running as the
 *   agent, and treats every answer as untrusted data (decision 023).
 */
import { join } from "node:path";
import { z } from "zod";
import { shaSchema, type ExchangeRequest } from "./exchange.js";
import { ExchangeError, type Call, type Frame } from "./frame.js";
import { createBundle, hasCommit, headSha, importBundle, isClean, resetTo, resolveCommit } from "./git.js";
import type { JobStore } from "./job-store.js";

export interface AgentSide {
  /** Where the agent finds a file of the job; for messages only. */
  pathOf(id: string, path: string): string;
  /** Where the builder works; for messages only. */
  worktreeOf(id: string): string;
  /** Gives the agents a worktree at the job branch's commit. */
  open(id: string, branch: string): Promise<void>;
  close(id: string, branch: string): Promise<void>;
  /** Brings the builder's commits into the spine's worktree. */
  collect(id: string): Promise<{ readonly clean: boolean }>;
  /** Gives the agents the spine's current commit and base branch. */
  deliver(id: string): Promise<void>;
  /** Reads a file an agent wrote; `null` if it does not exist. */
  readFile(id: string, path: string): Promise<string | null>;
  /** Shows the agents a file the spine just wrote in its own job folder. */
  share(id: string, path: string, content: string): Promise<void>;
  /** Renames a file an agent wrote; no-op if it does not exist. */
  moveFile(id: string, from: string, to: string): Promise<void>;
}

export interface AgentSideOptions {
  readonly store: JobStore;
  /** Parent folder of the spine's own worktrees. */
  readonly worktreesDir: string;
}

export function localAgentSide({ store, worktreesDir }: AgentSideOptions): AgentSide {
  const none = (): Promise<void> => Promise.resolve();
  return {
    pathOf: (id, path) => join(store.jobDir(id), path),
    worktreeOf: (id) => join(worktreesDir, id),
    open: none,
    close: none,
    async collect(id) {
      return { clean: await isClean(join(worktreesDir, id)) };
    },
    deliver: none,
    readFile: (id, path) => store.readFile(id, path),
    share: none,
    moveFile: (id, from, to) => store.moveFile(id, from, to),
  };
}

export interface IsolatedAgentSideOptions extends AgentSideOptions {
  readonly call: Call;
  readonly owner: string;
  readonly repo: string;
  readonly baseBranch: string;
  /** Home folder of the agents' OS user; only ever printed. */
  readonly agentHome: string;
}

/** Largest agent file the spine accepts: these are short Markdown reports. */
const MAX_FILE_BYTES = 1024 * 1024;

const tipSchema = z.object({ tip: shaSchema.nullable() });
const collectSchema = z.object({ head: shaSchema, clean: z.boolean() });
const readSchema = z.object({ found: z.boolean() });
const okSchema = z.object({ ok: z.literal(true) });

export function isolatedAgentSide(options: IsolatedAgentSideOptions): AgentSide {
  const { store, worktreesDir, owner, repo } = options;
  const baseRef = `refs/remotes/origin/${options.baseBranch}`;
  const agentRoot = join(options.agentHome, ".okala", owner, repo);
  const tree = (id: string): string => join(worktreesDir, id);

  const ask = async <T>(schema: z.ZodType<T>, request: ExchangeRequest, payload?: Buffer): Promise<{ head: T; payload: Buffer }> => {
    const answer: Frame = await options.call(request, payload);
    const parsed = schema.safeParse(answer.head);
    if (!parsed.success) throw new ExchangeError(`unexpected answer to ${request.op} from the agent side`);
    return { head: parsed.data, payload: answer.payload };
  };

  /** The spine's commit and base, with the objects the agent's clone lacks. */
  const outgoing = async (id: string): Promise<{ head: string; base: string; bundle: Buffer | undefined }> => {
    const { tip } = (await ask(tipSchema, { op: "tip", owner, repo, baseRef })).head;
    const base = await resolveCommit(tree(id), baseRef);
    if (base === null) throw new ExchangeError(`the spine has no ${baseRef}`);
    const bundle = await createBundle(tree(id), ["HEAD", baseRef], tip === null ? [] : [tip]);
    return { head: await headSha(tree(id)), base, bundle: bundle ?? undefined };
  };

  return {
    pathOf: (id, path) => join(agentRoot, "jobs", id, path),
    worktreeOf: (id) => join(agentRoot, "worktrees", id),

    async open(id, branch) {
      const { head, base, bundle } = await outgoing(id);
      await ask(okSchema, { op: "open", owner, repo, id, branch, head, baseRef, base }, bundle);
    },

    async close(id, branch) {
      await ask(okSchema, { op: "close", owner, repo, id, branch });
    },

    async collect(id) {
      const cwd = tree(id);
      const base = await resolveCommit(cwd, baseRef);
      const have = [await headSha(cwd), ...(base === null ? [] : [base])];
      const { head, payload } = await ask(collectSchema, { op: "collect", owner, repo, id, have });
      if (payload.length > 0) await importBundle(cwd, payload);
      if (!(await hasCommit(cwd, head.head))) throw new ExchangeError(`the agent side announced ${head.head} but did not send it`);
      await resetTo(cwd, head.head);
      return { clean: head.clean };
    },

    async deliver(id) {
      const { head, base, bundle } = await outgoing(id);
      await ask(okSchema, { op: "deliver", owner, repo, id, head, baseRef, base }, bundle);
    },

    async readFile(id, path) {
      const { head, payload } = await ask(readSchema, { op: "read", owner, repo, id, path });
      if (!head.found) return null;
      if (payload.length > MAX_FILE_BYTES) throw new ExchangeError(`${path} is larger than ${String(MAX_FILE_BYTES)} bytes`);
      const text = payload.toString("utf8");
      // The spine keeps what it judged: the agent can rewrite its own copy later.
      await store.writeFile(id, path, text);
      return text;
    },

    async share(id, path, content) {
      await ask(okSchema, { op: "write", owner, repo, id, path }, Buffer.from(content, "utf8"));
    },

    async moveFile(id, from, to) {
      await ask(okSchema, { op: "move", owner, repo, id, from, to });
      await store.moveFile(id, from, to);
    },
  };
}
