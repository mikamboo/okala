/** The labels the factory uses; docs/commands.md lists the same ones. */
import { KINDS, RISKS } from "./types.js";

export interface FactoryLabel {
  readonly name: string;
  readonly color: string;
  readonly description: string;
}

const RISK_COLORS = { low: "0e8a16", medium: "fbca04", high: "d93f0b" } as const;

const STAGE_LABELS: Readonly<Record<string, string>> = {
  intake: "okala is reading the issue",
  spec: "okala is writing the specification",
  design: "okala is designing the change",
  build: "okala is building, or running the checks",
  review: "okala's reviewers are at work",
  approve: "okala is deciding on the merge",
};

export function factoryLabels(queueLabel: string): FactoryLabel[] {
  const label = (name: string, color: string, description: string): FactoryLabel => ({ name, color, description });
  return [
    label(queueLabel, "5319e7", "Hands the issue to okala"),
    ...KINDS.map((kind) => label(`kind/${kind}`, "c5def5", `Kind of change: ${kind}`)),
    ...RISKS.map((risk) => label(`risk/${risk}`, RISK_COLORS[risk], `Risk rated by okala: ${risk}`)),
    ...Object.entries(STAGE_LABELS).map(([stage, description]) => label(`status/${stage}`, "bfd4f2", description)),
    label("needs-human", "b60205", "okala waits for an owner: /approve, /revise or /retry"),
    label("needs-info", "d876e3", "okala waits for an answer from the author"),
    label("okala:quota", "e4e669", "okala waits for the Claude plan's quota"),
    label("do-not-merge/hold", "b60205", "okala will not merge this; /hold cancel removes it"),
    label("priority/critical-urgent", "b60205", "Before anything else"),
    label("priority/important-soon", "d93f0b", "Soon"),
    label("priority/backlog", "ededed", "Someday"),
  ];
}
