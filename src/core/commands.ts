/**
 * Prow-style slash commands read from GitHub comments.
 *
 * Only owners can command the factory. okala's own comments carry a hidden
 * marker and are skipped, so text okala writes ("reply /approve to continue")
 * can never be read back as an order. Commands inside code, quotes or the
 * middle of a sentence are ignored.
 */
import { KINDS, RISKS, type Kind, type Risk } from "./types.js";

export const OKALA_MARKER = "<!-- okala -->";

/** Every slash command okala understands, as typed by a user. */
export const COMMAND_NAMES = ["approve", "revise", "hold", "retry", "reject", "risk", "kind"] as const;

export type Command =
  | { readonly type: "approve" }
  | { readonly type: "retry" }
  | { readonly type: "hold" }
  | { readonly type: "hold-cancel" }
  | { readonly type: "revise"; readonly feedback: string }
  | { readonly type: "reject"; readonly reason: string }
  | { readonly type: "risk"; readonly risk: Risk }
  | { readonly type: "kind"; readonly kind: Kind };

export interface CommentInput {
  readonly author: string;
  readonly body: string;
}

export interface ParseResult {
  readonly commands: readonly Command[];
  readonly errors: readonly string[];
  readonly ignored?: string;
}

const COMMAND_LINE = /^\s*\/([a-z][a-z-]*)(?:[ \t]+(.*))?$/;

/** Lines that can carry a command: not in a fence, not quoted, inline code removed. */
function commandableLines(body: string): string[] {
  const lines: string[] = [];
  let fence: string | null = null;
  for (const raw of body.replace(/\r\n/g, "\n").split("\n")) {
    const trimmed = raw.trimStart();
    const fenceMatch = /^(```|~~~)/.exec(trimmed);
    if (fenceMatch?.[1] !== undefined) {
      if (fence === null) fence = fenceMatch[1];
      else if (fenceMatch[1] === fence) fence = null;
      lines.push("");
      continue;
    }
    if (fence !== null || trimmed.startsWith(">")) {
      lines.push("");
      continue;
    }
    lines.push(raw.replace(/`[^`]*`/g, ""));
  }
  return lines;
}

function oneOf<T extends string>(values: readonly T[], value: string | undefined): T | undefined {
  return values.find((candidate) => candidate === value?.trim());
}

export function parseCommands(comment: CommentInput, owners: readonly string[]): ParseResult {
  if (comment.body.includes(OKALA_MARKER)) return { commands: [], errors: [], ignored: "okala comment" };
  const author = comment.author.toLowerCase();
  if (!owners.some((owner) => owner.toLowerCase() === author)) {
    return { commands: [], errors: [], ignored: `author ${comment.author} is not an owner` };
  }

  const lines = commandableLines(comment.body);
  const commands: Command[] = [];
  const errors: string[] = [];

  for (let index = 0; index < lines.length; index++) {
    const match = COMMAND_LINE.exec(lines[index] ?? "");
    if (match === null) continue;
    const name = match[1] ?? "";
    const argument = (match[2] ?? "").trim();

    switch (name) {
      case "approve":
      case "retry":
        commands.push({ type: name });
        break;
      case "hold":
        if (argument === "cancel") commands.push({ type: "hold-cancel" });
        else commands.push({ type: "hold" });
        break;
      case "revise": {
        const parts = argument === "" ? [] : [argument];
        // Feedback continues on the following lines until a blank line or another command.
        while (index + 1 < lines.length) {
          const next = lines[index + 1] ?? "";
          if (next.trim() === "" || COMMAND_LINE.test(next)) break;
          parts.push(next.trim());
          index++;
        }
        if (parts.length === 0) errors.push("/revise needs feedback text");
        else commands.push({ type: "revise", feedback: parts.join("\n") });
        break;
      }
      case "reject":
        if (argument === "") errors.push("/reject needs a reason");
        else commands.push({ type: "reject", reason: argument });
        break;
      case "risk": {
        const risk = oneOf(RISKS, argument);
        if (risk === undefined) errors.push("/risk expects low, medium or high");
        else commands.push({ type: "risk", risk });
        break;
      }
      case "kind": {
        const kind = oneOf(KINDS, argument);
        if (kind === undefined) errors.push("/kind expects feature, bug, chore or docs");
        else commands.push({ type: "kind", kind });
        break;
      }
      default:
        errors.push(`unknown command /${name}`);
    }
  }
  return { commands, errors };
}
