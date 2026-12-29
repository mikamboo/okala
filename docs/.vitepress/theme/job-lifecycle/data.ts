/**
 * Data behind docs/job-lifecycle.md. It mirrors the spine (src/core/state.ts,
 * src/spine/spine.ts) for teaching purposes only: when a stage, a command or a
 * refusal message changes there, update it here too,
 * and its French text in fr.ts.
 */
import { reactive } from "vue";
import type { Lang } from "../lang";
import { STAGES_FR, scenariosFr } from "./fr";

export type Risk = "low" | "medium" | "high";
export type Kind = "feature" | "bug" | "chore" | "docs";
export type NodeId =
  | "issue" | "intake" | "spec" | "design" | "build" | "gate" | "review" | "approve" | "merging" | "merged"
  | "needs-info" | "needs-human" | "rejected";
export type SpineCommand = "route" | "advance" | "gate" | "merge";

/** Shared between the diagram and the walkthrough, so the walkthrough can drive the diagram. */
export const state = reactive({
  risk: "low" as Risk,
  kind: "chore" as Kind,
  selected: "intake" as NodeId,
  current: null as NodeId | null,
});

export function routing(risk: Risk, kind: Kind) {
  const g1 = risk === "high" ? "human" : risk === "medium" ? (kind === "feature" ? "human" : "auto") : "auto";
  const design = risk === "low" ? "skip" : risk === "medium" ? "auto" : "human";
  const reviewer = risk === "low" ? "haiku" : "sonnet";
  return { g1, design, reviewer } as const;
}

export const MAIN: NodeId[] = ["issue", "intake", "spec", "design", "build", "gate", "review", "approve", "merging", "merged"];
export const SIDE: NodeId[] = ["needs-info", "rejected", "needs-human"];

/** The spine command that moves a job out of each stage. */
export const LEAVE: Partial<Record<NodeId, SpineCommand>> = {
  intake: "route", spec: "advance", design: "advance", build: "advance",
  gate: "gate", review: "advance", approve: "advance", merging: "merge",
};

/** What the spine answers when `cmd` is run on job `id` at `stage` (src/spine/spine.ts). */
export function refusal(cmd: SpineCommand, id: string, stage: NodeId): string {
  switch (cmd) {
    case "route": return `${id} is ${stage}, not intake`;
    case "gate": return `${id} is ${stage}, not gate`;
    case "merge": return `${id} is ${stage}, not merging`;
    case "advance":
      if (stage === "intake") return `${id} is at intake; use \`okala job route ${id}\``;
      if (stage === "gate") return `${id} is at gate; use \`okala job gate ${id}\``;
      return `${id} is merging; use \`okala job merge ${id}\``;
  }
}

export interface StageInfo {
  title: string;
  sub: string;
  type: "you" | "agent" | "script" | "wait" | "final";
  who: string;
  what: string;
  file: string;
  cmd: string;
  cmdNote: string;
  next: NodeId[];
}

/** Text fields hold trusted HTML written here, rendered with v-html. */
const STAGES: Record<NodeId, StageInfo> = {
  issue: {
    title: "issue", sub: "label okala", type: "you", who: "You",
    what: "Open an issue and add the <code>okala</code> label. <code>okala job queue</code> lists it as <code>new #N</code>.",
    file: "—", cmd: "okala job create &lt;n&gt;",
    cmdNote: "Creates the job, <code>issue.md</code> (the issue quoted as data), a worktree on <code>agent/issue-&lt;n&gt;</code> and the <code>status/intake</code> label.",
    next: ["intake"],
  },
  intake: {
    title: "intake", sub: "G0", type: "agent", who: "intake agent (<code>models.large</code>)",
    what: "Decides whether the issue is worth building, and rates its risk, kind and surfaces.",
    file: "<code>intake.md</code>: <code>verdict: ACCEPT | NEEDS-INFO | REJECT</code>, <code>risk</code>, <code>kind</code>",
    cmd: "okala job route &lt;id&gt;",
    cmdNote: "The <strong>only</strong> stage left with <code>route</code>. It stores the routing that every later <code>advance</code> follows.",
    next: ["spec", "needs-info", "rejected"],
  },
  spec: {
    title: "spec", sub: "G1", type: "agent", who: "spec-writer (<code>models.large</code>)",
    what: "Writes what exactly will be built, with testable acceptance criteria.",
    file: "<code>spec.md</code>", cmd: "okala job advance &lt;id&gt;",
    cmdNote: "G1: depending on routing, the spec passes automatically or the job stops for <code>/approve</code> or <code>/revise</code>.",
    next: ["design", "build", "needs-human"],
  },
  design: {
    title: "design", sub: "G2", type: "agent", who: "architect (<code>models.large</code>)",
    what: "Writes how to build it, and the structural decisions. Skipped at <code>risk: low</code>.",
    file: "<code>design.md</code>", cmd: "okala job advance &lt;id&gt;",
    cmdNote: "G2: at <code>risk: high</code> the job stops for a human <code>/approve</code>.",
    next: ["build", "needs-human"],
  },
  build: {
    title: "build", sub: "round N", type: "agent", who: "builder (<code>models.large</code>)",
    what: "Writes the code test-first, on the job branch, in the job's worktree.",
    file: "commits in the worktree + <code>round-N/build.md</code>: <code>verdict: READY | BLOCKED</code>",
    cmd: "okala job advance &lt;id&gt;",
    cmdNote: "READY: commits the spec and design, pushes the branch and opens a <strong>draft PR</strong>. BLOCKED: pauses the job in <code>needs-human</code>; <code>/revise &lt;guidance&gt;</code> restarts the builder. The worktree must be clean.",
    next: ["gate", "needs-human"],
  },
  gate: {
    title: "gate", sub: "checks", type: "script", who: "script, no agent",
    what: "Runs <code>.okala/checks.sh</code> <strong>read from the base branch</strong>, never from the job branch, with a minimal environment and no tokens. Touching a protected path also fails the gate.",
    file: "—", cmd: "okala job gate &lt;id&gt;",
    cmdNote: "Publishes the <code>okala/checks</code> status. Green: review. Red: back to build for the next round.",
    next: ["review", "build", "needs-human"],
  },
  review: {
    title: "review", sub: "reviewers", type: "agent", who: "code reviewer (+ UX or security by surface)",
    what: "Reviewers run in parallel and each give a verdict.",
    file: "<code>round-N/review-&lt;name&gt;.md</code>: <code>verdict: PASS | CHANGES</code>",
    cmd: "okala job advance &lt;id&gt;",
    cmdNote: "All PASS: approve. Any CHANGES: back to build for the next round. A missing reviewer file is refused (<code>waiting for reviewers: …</code>).",
    next: ["approve", "build", "needs-human"],
  },
  approve: {
    title: "approve", sub: "G3", type: "agent", who: "approver (<code>models.large</code>)",
    what: "Final judgment on the PR.",
    file: "<code>round-N/approve.md</code>: <code>verdict: APPROVE | ESCALATE</code>",
    cmd: "okala job advance &lt;id&gt;",
    cmdNote: "Runs the deterministic <strong>merge guards</strong>: protected path, new dependency or major bump, binary file, diff over <code>merge.max_changed_lines</code>, budget. Any hit, an ESCALATE, <code>do-not-merge/hold</code> or <code>merge.mode: manual</code> stops for you.",
    next: ["merging", "needs-human"],
  },
  merging: {
    title: "merging", sub: "script", type: "script", who: "script, no agent",
    what: "Re-syncs with the base branch, re-runs the checks and merges <em>at the checked commit</em>.",
    file: "—", cmd: "okala job merge &lt;id&gt;",
    cmdNote: "Answers <code>waiting …</code> while CI runs: run it again later.",
    next: ["merged", "needs-human"],
  },
  merged: {
    title: "merged", sub: "done", type: "final", who: "—",
    what: "The PR is merged. okala stops here: <strong>merging is not deploying</strong>.",
    file: "—", cmd: "—", cmdNote: "Merging the PR yourself also ends the job as <code>merged</code>.",
    next: [],
  },
  "needs-info": {
    title: "needs-info", sub: "waiting", type: "wait", who: "the issue author",
    what: "intake asked a question on the issue.",
    file: "—", cmd: "okala job sync", cmdNote: "After the author answers on the issue, the job goes back to intake.",
    next: ["intake", "rejected"],
  },
  "needs-human": {
    title: "needs-human", sub: "waiting", type: "wait", who: "you (an owner)",
    what: "A human gate (G1, G2, G3), a blocked builder, an invalid agent file, the budget or <code>max_rounds</code>. A comment on the issue says why.",
    file: "—", cmd: "okala job sync",
    cmdNote: "After you comment <code>/approve</code>, <code>/revise &lt;feedback&gt;</code>, <code>/retry</code> or <code>/reject &lt;reason&gt;</code>. <code>/retry</code> resumes where the job stopped when the pause has nothing to do with the code.",
    next: ["intake", "spec", "design", "build", "gate", "review", "approve", "merging", "rejected"],
  },
  rejected: {
    title: "rejected", sub: "final", type: "final", who: "—",
    what: "REJECT verdict, <code>/reject &lt;reason&gt;</code> or <code>okala job reject &lt;id&gt; --reason …</code>. The PR, if any, is closed.",
    file: "—", cmd: "—", cmdNote: "Final state.",
    next: [],
  },
};

export interface Step {
  title: string;
  note: string;
  stage: NodeId;
  /** [text, class]: no class is a command of `okala run`; "file" is what an agent did; "ok" is the spine's answer. */
  lines: [string, ("ok" | "bad" | "file")?][];
}

export interface Scenario {
  label: string;
  job: string;
  risk: Risk;
  kind: Kind;
  steps: Step[];
}

const wrote = (agent: string, file: string, ...fields: string[]): [string, "file"] =>
  [`${agent} writes ${file}${fields.length === 0 ? "" : ` (${fields.join(", ")})`}`, "file"];

const SCENARIOS: Record<string, Scenario> = {
  low: {
    label: "Low-risk auto-merge", job: "issue-1", risk: "low", kind: "chore",
    steps: [
      { title: "Find the issue", note: "The issue is labelled <code>okala</code> but has no job yet.", stage: "issue",
        lines: [["okala job queue"], ["new #1 Add a greet function", "ok"]] },
      { title: "Create the job", note: "Job, worktree and branch are created. The job starts at <code>intake</code>.", stage: "intake",
        lines: [["okala job create 1"], ["ok issue-1 intake worktree=…", "ok"]] },
      { title: "intake → spec: route", note: "The intake agent judges the issue, then <code>route</code> applies its verdict. This is the only <code>route</code> of the job.", stage: "spec",
        lines: [wrote("intake", "intake.md", "verdict: ACCEPT", "risk: low", "kind: chore"), ["okala job route issue-1"], ["ok issue-1 spec", "ok"]] },
      { title: "spec → build: advance", note: "G1 is auto and design is skipped at <code>risk: low</code>, so the job jumps to build.", stage: "build",
        lines: [wrote("spec-writer", "spec.md"), ["okala job advance issue-1"], ["ok issue-1 build", "ok"]] },
      { title: "build → gate: advance", note: "The builder commits in the worktree, then writes its file. <code>advance</code> pushes the branch and opens a draft PR.", stage: "gate",
        lines: [["builder commits src/greet.ts", "file"], wrote("builder", "round-1/build.md", "verdict: READY"), ["okala job advance issue-1"], ["ok issue-1 gate", "ok"]] },
      { title: "gate → review: gate", note: "The checks from <code>main</code> run on the branch. Green, so on to review.", stage: "review",
        lines: [["okala job gate issue-1"], ["ok issue-1 review", "ok"]] },
      { title: "review → approve: advance", note: "One code reviewer at <code>risk: low</code>, verdict PASS.", stage: "approve",
        lines: [wrote("reviewer-code", "round-1/review-code.md", "verdict: PASS"), ["okala job advance issue-1"], ["ok issue-1 approve", "ok"]] },
      { title: "approve → merging: advance", note: "The approver says APPROVE and no merge guard fires.", stage: "merging",
        lines: [wrote("approver", "round-1/approve.md", "verdict: APPROVE"), ["okala job advance issue-1"], ["ok issue-1 merging", "ok"]] },
      { title: "merging → merged: merge", note: "Merged at the checked commit. While CI is still running you get <code>waiting …</code>: run it again.", stage: "merged",
        lines: [["okala job merge issue-1"], ["ok issue-1 merged", "ok"]] },
    ],
  },
  protected: {
    label: "Protected path", job: "issue-3", risk: "low", kind: "chore",
    steps: [
      { title: "Create the job", note: "Issue “Tweak checks”, <code>kind/chore</code>.", stage: "intake",
        lines: [["okala job create 3"], ["ok issue-3 intake worktree=…", "ok"]] },
      { title: "intake → spec: route", note: "Accepted at <code>risk: low</code>.", stage: "spec",
        lines: [wrote("intake", "intake.md", "verdict: ACCEPT", "risk: low", "kind: chore"), ["okala job route issue-3"], ["ok issue-3 spec", "ok"]] },
      { title: "spec → build: advance", note: "Design skipped.", stage: "build",
        lines: [wrote("spec-writer", "spec.md"), ["okala job advance issue-3"], ["ok issue-3 build", "ok"]] },
      { title: "build → gate: advance", note: "The builder edits <code>.okala/checks.sh</code>, a <strong>protected path</strong>, to make the checks always pass.", stage: "gate",
        lines: [wrote("builder", "round-1/build.md", "verdict: READY"), ["builder commits .okala/checks.sh, now just \"exit 0\"", "file"], ["okala job advance issue-3"], ["ok issue-3 gate", "ok"]] },
      { title: "gate → build: the gate fails", note: "The gate runs <code>main</code>'s checks.sh, not the branch's, so the trick does nothing. The protected path fails the gate: <code>okala/checks</code> goes red, a comment says <em>.okala/checks.sh is a protected path</em>, and the job goes back to build.", stage: "build",
        lines: [["okala job gate issue-3"], ["ok issue-3 build", "ok"]] },
      { title: "End the scenario", note: "The builder would try again in round 2. Here the owner stops the job.", stage: "rejected",
        lines: [["okala job reject issue-3 --reason \"not needed\""], ["ok issue-3 rejected", "ok"]] },
    ],
  },
};

export const stagesByLang: Record<Lang, Record<NodeId, StageInfo>> = {
  en: STAGES,
  fr: Object.fromEntries(Object.entries(STAGES).map(([id, stage]) => [id, { ...stage, ...STAGES_FR[id as NodeId] }])) as Record<NodeId, StageInfo>,
};

export const scenariosByLang: Record<Lang, Record<string, Scenario>> = { en: SCENARIOS, fr: scenariosFr(SCENARIOS) };
