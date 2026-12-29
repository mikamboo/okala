/** Draws the state of `okala watch` as lines of text, for a terminal of a given size. */
import { clock, duration, issueUrl, jobUrl, prUrl, progress, shownJob, usd, waitsUntil } from "./present.js";
import { busySpans, type JobView, type Span, type StepView, type WatchState } from "./watch.js";

type Tone = "plain" | "strong" | "dim" | "good" | "live" | "bad" | "you" | "money";

/** A piece of a line; `href` makes it a link where the terminal can. */
interface Piece {
  readonly text: string;
  readonly tone?: Tone;
  readonly href?: string;
}
type Line = readonly Piece[];

export interface Screen {
  readonly width: number;
  /** `null` prints everything, for a file or a pipe. */
  readonly height: number | null;
  readonly now: number;
  readonly color: boolean;
  /** Clickable links (OSC 8). */
  readonly links: boolean;
  /** The job the person chose, if any. */
  readonly chosen: string | null;
  /** Last line: the keys, or a message. */
  readonly footer: string;
}

/** The terminal's own colours, so that a light theme stays readable. */
const SGR: Readonly<Record<Tone, string>> = { plain: "", strong: "1", dim: "90", good: "32", live: "36", bad: "31", you: "1;33", money: "33" };
const NARROW = 100;
const BAR_MAX = 44;
const GAUGE = 30;
/** Room for `waits for you` next to a step. */
const NOTE = 15;

const segmenter = new Intl.Segmenter();
const WIDE = /^(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303e\uff01-\uff60]|\p{Emoji_Presentation}|.\ufe0f)/u;
const cellsOf = (grapheme: string): number => (WIDE.test(grapheme) ? 2 : /^\p{M}/u.test(grapheme) ? 0 : 1);

/** Columns `text` takes in a terminal. */
export const cells = (text: string): number => Array.from(segmenter.segment(text), ({ segment }) => cellsOf(segment)).reduce((sum, one) => sum + one, 0);

/** `text` in at most `width` columns, with an ellipsis when it is cut. */
export function clip(text: string, width: number): string {
  if (cells(text) <= width) return text;
  let out = "";
  let used = 0;
  for (const { segment } of segmenter.segment(text)) {
    used += cellsOf(segment);
    if (used > width - 1) break;
    out += segment;
  }
  return width <= 0 ? "" : `${out}…`;
}
const pad = (text: string, width: number): string => {
  const cut = clip(text, width);
  return cut + " ".repeat(Math.max(0, width - cells(cut)));
};
const left = (text: string, width: number): string => " ".repeat(Math.max(0, width - cells(text))) + text;

const MARK: Readonly<Record<StepView["state"] | JobView["state"], Piece>> = {
  done: { text: "✓", tone: "good" }, merged: { text: "✓", tone: "good" },
  live: { text: "●", tone: "live" },
  bad: { text: "✗", tone: "bad" }, rejected: { text: "✗", tone: "dim" },
  you: { text: "!", tone: "you" },
  idle: { text: "○", tone: "dim" }, queued: { text: "○", tone: "dim" },
};

function runLine({ run }: WatchState, now: number): Line {
  const spent: Piece[] = [{ text: usd(run.spentUsd), tone: "money" }, { text: ` of ${usd(run.maxUsd)}` }];
  if (run.startedAt === null) return [{ text: "no run yet", tone: "dim" }];
  if (run.state === "running") return [{ text: `● running ${duration(now - Date.parse(run.startedAt))}`, tone: "live" }, { text: "   this run " }, ...spent];
  const last = clock(run.endedAt ?? run.startedAt, now);
  const end: Piece = run.state === "finished" ? { text: `✓ last run ${last}`, tone: "good" } : run.state === "failed" ? { text: `✗ last run failed ${last}`, tone: "bad" } : { text: `✗ run stopped ${last}`, tone: "bad" };
  return [{ text: "no run in progress   ", tone: "dim" }, end, { text: "   " }, ...spent];
}

function jobLine(state: WatchState, job: JobView, now: number, width: number): Line {
  const mark = MARK[job.state];
  const rest = 2 + 11 + 26 + 9 + 8;
  const title = Math.max(0, width - rest);
  return [
    mark, { text: ` ${pad(job.id, 11)}${pad(job.title ?? `Issue ${String(job.issue)}`, title - 1)} ` },
    { text: pad(progress(state, job, now), 25) + " ", tone: mark.tone ?? "plain" },
    { text: pad(job.pr === null ? "" : `PR #${String(job.pr)}`, 9) },
    { text: left(job.costUsd === 0 ? "" : usd(job.costUsd), 8) },
  ];
}

function bar(span: Span | null, total: number, width: number): string {
  if (span === null || width <= 0) return " ".repeat(Math.max(0, width));
  const from = total === 0 ? 0 : Math.min(width - 1, Math.floor((span.from / total) * width));
  const long = total === 0 ? 1 : Math.max(1, Math.min(width - from, Math.round((span.took / total) * width)));
  return pad(`${" ".repeat(from)}${"━".repeat(long)}`, width);
}

function stepLines(job: JobView, now: number, width: number): Line[] {
  const { spans, total } = busySpans(job.steps, now);
  const wide = width >= NARROW - 4;
  const labels = 2 + 9 + 19 + (wide ? 8 : 0);
  const barWidth = wide ? Math.min(BAR_MAX, width - labels - 16 - NOTE) : 0;
  return job.steps.map((step, index) => {
    const span = spans[index] ?? null;
    const mark = MARK[step.state];
    const cost = step.costUsd === null || step.costUsd === 0 ? "" : usd(step.costUsd);
    const note = step.state === "you" ? "waits for you" : step.reason !== "" ? step.reason : step.name === "build" && (step.round ?? 1) > 1 && step.state !== "idle" ? `round ${String(step.round)}` : step.name === "checks" && step.state === "bad" ? "failed" : "";
    const tone = step.state === "idle" ? "dim" : "plain";
    return [
      mark, { text: ` ${pad(step.name, 9)}${pad(step.agent ?? (step.startedAt === null ? "" : "script"), 19)}${wide ? pad(step.model ?? "", 8) : ""}`, tone },
      { text: bar(span, total, barWidth), tone: mark.tone ?? "plain" },
      { text: left(span === null ? "" : duration(span.took), 8) + left(cost, 8), tone },
      { text: note === "" ? "" : `  ${note}`, tone: step.state === "you" ? "you" : step.state === "bad" ? "bad" : "dim" },
    ];
  });
}

function workLines(job: JobView): Line[] {
  const live = job.steps.filter(({ state }) => state === "live");
  // Two reviewers share the place one agent would take.
  const kept = live.length > 1 ? 2 : 4;
  return live.flatMap((step): Line[] => {
    if (step.agent === null) return [[{ text: `${step.name}, a script: no agent, no cost`, tone: "dim" }]];
    const actions = step.actions.slice(-kept);
    return [
      [{ text: `${step.agent} is working, its cost comes at the end`, tone: "dim" }],
      ...actions.map(({ text }, i): Line => [{ text: `  ${text}`, tone: i === actions.length - 1 ? "plain" : "dim" }]),
    ];
  });
}

function askLines(repo: string, job: JobView): Line[] {
  const { ask } = job;
  if (ask === null) return [];
  const answers = Math.max(...ask.answers.map(({ say }) => say.length)) + 2;
  return [
    [{ text: `Your turn: ${ask.title}`, tone: "you" }],
    [{ text: `${ask.why} Answer on GitHub:` }],
    ...ask.answers.map(({ say, effect }): Line => [{ text: `  ${pad(say, answers)}${effect}` }]),
    [{ text: jobUrl(repo, job), href: jobUrl(repo, job), tone: "live" }, { text: "   Ctrl+click, or press o", tone: "dim" }],
  ];
}

/** Why a job is not moving, in full: the line of the step only has room for its start. */
function stuckLines(job: JobView, now: number): Line[] {
  const last = job.steps.findLast(({ state }) => state !== "idle");
  if (job.state !== "idle" || last?.state !== "bad" || last.reason === "") return [];
  const until = waitsUntil(job, now);
  return [[{ text: `${last.agent ?? last.name} failed: ${last.reason}`, tone: "bad" }], ...(until === undefined ? [] : [[{ text: until }]])];
}

function budgetLine(job: JobView): Line {
  const full = job.maxUsd <= 0 ? GAUGE : Math.min(GAUGE, Math.round((job.costUsd / job.maxUsd) * GAUGE));
  return [{ text: "job budget  " }, { text: "█".repeat(full) + "░".repeat(GAUGE - full), tone: "money" }, { text: `  ${usd(job.costUsd)} of ${usd(job.maxUsd)}` }];
}

function headLine(repo: string, job: JobView): Line {
  const round = job.round === 0 ? "" : `round ${String(job.round)} of ${String(job.maxRounds)}`;
  const meta = [job.risk === null ? "" : `${job.risk} risk`, round].filter((one) => one !== "").join(", ");
  return [
    { text: job.title ?? job.id, tone: "strong" }, { text: `  ${meta}${meta === "" ? "" : "  "}`, tone: "dim" }, { text: `issue #${String(job.issue)}`, href: issueUrl(repo, job), tone: "live" },
    ...(job.pr === null ? [] : [{ text: "  " }, { text: `PR #${String(job.pr)}`, href: prUrl(repo, job.pr), tone: "live" } as const]),
  ];
}

const widthOf = (line: Line): number => line.reduce((sum, { text }) => sum + cells(text), 0);

/** `line` in exactly `width` columns. */
function fit(line: Line, width: number): Line {
  let room = width;
  const pieces = line.map((piece): Piece => {
    const text = clip(piece.text, room);
    room -= cells(text);
    return { ...piece, text };
  });
  return [...pieces, { text: " ".repeat(Math.max(0, room)) }];
}

/** Lines in a frame. */
function box(title: string, lines: readonly Line[], width: number): Line[] {
  const inner = width - 4;
  const edge = (text: string): Piece => ({ text, tone: "dim" });
  return [
    [edge(`╭─ ${title} ${"─".repeat(Math.max(0, inner - title.length - 1))}╮`)],
    ...lines.map((line) => [edge("│ "), ...fit(line, inner), edge(" │")]),
    [edge(`╰${"─".repeat(inner + 2)}╯`)],
  ];
}

/** The part of a list of `count` that fits in `room` and holds `index`. */
function windowOf(count: number, room: number, index: number): readonly [number, number] {
  const size = Math.max(1, Math.min(count, room));
  const start = Math.max(0, Math.min(index - Math.floor(size / 2), count - size));
  return [start, start + size];
}

function details(state: WatchState, job: JobView, now: number, width: number, room: number): Line[] {
  const after: Line[] = [...workLines(job), ...stuckLines(job, now), ...askLines(state.repo, job)];
  if (job.state === "queued") after.push([{ text: "okala starts it at a run with a free place: other jobs come first.", tone: "dim" }]);
  const rest: Line[] = [...(after.length === 0 ? [] : [[], ...after]), [], budgetLine(job)];
  const steps = stepLines(job, now, width);
  const space = Math.max(3, room - 1 - rest.length);
  if (steps.length <= space) return [headLine(state.repo, job), ...steps, ...rest];
  // What is happening matters more than how it started, or than what comes later.
  const [start, end] = windowOf(steps.length, space - 1, Math.max(0, job.steps.findLastIndex(({ state: is }) => is !== "idle")));
  return [headLine(state.repo, job), [{ text: `… ${String(steps.length - (end - start))} more steps`, tone: "dim" }], ...steps.slice(start, end), ...rest];
}

function paint(line: Line, screen: Screen, reverse: boolean): string {
  if (reverse && screen.color) return `\u001b[7m${line.map(({ text }) => text).join("")}\u001b[27m`;
  return line.map(({ text, tone = "plain", href }) => {
    const code = [...(href === undefined ? [] : ["4"]), SGR[tone]].filter((one) => one !== "").join(";");
    const drawn = !screen.color || code === "" || text === "" ? text : `\u001b[${code}m${text}\u001b[0m`;
    return href === undefined || !screen.links ? drawn : `\u001b]8;;${href}\u001b\\${drawn}\u001b]8;;\u001b\\`;
  }).join("");
}

export function drawScreen(state: WatchState, screen: Screen): string[] {
  const { now, height } = screen;
  const width = Math.max(40, screen.width);
  const job = shownJob(state, screen.chosen);
  const name: Line = [{ text: "okala watch", tone: "strong" }, { text: `  ${state.repo}` }];
  const run = runLine(state, now);
  const gap = width - widthOf(name) - widthOf(run);
  const head: Line[] = gap >= 2 ? [[...name, { text: " ".repeat(gap) }, ...run]] : [name, run];
  if (state.notice !== null) head.push([{ text: state.notice, tone: "bad" }]);
  const tail: Line[] = [[{ text: screen.footer, tone: "dim" }]];

  if (job === undefined) {
    const empty: Line[] = [...head, [], [{ text: "No job yet. Put the label okala on an issue, then start okala run.", tone: "dim" }], [], ...tail];
    return empty.slice(0, height ?? undefined).map((line) => paint(fit(line, width), screen, false).trimEnd());
  }
  const index = state.jobs.indexOf(job);
  // The two frames share what the head and the footer leave.
  const room = height === null ? Infinity : height - head.length - tail.length - 4;
  const [start, end] = windowOf(state.jobs.length, Math.max(3, Math.floor(room / 3)), index);
  const listed = state.jobs.slice(start, end);
  const title = listed.length === state.jobs.length ? "Jobs" : `Jobs ${String(start + 1)}-${String(end)} of ${String(state.jobs.length)}`;
  const list = box(title, listed.map((one) => jobLine(state, one, now, width - 4)), width);
  const read = `${screen.footer === "" ? "" : "   "}jobs read at ${clock(state.readAt, now)}`;
  const body = box(job.id, details(state, job, now, width - 4, room - listed.length), width);
  const selected = height === null ? -1 : index - start + 1;
  const lines = [
    ...head.map((line) => paint(fit(line, width), screen, false)),
    ...list.map((line, i) => paint(line, screen, i === selected)),
    ...body.map((line) => paint(line, screen, false)),
    ...tail.map((line) => paint(fit([...line, { text: read, tone: "dim" }], width), screen, false)),
  ].map((line) => line.trimEnd());
  if (height === null || lines.length <= height) return lines;
  return [...lines.slice(0, Math.max(0, height - 1)), ...lines.slice(-1)];
}
