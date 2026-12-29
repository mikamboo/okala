/** The spine answers in lines a program can read; these say the same to a person. */
import { STAGES, type Stage } from "../core/types.js";
import type { Kind } from "./terminal.js";

type Message = readonly [text: string, kind: Kind];

const isStage = (word: string): word is Stage => (STAGES as readonly string[]).includes(word);
const kindOf = (stage: Stage): Kind => (stage === "merged" ? "done" : stage === "needs-human" || stage === "needs-info" ? "warn" : "ok");

function arrival(stage: Stage): string {
  switch (stage) {
    case "merged": return "is merged";
    case "rejected": return "is rejected";
    case "needs-info": return "waits for an answer on its issue";
    case "needs-human": return "needs you: read the last comment of okala on GitHub";
    default: return `is now at **${stage}**`;
  }
}

/** An answer to a command, such as `ok issue-1 build` or `waiting issue-1: …`. */
export function spoken(line: string): Message {
  const stopped = /^(refused|waiting) (\S+): (.*)$/.exec(line);
  if (stopped !== null) {
    const [, word, id = "", reason = ""] = stopped;
    return word === "waiting" ? [`**${id}** waits: ${reason}`, "wait"] : [`**${id}** did not move: ${reason}`, "warn"];
  }
  const [, id = "", stage = "", rest = ""] = /^ok (\S+) ([a-z-]+)(.*)$/.exec(line) ?? [];
  if (!isStage(stage)) return [line, "text"];
  // The path of its worktree helps nobody here.
  if (rest.startsWith(" worktree=")) return [`**${id}** is a new job, now at **${stage}**`, "ok"];
  return [`**${id}** ${arrival(stage)}${rest}`, kindOf(stage)];
}

/** A job as the spine sums it up: `issue-1 build round=1 pr=#2 cost=$0.25`. */
export function spokenJob(line: string): Message {
  const [, id = "", stage = "", fields = ""] = /^(\S+) ([a-z-]+)((?: [a-z]+=\S+)+)$/.exec(line) ?? [];
  if (!isStage(stage)) return [line, "warn"];
  const said = fields.trim().split(" ").map((field) => {
    const [name = "", value = ""] = field.split("=", 2);
    return name === "round" ? `round ${value}` : name === "pr" ? `PR ${value}` : name === "waiting" ? `waits for your approval (${value})` : value;
  });
  const kind = kindOf(stage);
  return [`**${id}** ${[stage, ...said].join(", ")}`, kind !== "ok" ? kind : stage === "rejected" ? "info" : "work"];
}

/** `8 min` or `1 h 20 min`. */
export function wait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [...(h === 0 ? [] : [`${String(h)} h`]), ...(m === 0 ? [] : [`${String(m)} min`])].join(" ");
}
