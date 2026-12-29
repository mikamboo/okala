/** Texts okala publishes on GitHub: an agent's full file in a comment, the planning files of a pull request, and the message of a merge. */
import { parseAgentOutput } from "./contract.js";
import type { Job } from "./state.js";

/** GitHub refuses a comment above 65,536 characters; the rest of the comment needs room too. */
const MAX_TEXT = 55_000;
/** Invisible; enough to stop GitHub from reading what follows as HTML, a mention or a link definition. */
const BREAK = "\u200b";

/**
 * An agent's text, folded under `title`. A person approves what they read, so
 * nothing in it may hide (HTML comments, link definitions), close the fold or
 * notify anyone.
 */
export function fullText(title: string, text: string): string {
  const visible = text
    .trim()
    .replace(/<(?=[!/?a-z])/gi, `<${BREAK}`)
    .replace(/@(?=[a-z0-9])/gi, `@${BREAK}`)
    .replace(/^(\s*\[[^\]\n]*\]):/gm, `$1${BREAK}:`);
  const shown = visible.length <= MAX_TEXT
    ? visible
    : `${visible.slice(0, MAX_TEXT)}\n\n**⚠️ cut here: ${String(text.length)} characters do not fit in a comment. Ask for a shorter version with /revise.**`;
  return `<details>\n<summary>${title}</summary>\n\n${shown}\n\n</details>`;
}

export interface JobDoc {
  /** Path in the project's repository. */
  readonly path: string;
  readonly content: string;
}

/** Folder of a job's spec and design in the project's repository. */
export function jobDocsDir(id: string): string {
  return `docs/specs/${id}`;
}

/** The spec and the design as committed with the code. Takes the agents' files, `null` when not written. */
export function jobDocs(id: string, files: { readonly spec: string | null; readonly design: string | null }): JobDoc[] {
  const doc = (name: string, agent: string, text: string | null): JobDoc[] =>
    text === null
      ? []
      : [{ path: `${jobDocsDir(id)}/${name}`, content: `${parseAgentOutput(agent, text).body.replace(/\r\n?/g, "\n").trim()}\n` }];
  return [...doc("spec.md", "spec-writer", files.spec), ...doc("design.md", "architect", files.design)];
}

/**
 * Body of the merge commit. A squash drops the job's own commits, so it says
 * who built, reviewed and approved, as git trailers. A job reaches the merge
 * only after every reviewer passed and the approver approved.
 */
export function mergeMessage(job: Job, largeModel: string): string {
  const approved = [...(job.approvals.g1 === true ? ["spec"] : []), ...(job.approvals.g2 === true ? ["design"] : [])];
  return [
    `Closes #${String(job.issue)}`,
    "",
    `Okala-Job: ${job.id}`,
    ...(job.routing === undefined ? [] : [`Okala-Risk: ${job.routing.risk}`]),
    `Okala-Builder: ${largeModel}, ${String(job.round)} round${job.round === 1 ? "" : "s"}`,
    ...Object.entries(job.routing?.reviewers ?? {}).map(([name, model]) => `Okala-Reviewer: ${name} (${model}) PASS`),
    `Okala-Approver: ${largeModel} APPROVE`,
    ...(approved.length === 0 ? [] : [`Okala-Owner-Approved: ${approved.join(", ")}`]),
  ].join("\n");
}
