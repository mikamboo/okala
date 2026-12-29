/**
 * How okala talks. A message says what it is (its kind), and the place where it
 * is printed decides how it looks: icons and colours for a person at a terminal,
 * plain text for a file, a pipe or the journal.
 *
 * A message with a kind may hold `**names**` and `` `commands` ``. One without a
 * kind is printed untouched: programs read some of them.
 */
import { plainText } from "../core/activity.js";

export type Kind = "title" | "step" | "ok" | "warn" | "fail" | "work" | "wait" | "info" | "done" | "ask" | "text" | "command" | "notes" | "diff";
export type Out = (line: string, kind?: Kind) => void;

export interface Look {
  readonly color: boolean;
}

interface Stream {
  readonly isTTY?: boolean;
}

type Paint = (text: string) => string;
/** Each style ends by itself, so one can sit inside another. */
const style = (start: number, end: number): Paint => (text) => `\u001b[${String(start)}m${text}\u001b[${String(end)}m`;
const bold = style(1, 22);
const underline = style(4, 24);
const [red, green, yellow, blue, magenta, cyan] = [31, 32, 33, 34, 35, 36].map((code) => style(code, 39)) as [Paint, Paint, Paint, Paint, Paint, Paint];
const dim = style(2, 22);
const none: Paint = (text) => text;

/** One column wide in every terminal, unlike emoji. */
const ICONS: Partial<Record<Kind, readonly [string, Paint]>> = {
  step: ["◆", magenta],
  ok: ["✔", green],
  warn: ["▲", yellow],
  fail: ["✖", red],
  work: ["▶", cyan],
  wait: ["◌", yellow],
  info: ["•", blue],
  done: ["★", green],
  ask: ["?", magenta],
};
const SIGNS: Partial<Record<Kind, string>> = { ok: "✓ ", done: "✓ ", warn: "! ", fail: "✗ " };
const STRONG = new Set<Kind>(["title", "step", "done"]);

const NAME = /\*\*([^*\n]+)\*\*/g;
const COMMAND = /`([^`\n]+)`/g;
const URL = /https?:\/\/[^\s)]*[^\s).,:;]/g;

function inline(text: string, color: boolean): string {
  if (!color) return text.replace(NAME, "$1");
  return text
    .replace(URL, (url) => underline(url))
    .replace(NAME, (_, name: string) => bold(name))
    .replace(COMMAND, (_, command: string) => cyan(command));
}

function note(line: string, color: boolean): string {
  if (line.startsWith("#")) return (color ? bold : none)(line.replace(/^#+ */, ""));
  return inline(line.replace(/^(\s*)[-*] /, "  $1• "), color);
}

function difference(line: string, color: boolean): string {
  if (!color) return line;
  return line.startsWith("+") ? green(line) : line.startsWith("-") ? red(line) : line.startsWith("@@") ? dim(line) : line;
}

/** A message as a person sees it. */
export function draw(message: string, kind: Kind, { color }: Look): string {
  const lines = plainText(message).split("\n");
  if (kind === "notes") return lines.map((line) => note(line, color)).join("\n");
  if (kind === "diff") return lines.map((line) => difference(line, color)).join("\n");
  if (kind === "command") return lines.map((line) => (color ? `    ${dim("$")} ${cyan(line)}` : `    $ ${line}`)).join("\n");
  const [first = "", ...rest] = lines;
  const [icon, paint] = ICONS[kind] ?? ["", none];
  const head = color && STRONG.has(kind) ? bold(inline(first.replace(NAME, "$1"), color)) : inline(first, color);
  const text = icon === "" ? head : `${color ? paint(icon) : icon} ${head}`;
  const under = icon === "" ? "" : "  ";
  return [kind === "step" ? `\n${text}` : text, ...rest.map((line) => (line === "" || line.startsWith(" ") ? inline(line, color) : `${under}${inline(line, color)}`))].join("\n");
}

/** The same message for a file, a pipe or the journal. */
export function plainLine(message: string, kind: Kind | undefined): string {
  if (kind === undefined || kind === "notes" || kind === "diff") return message;
  if (kind === "command") return message.replace(/^/gm, "  ");
  return `${kind === "step" ? "\n" : ""}${SIGNS[kind] ?? ""}${message.replace(NAME, "$1").replace(COMMAND, "$1")}`;
}

/** `null` when nobody is there to see it. `NO_COLOR`: https://no-color.org. */
export function lookOf(stream: Stream, env: NodeJS.ProcessEnv): Look | null {
  if (stream.isTTY !== true || env.TERM === "dumb") return null;
  return { color: env.NO_COLOR === undefined || env.NO_COLOR === "" };
}

export function printer(stream: Stream & { write(text: string): unknown }, env: NodeJS.ProcessEnv): Out {
  const look = lookOf(stream, env);
  return (line, kind) => {
    stream.write(`${kind !== undefined && look !== null ? draw(line, kind, look) : plainLine(line, kind)}\n`);
  };
}

/** A question for the terminal `stream` shows; the answer is typed after it. */
export function question(text: string, stream: Stream = process.stdout, env: NodeJS.ProcessEnv = process.env): string {
  const look = lookOf(stream, env);
  return look === null ? text : draw(text, "ask", look);
}
