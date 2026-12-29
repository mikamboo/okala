/**
 * What Claude Code prints with `--output-format stream-json`: one JSON message
 * per line. okala reads two kinds, the tools an agent uses and the result, and
 * ignores the others, known or not.
 */
import { z } from "zod";
import { plain } from "./activity.js";

/** One use of a tool: which, and on what. Never what it read or wrote. */
export interface Action {
  readonly tool: string;
  /** A path, a pattern or a command; empty for a tool okala does not know. */
  readonly target: string;
}

const messageSchema = z.object({ type: z.string() });
const assistantSchema = z.object({ type: z.literal("assistant"), message: z.object({ content: z.array(z.unknown()) }) });
const toolUseSchema = z.object({ type: z.literal("tool_use"), name: z.string(), input: z.unknown() });
const inputSchema = z.object({ file_path: z.string(), command: z.string(), pattern: z.string() }).partial();

function parse(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/** `path` without the first of `roots` that holds it. */
function relativeTo(roots: readonly string[], path: string): string {
  const root = roots.find((one) => path.startsWith(`${one}/`));
  return root === undefined ? path : path.slice(root.length + 1);
}

function actionOf(block: unknown, roots: readonly string[]): Action[] {
  const use = toolUseSchema.safeParse(block).data;
  if (use === undefined) return [];
  const { file_path: path, command, pattern } = inputSchema.safeParse(use.input).data ?? {};
  const target = path === undefined ? (command ?? pattern ?? "") : relativeTo(roots, path);
  return [{ tool: plain(use.name), target: plain(target) }];
}

/**
 * The actions in a line, and whether the line is worth keeping: the result, or
 * an error Claude Code printed as plain text. The rest, whole files included,
 * must not pile up in memory.
 */
export function readLine(line: string, roots: readonly string[]): { readonly actions: readonly Action[]; readonly keep: boolean } {
  const data = parse(line);
  const type = messageSchema.safeParse(data).data?.type;
  if (type === undefined || type === "result") return { actions: [], keep: true };
  const content = assistantSchema.safeParse(data).data?.message.content ?? [];
  return { actions: content.flatMap((block) => actionOf(block, roots)), keep: false };
}

/** The result of a session, or `undefined`. A session can print several: the last one holds the running total. */
export function lastResult(stdout: string): object | undefined {
  return stdout
    .split("\n")
    .map(parse)
    .filter((data): data is object => messageSchema.safeParse(data).data?.type === "result")
    .at(-1);
}
