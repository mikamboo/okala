/**
 * The agent's end of the exchange with the spine. Runs as `okala-agent`, so
 * whatever it is tricked into reading or running, it can only reach what the
 * agent already could. The agent's files, clone and worktrees live under its
 * own `~/.okala/<owner>/<repo>/`.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ExchangeError, type Frame } from "./frame.js";
import { addWorktree, createBundle, git, hasCommit, headSha, importBundle, isClean, removeWorktree, resetTo, resolveCommit, updateRef } from "./git.js";
import { jobStore } from "./job-store.js";

export const shaSchema = z.string().regex(/^[0-9a-f]{40}$/);
const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const branch = z.string().regex(/^agent\/[a-z0-9][a-z0-9-]*$/);
const baseRef = z.string().regex(/^refs\/remotes\/origin\/[\w][\w./-]*$/);
const slug = z.string().regex(/^[\w-][\w.-]*$/);
const path = z.string().min(1);

const repo = { owner: slug, repo: slug };

export const requestSchema = z.discriminatedUnion("op", [
  /** The newest base commit the agent's clone holds, to size the next bundle. */
  z.object({ op: z.literal("tip"), ...repo, baseRef }).strict(),
  /** Creates the job's worktree on `branch` at `head`. */
  z.object({ op: z.literal("open"), ...repo, id, branch, head: shaSchema, baseRef, base: shaSchema }).strict(),
  z.object({ op: z.literal("close"), ...repo, id, branch }).strict(),
  /** The commits of the worktree's HEAD beyond `have`. */
  z.object({ op: z.literal("collect"), ...repo, id, have: z.array(shaSchema) }).strict(),
  /** Moves the worktree to the spine's commit and refreshes the base. */
  z.object({ op: z.literal("deliver"), ...repo, id, head: shaSchema, baseRef, base: shaSchema }).strict(),
  z.object({ op: z.literal("read"), ...repo, id, path }).strict(),
  z.object({ op: z.literal("write"), ...repo, id, path }).strict(),
  z.object({ op: z.literal("move"), ...repo, id, from: path, to: path }).strict(),
]);

export type ExchangeRequest = z.infer<typeof requestSchema>;

/** Serves one request with the rights of the current OS user, under `home`. */
export async function serveExchange(home: string, frame: Frame): Promise<{ head: unknown; payload?: Buffer }> {
  const parsed = requestSchema.safeParse(frame.head);
  if (!parsed.success) throw new ExchangeError(`invalid request: ${z.prettifyError(parsed.error)}`);
  const request = parsed.data;
  const store = jobStore({ home, owner: request.owner, repo: request.repo });
  const clone = join(store.root, "repo");
  const worktree = (job: string): string => join(store.root, "worktrees", job);
  const receive = async (cwd: string, shas: readonly string[]): Promise<void> => {
    if (frame.payload.length > 0) await importBundle(cwd, frame.payload);
    for (const sha of shas) if (!(await hasCommit(cwd, sha))) throw new ExchangeError(`commit ${sha} was not sent`);
  };

  switch (request.op) {
    case "tip": {
      await mkdir(clone, { recursive: true });
      await git(clone, ["init", "--quiet"]);
      return { head: { tip: await resolveCommit(clone, request.baseRef) } };
    }
    case "open": {
      await receive(clone, [request.head, request.base]);
      await updateRef(clone, request.baseRef, request.base);
      await addWorktree(clone, worktree(request.id), request.branch, request.head);
      return { head: { ok: true } };
    }
    case "close": {
      await removeWorktree(clone, worktree(request.id), request.branch);
      await store.remove(request.id);
      return { head: { ok: true } };
    }
    case "collect": {
      const tree = worktree(request.id);
      const head = await headSha(tree);
      const bundle = await createBundle(tree, ["HEAD"], request.have);
      return { head: { head, clean: await isClean(tree) }, ...(bundle === null ? {} : { payload: bundle }) };
    }
    case "deliver": {
      const tree = worktree(request.id);
      await receive(tree, [request.head, request.base]);
      await updateRef(tree, request.baseRef, request.base);
      await resetTo(tree, request.head);
      return { head: { ok: true } };
    }
    case "read": {
      const text = await store.readFile(request.id, request.path);
      return text === null ? { head: { found: false } } : { head: { found: true }, payload: Buffer.from(text, "utf8") };
    }
    case "write":
      await store.writeFile(request.id, request.path, frame.payload.toString("utf8"));
      return { head: { ok: true } };
    case "move":
      await store.moveFile(request.id, request.from, request.to);
      return { head: { ok: true } };
  }
}
