/**
 * The spine: `okala job …`. The only code that moves a job, talks to GitHub
 * and pushes. Each call reads its evidence itself (agent files in the job
 * folder, git, GitHub), asks the pure state machine for the move, then
 * applies the side effects: job.json, labels, comments, pushes, merges.
 *
 * Every public method returns one `Outcome` line for the orchestrator. A
 * refusal is a normal answer (the state machine said no), not a crash.
 */
import { join } from "node:path";
import type { OkalaConfig } from "../config/schema.js";
import { parseCommands, type Command } from "../core/commands.js";
import { ContractError, parseAgentOutput, type AgentOutput, type ApproverMeta, type BuilderMeta, type IntakeMeta } from "../core/contract.js";
import { evaluateGuards } from "../core/guards.js";
import { buildIssueMarkdown } from "../core/issue-md.js";
import { route } from "../core/routing.js";
import { advance, newJob, recordGate, reroute, retryPlan, reviseTarget, Refused, type Evidence, type Job } from "../core/state.js";
import { KINDS, type Kind, type PauseCause, type Stage } from "../core/types.js";
import type { GitHubPort, Issue, IssueComment } from "../github/port.js";
import { runChecksGate } from "../io/gate.js";
import {
  addWorktree,
  collectChangeSet,
  fetchRemote,
  hasChanges,
  headSha,
  isAncestor,
  isClean,
  mergeBase,
  pushBranch,
  removeWorktree,
  type RemoteAuth,
} from "../io/git.js";
import type { JobStore } from "../io/job-store.js";

export interface SpineDeps {
  readonly config: OkalaConfig;
  readonly store: JobStore;
  readonly github: GitHubPort;
  /** The spine's own clone of the project. */
  readonly repoDir: string;
  /** Parent folder of the per-job worktrees. */
  readonly worktreesDir: string;
  readonly now: () => string;
  /** Name of the remote-tracking refs (`origin/main`...). */
  readonly remote?: string;
  /** URL and token of every fetch and push; git never uses ambient credentials. */
  readonly remoteAuth: RemoteAuth;
}

export type OutcomeKind = "ok" | "refused" | "waiting";

export interface Outcome {
  readonly kind: OutcomeKind;
  readonly line: string;
}

/** Per-job GitHub bookkeeping, next to job.json. */
interface JobMeta {
  pr: number | null;
  lastCommentId: number;
}

const META_FILE = "github.json";
const HOLD_LABEL = "do-not-merge/hold";
const NEEDS_HUMAN = "needs-human";
const NEEDS_INFO = "needs-info";

const STATUS_LABEL: Partial<Record<Stage, string>> = {
  intake: "status/intake",
  spec: "status/spec",
  design: "status/design",
  build: "status/build",
  gate: "status/build",
  review: "status/review",
  approve: "status/approve",
  merging: "status/approve",
};

/** Parses an agent file, naming the file when it breaks the contract. */
function parseFile(agent: string, path: string, text: string): AgentOutput {
  try {
    return parseAgentOutput(agent, text);
  } catch (error) {
    if (error instanceof ContractError) throw new InvalidAgentFile(path, error.message);
    throw error;
  }
}

function isValid(agent: string, text: string): boolean {
  try {
    parseAgentOutput(agent, text);
    return true;
  } catch (error) {
    if (error instanceof ContractError) return false;
    throw error;
  }
}

export function jobIdFor(issue: number): string {
  return `issue-${String(issue)}`;
}

function bullets(output: AgentOutput): string {
  return output.summary.map((line) => `- ${line}`).join("\n");
}

class Escalate extends Error {
  constructor(
    readonly reason: string,
    readonly options: { readonly gate?: "g1" | "g2" | "g3"; readonly cause?: PauseCause } = {},
  ) {
    super(reason);
  }
}

/** An agent file that breaks the output contract, with its path in the job folder. */
class InvalidAgentFile extends Error {
  constructor(
    readonly file: string,
    readonly detail: string,
  ) {
    super(`invalid agent output in ${file}: ${detail}`);
  }
}

/** The agent that writes `path` in a job folder, per docs/commands.md. */
function agentForFile(path: string): string | undefined {
  const name = path.split("/").at(-1) ?? "";
  if (name === "intake.md") return "intake";
  if (name === "spec.md") return "spec-writer";
  if (name === "design.md") return "architect";
  if (name === "build.md") return "builder";
  if (name === "approve.md") return "approver";
  const review = /^review-([a-z0-9-]+)\.md$/.exec(name);
  return review?.[1] === undefined ? undefined : `reviewer-${review[1]}`;
}

function short(sha: string | undefined): string {
  return sha?.slice(0, 7) ?? "unknown";
}

/** What the owner can reply to a job the spine just paused, matching what `/retry` will do. */
function retryHint(job: Job): string {
  const plan = retryPlan(job, job.gatedSha);
  const revise = reviseTarget(job);
  const reviseText = `**/revise <feedback>** to restart ${revise === "build" ? "the builder" : `at ${revise}`} with your guidance`;
  if (plan.kind === "resume") return `Reply **/retry** to resume at ${plan.to} (round ${String(job.round)}), or ${reviseText}.`;
  if (plan.to === "build") return `Reply ${reviseText}, or **/retry** to start round ${String(job.round + 1)}.`;
  return `Reply **/retry** to restart at ${plan.to}, or ${reviseText}.`;
}

class Waiting extends Error {}

export class Spine {
  private readonly remote: string;

  constructor(private readonly deps: SpineDeps) {
    this.remote = deps.remote ?? "origin";
  }

  private get config(): OkalaConfig {
    return this.deps.config;
  }

  private get baseRef(): string {
    return `${this.remote}/${this.config.baseBranch}`;
  }

  private worktree(id: string): string {
    return join(this.deps.worktreesDir, id);
  }

  private branch(id: string): string {
    return `agent/${id}`;
  }

  // ---------------------------------------------------------------- queries

  /** New issues to create jobs for, then every active job. */
  async queue(): Promise<string[]> {
    const issues = await this.deps.github.listOpenIssues(this.config.queueLabel);
    const jobs = await this.deps.store.list();
    const known = new Set(jobs.map((j) => j.issue));
    const lines = issues
      .filter((issue) => !known.has(issue.number))
      .sort((a, b) => a.number - b.number)
      .map((issue) => `new #${String(issue.number)} ${issue.title}`);
    for (const job of jobs) {
      if (job.stage === "merged" || job.stage === "rejected") continue;
      lines.push(this.describe(job));
    }
    return lines;
  }

  async summary(): Promise<string[]> {
    return (await this.deps.store.list()).map((job) => `${this.describe(job)} cost=$${job.costUsd.toFixed(2)}`);
  }

  async feedback(id: string): Promise<Outcome> {
    const text = await this.deps.store.readFile(id, "feedback.md");
    if (text === null) return { kind: "ok", line: `ok ${id} no feedback` };
    return { kind: "ok", line: `ok ${id} feedback at ${join(this.deps.store.jobDir(id), "feedback.md")}` };
  }

  private describe(job: Job): string {
    const waiting = job.stage === "needs-human" && job.pendingGate !== null ? ` waiting=${job.pendingGate}` : "";
    return `${job.id} ${job.stage} round=${String(job.round)}${waiting}`;
  }

  // -------------------------------------------------------------- mutations

  /** Starts a job for an issue: job.json, issue.md, worktree on `agent/<id>`. */
  async create(issueNumber: number): Promise<Outcome> {
    const id = jobIdFor(issueNumber);
    return this.guard(id, async () => {
      const issue = await this.deps.github.getIssue(issueNumber);
      if (issue.state !== "open") throw new Refused(`issue #${String(issueNumber)} is closed`);
      if (!issue.labels.includes(this.config.queueLabel)) {
        throw new Refused(`issue #${String(issueNumber)} is not labeled ${this.config.queueLabel}`);
      }
      if ((await this.deps.store.list()).some((existing) => existing.id === id)) {
        throw new Refused(`job ${id} already exists`);
      }
      const now = this.deps.now();
      const kind = this.kindFromLabels(issue) ?? "feature";
      const job = newJob({ id, issue: issueNumber, kind, now });
      await this.deps.store.create(job);
      try {
        await this.writeIssue(job, issue);
        await this.writeMeta(id, { pr: null, lastCommentId: await this.latestCommentId(issueNumber) });
        await fetchRemote(this.deps.repoDir, this.remote, this.deps.remoteAuth);
        await addWorktree(this.deps.repoDir, this.worktree(id), this.branch(id), this.baseRef);
        await this.deps.github.addLabels(issueNumber, [STATUS_LABEL.intake ?? "status/intake"]);
      } catch (error) {
        // All or nothing: a half-made job would make every retry say "already exists".
        await this.rollbackCreate(id);
        throw error;
      }
      return { kind: "ok", line: `ok ${id} intake worktree=${this.worktree(id)}` };
    }, false);
  }

  /** Reads intake.md and routes the job (ACCEPT), asks for info or rejects. */
  async route(id: string): Promise<Outcome> {
    return this.guard(id, async () => {
      const job = await this.deps.store.read(id);
      if (job.stage !== "intake") throw new Refused(`${id} is ${job.stage}, not intake`);
      const intake = await this.agentFile(id, "intake.md", "intake");
      const meta = intake.meta;
      if (meta.verdict === "NEEDS-INFO") {
        return this.move(job, "needs-info", { intakeVerdict: "NEEDS-INFO" }, `okala needs more information before it can start:\n\n${bullets(intake)}\n\nReply on this issue; okala resumes on your answer.`);
      }
      if (meta.verdict === "REJECT") {
        return this.move(job, "rejected", { intakeVerdict: "REJECT" }, `okala will not work on this issue:\n\n${bullets(intake)}`);
      }
      // ACCEPT: the contract guarantees risk and kind.
      const risk = meta.risk ?? "high";
      const kind = meta.kind ?? job.kind;
      const decision = route({ risk, kind, surfaces: meta.surfaces }, this.config);
      const outcome = await this.move({ ...job, kind }, "spec", { intakeVerdict: "ACCEPT", route: decision }, `okala accepted this issue: risk **${risk}**, kind **${kind}**.\n\n${bullets(intake)}`);
      await this.deps.github.addLabels(job.issue, [`kind/${kind}`, `risk/${risk}`]);
      return outcome;
    });
  }

  /**
   * Moves a job forward from an agent stage, deciding the target from the
   * evidence. `to`, when given, must match what the evidence allows.
   */
  async advance(id: string, to?: Stage): Promise<Outcome> {
    return this.guard(id, async () => {
      const job = await this.deps.store.read(id);
      const outcome = await this.step(job);
      if (to !== undefined && outcome.target !== to) {
        throw new Refused(`the evidence moves ${id} to ${outcome.target}, not ${to}`);
      }
      return outcome.run();
    });
  }

  /** Runs the checks gate on the job branch (stage `gate`). */
  async gate(id: string): Promise<Outcome> {
    return this.guard(id, async () => {
      const job = await this.deps.store.read(id);
      if (job.stage !== "gate") throw new Refused(`${id} is ${job.stage}, not gate`);
      const result = await this.runGate(job);
      if (result.verdict === "PASS") return this.move(job, "review", { gateVerdict: "PASS", headSha: result.sha });
      if (job.round >= this.config.maxRounds) {
        throw new Escalate(`${result.summary}; max_rounds (${String(this.config.maxRounds)}) reached`, { cause: "max-rounds" });
      }
      return this.move(job, "build", { gateVerdict: "FAIL" }, `Checks failed, back to the builder (round ${String(job.round + 1)}): ${result.summary}`);
    });
  }

  /** G3 merge: resync with the base, re-run the gate, wait for CI, squash merge. */
  async merge(id: string): Promise<Outcome> {
    return this.guard(id, async () => {
      const job = await this.deps.store.read(id);
      if (job.stage !== "merging") throw new Refused(`${id} is ${job.stage}, not merging`);
      const meta = await this.readMeta(id);
      if (meta.pr === null) throw new Escalate("no pull request recorded for this job", { cause: "merge-no-pr" });
      const github = this.deps.github;

      if (await this.onHold(job, meta.pr)) throw new Escalate(`the PR is on hold (${HOLD_LABEL})`, { gate: "g3", cause: "merge-hold" });

      const tree = this.worktree(id);
      await fetchRemote(tree, this.remote, this.deps.remoteAuth);
      let pushed = false;
      if (!(await isAncestor(tree, this.baseRef, "HEAD"))) {
        const merged = await mergeBase(tree, this.baseRef);
        if (!merged.merged) throw new Escalate(`${this.config.baseBranch} moved and conflicts with the branch; resolve it by hand`, { cause: "base-conflict" });
        await pushBranch(tree, this.remote, this.branch(id), this.deps.remoteAuth);
        pushed = true;
        const result = await this.runGate(job);
        if (result.verdict === "FAIL") throw new Escalate(`after syncing with ${this.config.baseBranch}: ${result.summary}`, { cause: "sync-checks-failed" });
        await this.deps.store.write(recordGate(job, result.sha, this.deps.now()));
      }

      const sha = await headSha(tree);
      const gated = (await this.deps.store.read(id)).gatedSha;
      // Never merge a commit the gate did not pass (decision 021).
      if (sha !== gated) throw new Escalate(`HEAD ${short(sha)} is not the commit the gate passed (${short(gated)})`, { cause: "head-moved" });
      if (pushed) throw new Waiting(`pushed the synced branch; waiting for CI on ${sha.slice(0, 7)}`);
      const ci = await github.ciState(sha);
      if (ci === "pending") throw new Waiting(`waiting for CI on ${sha.slice(0, 7)}`);
      if (ci === "failure") throw new Escalate(`CI failed on ${sha.slice(0, 7)}`, { cause: "merge-ci" });

      const pr = await github.getPullRequest(meta.pr);
      if (pr.draft) await github.markReadyForReview(meta.pr);
      const issue = await github.getIssue(job.issue);
      const result = await github.merge(meta.pr, {
        method: this.config.merge.method,
        sha,
        title: `${issue.title} (#${String(meta.pr)})`,
      });
      if (!result.merged) throw new Escalate(`GitHub refused the merge: ${result.message}`, { cause: "merge-refused" });
      return this.move(job, "merged", { merged: true }, `Merged ${result.sha?.slice(0, 7) ?? ""} after every gate passed.`);
    });
  }

  /** Ends a job with a reason (escalating first when it is still active). */
  async reject(id: string, reason: string): Promise<Outcome> {
    return this.guard(id, async () => this.rejectJob(await this.deps.store.read(id), reason));
  }

  /** Reads GitHub for every active job: owner commands, author replies, manual merges, closed issues. */
  async sync(): Promise<string[]> {
    const lines: string[] = [];
    for (const job of await this.deps.store.list()) {
      if (job.stage === "merged" || job.stage === "rejected") continue;
      const outcome = await this.guard(job.id, () => this.syncJob(job.id));
      lines.push(outcome.line);
    }
    return lines;
  }

  // ---------------------------------------------------------------- sync

  private async syncJob(id: string): Promise<Outcome> {
    let job = await this.deps.store.read(id);
    const meta = await this.readMeta(id);
    const github = this.deps.github;
    const notes: string[] = [];

    if (meta.pr !== null) {
      const pr = await github.getPullRequest(meta.pr);
      if (pr.merged) {
        const by = pr.mergedBy ?? "someone";
        return this.move(job, "merged", { merged: true }, `Merged by @${by}; okala closed the job.`);
      }
    }
    const issue = await github.getIssue(job.issue);
    if (issue.state === "closed") return this.rejectJob(job, "the issue was closed");

    const comments = [
      ...(await github.listComments(job.issue)),
      ...(meta.pr === null ? [] : await github.listComments(meta.pr)),
    ]
      .filter((c) => c.id > meta.lastCommentId)
      .sort((a, b) => a.id - b.id);

    for (const comment of comments) {
      meta.lastCommentId = Math.max(meta.lastCommentId, comment.id);
      if (job.stage === "needs-info" && comment.author.toLowerCase() === issue.author.toLowerCase() && !this.isOkala(comment)) {
        await this.deps.store.moveFile(id, "intake.md", `history/intake-${String(comment.id)}.md`);
        await this.writeIssue(job, issue);
        await this.move(job, "intake", { authorReplied: true });
        job = await this.deps.store.read(id);
        notes.push("author replied");
        continue;
      }
      const parsed = parseCommands({ author: comment.author, body: comment.body }, this.config.owners);
      for (const error of parsed.errors) await github.comment(job.issue, `Could not read that command: ${error}`);
      for (const command of parsed.commands) {
        const note = await this.applyCommand(job, meta, command, comment.author);
        notes.push(note);
        job = await this.deps.store.read(id);
      }
    }
    await this.writeMeta(id, meta);
    return { kind: "ok", line: `ok ${id} ${job.stage}${notes.length > 0 ? ` (${notes.join("; ")})` : ""}` };
  }

  private async applyCommand(job: Job, meta: JobMeta, command: Command, author: string): Promise<string> {
    const github = this.deps.github;
    const reply = async (text: string): Promise<string> => {
      await github.comment(job.issue, text);
      return text;
    };
    try {
      switch (command.type) {
        case "approve": {
          if (job.stage !== "needs-human" || (job.pendingGate !== "g1" && job.pendingGate !== "g2")) {
            return await reply("/approve: nothing is waiting for an approval.");
          }
          const routing = job.routing;
          const target: Stage = job.pendingGate === "g1" && routing?.design !== "skip" ? "design" : "build";
          await this.move(job, target, { humanApproval: true });
          return `${job.pendingGate.toUpperCase()} approved`;
        }
        case "revise": {
          const previous = (await this.deps.store.readFile(job.id, "feedback.md")) ?? "";
          await this.deps.store.writeFile(job.id, "feedback.md", `${previous}## ${this.deps.now()}\n\n${command.feedback}\n\n`);
          if (job.stage !== "needs-human") return await reply("Feedback recorded; the next agent run reads it.");
          const target = reviseTarget(job);
          await this.move(job, target, { feedback: true });
          return `revise → ${target}`;
        }
        case "hold":
          await github.addLabels(meta.pr ?? job.issue, [HOLD_LABEL]);
          return "hold";
        case "hold-cancel":
          await github.removeLabel(job.issue, HOLD_LABEL);
          if (meta.pr !== null) await github.removeLabel(meta.pr, HOLD_LABEL);
          return "hold cancelled";
        case "retry": {
          if (job.stage !== "needs-human" || job.pendingGate !== null) {
            return await reply("/retry: nothing failed; use /approve or /revise at a gate.");
          }
          const sha = job.gatedSha === undefined ? undefined : await headSha(this.worktree(job.id));
          const plan = retryPlan(job, sha);
          if (plan.kind === "resume") {
            const pause = job.pause;
            const what = pause === undefined ? "" : ` (${pause.cause}${pause.file === undefined ? "" : `: ${pause.file}`})`;
            const archived = await this.prepareResume(job);
            const reason = `resumed at ${plan.to} by /retry from @${author}${what}${archived}`;
            await this.move(job, plan.to, sha === undefined ? { resume: true, reason } : { resume: true, headSha: sha, reason });
            return `retry → ${plan.to}, round ${String(job.round)}`;
          }
          await this.deps.store.writeFile(job.id, "feedback.md", `${(await this.deps.store.readFile(job.id, "feedback.md")) ?? ""}## ${this.deps.now()}\n\nRetry requested by an owner (${plan.why}).\n\n`);
          await this.move(job, plan.to, { feedback: true });
          return `retry → ${plan.to}`;
        }
        case "reject":
          await this.rejectJob(job, command.reason);
          return "rejected";
        case "risk":
        case "kind": {
          const intake = await this.agentFile(job.id, "intake.md", "intake");
          const risk = command.type === "risk" ? command.risk : (job.routing?.risk ?? "high");
          const kind: Kind = command.type === "kind" ? command.kind : job.kind;
          const decision = route({ risk, kind, surfaces: intake.meta.surfaces }, this.config);
          const next = reroute(job, decision, kind, this.deps.now());
          await this.deps.store.write(next);
          if (job.routing !== undefined) await github.removeLabel(job.issue, `risk/${job.routing.risk}`);
          await github.removeLabel(job.issue, `kind/${job.kind}`);
          await github.addLabels(job.issue, [`risk/${risk}`, `kind/${kind}`]);
          return `rerouted: risk ${risk}, kind ${kind}`;
        }
      }
    } catch (error) {
      if (error instanceof Refused || error instanceof ContractError || error instanceof InvalidAgentFile) {
        return reply(`/${command.type}: ${error.message}`);
      }
      throw error;
    }
  }

  // ----------------------------------------------------------- stage logic

  /** Decides the move out of an agent stage from the files the agents wrote. */
  private async step(job: Job): Promise<{ target: Stage; run: () => Promise<Outcome> }> {
    const id = job.id;
    const routing = job.routing;
    const round = `round-${String(job.round)}`;
    switch (job.stage) {
      case "spec": {
        const spec = await this.agentFile(id, "spec.md", "spec-writer");
        if (routing?.g1 === "human" && job.approvals.g1 !== true) {
          return this.escalation(job, { specWritten: true, gate: "g1", reason: "G1: approve the spec" }, `The spec is ready for review (G1):\n\n${bullets(spec)}\n\nReply **/approve** to continue, or **/revise <feedback>**.`);
        }
        const target: Stage = routing?.design === "skip" ? "build" : "design";
        return { target, run: () => this.move(job, target, { specWritten: true }) };
      }
      case "design": {
        const design = await this.agentFile(id, "design.md", "architect");
        if (routing?.design === "human" && job.approvals.g2 !== true) {
          return this.escalation(job, { designWritten: true, gate: "g2", reason: "G2: approve the design" }, `The design is ready for review (G2):\n\n${bullets(design)}\n\nReply **/approve** to continue, or **/revise <feedback>**.`);
        }
        return { target: "build", run: () => this.move(job, "build", { designWritten: true }) };
      }
      case "build": {
        const build = await this.agentFile(id, `${round}/build.md`, "builder");
        if (build.meta.verdict === "BLOCKED") {
          return this.escalation(job, { reason: `builder blocked: ${build.summary.join("; ")}`, cause: "builder-blocked" }, `The builder is blocked:\n\n${bullets(build)}\n\nReply **/revise <guidance>** to restart it.`);
        }
        return { target: "gate", run: () => this.publish(job, build) };
      }
      case "review": {
        const reviewers = Object.keys(routing?.reviewers ?? {});
        const verdicts: Record<string, "PASS" | "CHANGES"> = {};
        const missing: string[] = [];
        const changes: string[] = [];
        for (const name of reviewers) {
          const text = await this.deps.store.readFile(id, `${round}/review-${name}.md`);
          if (text === null) {
            missing.push(name);
            continue;
          }
          const output = this.parse(`reviewer-${name}`, `${round}/review-${name}.md`, text);
          verdicts[name] = output.meta.verdict;
          if (output.meta.verdict === "CHANGES") changes.push(`${name}: ${output.summary.join("; ")}`);
        }
        if (missing.length > 0) throw new Refused(`waiting for reviewers: ${missing.join(", ")}`);
        if (changes.length === 0) return { target: "approve", run: () => this.move(job, "approve", { reviewVerdicts: verdicts }) };
        if (job.round >= this.config.maxRounds) {
          return this.escalation(job, { reason: `reviews asked for changes and max_rounds is reached`, cause: "max-rounds" }, `Reviews still ask for changes after ${String(job.round)} rounds:\n\n${changes.map((c) => `- ${c}`).join("\n")}`);
        }
        return { target: "build", run: () => this.move(job, "build", { reviewVerdicts: verdicts }, `Reviews asked for changes (round ${String(job.round + 1)}):\n\n${changes.map((c) => `- ${c}`).join("\n")}`) };
      }
      case "approve": {
        const approver = await this.agentFile(id, `${round}/approve.md`, "approver");
        if (approver.meta.verdict === "ESCALATE") {
          return this.escalation(job, { gate: "g3", reason: `approver: ${approver.meta.question ?? "escalated"}` }, `The approver wants your decision (G3): ${approver.meta.question ?? ""}\n\n${bullets(approver)}\n\nMerge the PR yourself, or reply **/revise <feedback>**.`);
        }
        const tree = this.worktree(id);
        const head = await headSha(tree);
        if (head !== job.gatedSha) {
          const reason = `HEAD ${short(head)} is not the commit the gate passed (${short(job.gatedSha)})`;
          return { target: "needs-human", run: () => this.move(job, "needs-human", { reason, cause: "head-moved" }, (next) => `okala paused this job: ${reason}.\n\n${retryHint(next)}`) };
        }
        await fetchRemote(tree, this.remote, this.deps.remoteAuth);
        const changesSet = await collectChangeSet(tree, this.baseRef);
        const violations = evaluateGuards(changesSet, { protectedPaths: this.config.protectedPaths, maxChangedLines: this.config.merge.maxChangedLines }).map((v) => v.message);
        const meta = await this.readMeta(id);
        const hold = meta.pr !== null && (await this.onHold(job, meta.pr));
        const blockers = [...violations, ...(hold ? [`on hold (${HOLD_LABEL})`] : []), ...(this.config.merge.mode === "manual" ? ["merge.mode is manual"] : [])];
        if (blockers.length > 0) {
          return this.escalation(job, { gate: "g3", reason: blockers.join("; ") }, `okala will not merge this PR on its own (G3):\n\n${blockers.map((b) => `- ${b}`).join("\n")}\n\nMerge it yourself, or reply **/revise <feedback>**.`);
        }
        return { target: "merging", run: () => this.move(job, "merging", { approverVerdict: "APPROVE", guardViolations: [], hold: false, headSha: head }) };
      }
      case "intake":
        throw new Refused(`${id} is at intake; use \`okala job route ${id}\``);
      case "gate":
        throw new Refused(`${id} is at gate; use \`okala job gate ${id}\``);
      case "merging":
        throw new Refused(`${id} is merging; use \`okala job merge ${id}\``);
      case "needs-info":
      case "needs-human":
        throw new Refused(`${id} is waiting (${job.stage}); \`okala job sync\` reads the answer`);
      case "merged":
      case "rejected":
        throw new Refused(`${id} is ${job.stage} (terminal)`);
    }
  }

  private escalation(job: Job, evidence: Evidence, comment: string): { target: Stage; run: () => Promise<Outcome> } {
    return { target: "needs-human", run: () => this.move(job, "needs-human", evidence, comment) };
  }

  /** Builder said READY: push the branch, open or update the PR, then go to gate. */
  private async publish(job: Job, build: AgentOutput): Promise<Outcome> {
    const tree = this.worktree(job.id);
    if (!(await isClean(tree))) throw new Refused(`the worktree of ${job.id} has uncommitted changes; the builder must commit`);
    await fetchRemote(tree, this.remote, this.deps.remoteAuth);
    if (!(await hasChanges(tree, this.baseRef))) throw new Escalate("the builder reported READY but the branch changes nothing", { cause: "no-diff" });
    await pushBranch(tree, this.remote, this.branch(job.id), this.deps.remoteAuth);
    const meta = await this.readMeta(job.id);
    if (meta.pr === null) {
      const issue = await this.deps.github.getIssue(job.issue);
      const pr = await this.deps.github.createPullRequest({
        head: this.branch(job.id),
        base: this.config.baseBranch,
        title: issue.title,
        body: `Closes #${String(job.issue)}\n\n${bullets(build)}`,
        draft: true,
      });
      meta.pr = pr.number;
      await this.writeMeta(job.id, meta);
    }
    await this.deps.github.setCommitStatus(await headSha(tree), "pending", "okala checks queued");
    return this.move(job, "gate", { buildVerdict: "READY", prOpened: true });
  }

  private async runGate(job: Job): Promise<{ verdict: "PASS" | "FAIL"; summary: string; sha: string }> {
    const tree = this.worktree(job.id);
    await fetchRemote(tree, this.remote, this.deps.remoteAuth);
    const result = await runChecksGate({
      worktree: tree,
      baseRef: this.baseRef,
      checksPath: this.config.checks,
      timeoutMs: this.config.stepTimeoutMinutes * 60_000,
      protectedPaths: this.config.protectedPaths,
      store: this.deps.store,
      jobId: job.id,
      round: Math.max(1, job.round),
    });
    const sha = await headSha(tree);
    await this.deps.github.setCommitStatus(sha, result.verdict === "PASS" ? "success" : "failure", result.summary);
    return { ...result, sha };
  }

  /**
   * Before `/retry` resumes in place: re-checks the evidence behind the pause.
   * A file still invalid (or a build that still changes nothing) is archived
   * under `history/`, so the orchestrator runs that agent again. Returns a
   * note for the audit trail.
   */
  private async prepareResume(job: Job): Promise<string> {
    const pause = job.pause;
    if (pause === undefined) return "";
    let file: string | undefined;
    if (pause.cause === "invalid-output" && pause.file !== undefined) {
      const text = await this.deps.store.readFile(job.id, pause.file);
      const agent = agentForFile(pause.file);
      if (text !== null && agent !== undefined && !isValid(agent, text)) file = pause.file;
    } else if (pause.cause === "no-diff") {
      const tree = this.worktree(job.id);
      await fetchRemote(tree, this.remote, this.deps.remoteAuth);
      if (!(await hasChanges(tree, this.baseRef))) file = `round-${String(job.round)}/build.md`;
    }
    if (file === undefined) return "";
    const stamp = this.deps.now().replace(/[:.]/g, "-");
    const archive = `history/${file.replace(/\.md$/, "")}.${stamp}.invalid.md`;
    await this.deps.store.moveFile(job.id, file, archive);
    return `; archived the invalid file to ${archive}`;
  }

  private async rejectJob(job: Job, reason: string): Promise<Outcome> {
    let current = job;
    if (current.stage !== "needs-human" && current.stage !== "needs-info") {
      await this.move(current, "needs-human", { reason: `rejecting: ${reason}` });
      current = await this.deps.store.read(job.id);
    }
    // The issue stays open: rejecting the job is not rejecting the need. Only okala's own PR goes.
    const { pr } = await this.readMeta(job.id);
    let closed = "";
    if (pr !== null) {
      const pull = await this.deps.github.getPullRequest(pr);
      if (pull.state === "open" && !pull.merged) {
        await this.deps.github.closePullRequest(pr);
        closed = ` Closed #${String(pr)}.`;
      }
    }
    return this.move(current, "rejected", { rejectReason: reason }, `okala closed this job: ${reason.replace(/\.$/, "")}.${closed}`);
  }

  // ------------------------------------------------------------ plumbing

  /** Applies a state machine move and its GitHub effects. */
  private async move(job: Job, to: Stage, evidence: Evidence, comment?: string | ((next: Job) => string)): Promise<Outcome> {
    const next = advance(job, to, evidence, {
      maxRounds: this.config.maxRounds,
      maxUsdPerJob: this.config.budget.maxUsdPerJob,
      mergeMode: this.config.merge.mode,
      now: this.deps.now(),
    });
    await this.deps.store.write(next);
    await this.relabel(job, next);
    if (comment !== undefined) await this.deps.github.comment(job.issue, typeof comment === "string" ? comment : comment(next));
    const detail = next.stage === "needs-human" ? `${next.pendingGate === null ? "" : ` (${next.pendingGate})`}: ${next.history.at(-1)?.reason ?? ""}` : "";
    return { kind: "ok", line: `ok ${job.id} ${next.stage}${detail}` };
  }

  private async relabel(before: Job, after: Job): Promise<void> {
    const github = this.deps.github;
    const waiting = after.stage === "needs-human" ? NEEDS_HUMAN : after.stage === "needs-info" ? NEEDS_INFO : undefined;
    if (waiting !== undefined) {
      await github.addLabels(after.issue, [waiting]);
      return;
    }
    if (before.stage === "needs-human") await github.removeLabel(after.issue, NEEDS_HUMAN);
    if (before.stage === "needs-info") await github.removeLabel(after.issue, NEEDS_INFO);
    const old = this.lastStatusLabel(before);
    const next = STATUS_LABEL[after.stage];
    if (old !== undefined && old !== next) await github.removeLabel(after.issue, old);
    if (next !== undefined && next !== old) await github.addLabels(after.issue, [next]);
  }

  /** The status label a job carries, looking through waiting stages. */
  private lastStatusLabel(job: Job): string | undefined {
    const direct = STATUS_LABEL[job.stage];
    if (direct !== undefined) return direct;
    for (const transition of [...job.history].reverse()) {
      const label = STATUS_LABEL[transition.from];
      if (label !== undefined) return label;
    }
    return undefined;
  }

  /** Runs `fn` under the job lock and turns refusals, escalations and waits into outcomes. */
  /** Undoes a failed `create`: worktree, local branch, job folder. Best effort, never masks the cause. */
  private async rollbackCreate(id: string): Promise<void> {
    await removeWorktree(this.deps.repoDir, this.worktree(id), this.branch(id)).catch(() => undefined);
    await this.deps.store.remove(id).catch(() => undefined);
  }

  private async guard(id: string, fn: () => Promise<Outcome>, locked = true): Promise<Outcome> {
    const run = async (): Promise<Outcome> => {
      try {
        return await fn();
      } catch (error) {
        if (error instanceof Escalate) {
          const job = await this.deps.store.read(id);
          const { gate, cause } = error.options;
          if (gate === "g3" && job.stage === "approve") {
            return this.move(job, "needs-human", { gate: "g3", reason: error.reason }, `okala paused this job: ${error.reason}\n\nMerge the PR yourself, or reply **/revise <feedback>**.`);
          }
          const evidence: Evidence = cause === undefined ? { reason: error.reason } : { reason: error.reason, cause };
          const mergeNote = job.stage === "merging" ? " You can also merge the PR yourself." : "";
          return this.move(job, "needs-human", evidence, (next) => `okala paused this job: ${error.reason}\n\n${retryHint(next)}${mergeNote}`);
        }
        if (error instanceof InvalidAgentFile) {
          const job = await this.deps.store.read(id);
          return this.move(job, "needs-human", { reason: error.message, cause: "invalid-output", file: error.file }, (next) => `okala paused this job: an agent wrote an invalid file, \`${error.file}\` (${error.detail}).\n\nFix or remove the file, then ${retryHint(next).replace(/^Reply/, "reply")}`);
        }
        if (error instanceof Waiting) return { kind: "waiting", line: `waiting ${id}: ${error.message}` };
        if (error instanceof ContractError) {
          const job = await this.deps.store.read(id);
          return this.move(job, "needs-human", { reason: `invalid agent output: ${error.message}` }, `okala paused this job: an agent wrote an invalid file (${error.message}).`);
        }
        if (error instanceof Refused) return { kind: "refused", line: `refused ${id}: ${error.message}` };
        throw error;
      }
    };
    if (!locked) return run();
    return this.deps.store.withLock(id, run);
  }

  private async agentFile(id: string, path: string, agent: "intake"): Promise<AgentOutput<IntakeMeta>>;
  private async agentFile(id: string, path: string, agent: "builder"): Promise<AgentOutput<BuilderMeta>>;
  private async agentFile(id: string, path: string, agent: "approver"): Promise<AgentOutput<ApproverMeta>>;
  private async agentFile(id: string, path: string, agent: "spec-writer" | "architect"): Promise<AgentOutput>;
  private async agentFile(id: string, path: string, agent: string): Promise<AgentOutput> {
    const text = await this.deps.store.readFile(id, path);
    if (text === null) throw new Refused(`waiting for ${agent}: ${path} is missing in ${this.deps.store.jobDir(id)}`);
    return parseFile(agent, path, text);
  }

  private parse(agent: `reviewer-${string}`, path: string, text: string): AgentOutput<{ agent: string; verdict: "PASS" | "CHANGES" }> {
    return parseFile(agent, path, text) as AgentOutput<{ agent: string; verdict: "PASS" | "CHANGES" }>;
  }

  private async onHold(job: Job, pr: number): Promise<boolean> {
    const [issue, prIssue] = await Promise.all([this.deps.github.getIssue(job.issue), this.deps.github.getIssue(pr)]);
    return issue.labels.includes(HOLD_LABEL) || prIssue.labels.includes(HOLD_LABEL);
  }

  private isOkala(comment: IssueComment): boolean {
    return comment.body.includes("<!-- okala -->");
  }

  private kindFromLabels(issue: Issue): Kind | undefined {
    return KINDS.find((kind) => issue.labels.includes(`kind/${kind}`));
  }

  private async latestCommentId(issue: number): Promise<number> {
    const comments = await this.deps.github.listComments(issue);
    return comments.reduce((max, c) => Math.max(max, c.id), 0);
  }

  private async writeIssue(job: Job, issue: Issue): Promise<void> {
    const comments = await this.deps.github.listComments(job.issue);
    const markdown = buildIssueMarkdown({
      issue,
      comments,
      owners: this.config.owners,
      okalaLogin: await this.deps.github.whoami(),
    });
    await this.deps.store.writeFile(job.id, "issue.md", markdown);
  }

  private async readMeta(id: string): Promise<JobMeta> {
    const text = await this.deps.store.readFile(id, META_FILE);
    if (text === null) return { pr: null, lastCommentId: 0 };
    const data = JSON.parse(text) as Partial<JobMeta>;
    return { pr: typeof data.pr === "number" ? data.pr : null, lastCommentId: typeof data.lastCommentId === "number" ? data.lastCommentId : 0 };
  }

  private async writeMeta(id: string, meta: JobMeta): Promise<void> {
    await this.deps.store.writeFile(id, META_FILE, `${JSON.stringify(meta, null, 2)}\n`);
  }
}
