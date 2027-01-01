/**
 * `okala watch`, in the developer's account: starts the reader in the
 * `okala-agent` account and shows what it tells, one JSON state per line, in the
 * terminal or on a local page.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { drawScreen } from "../core/screen.js";
import { WATCH_VERSION, fileAnswerSchema, watchStateSchema, type FileAnswer, type FileRequest, type WatchState } from "../core/watch.js";
import { MIXED_VERSIONS } from "../io/layout.js";
import { SetupError } from "../ops/system.js";
import { serveWatch, type ServerOptions } from "../ops/watch-server.js";
import { openInBrowser, openView, type View } from "../ops/watch-view.js";

const PLAIN_WIDTH = 120;

/** One line of the reader: a state, or a file the page asked for. */
export function readLine(line: string): WatchState | FileAnswer {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch {
    data = undefined;
  }
  const said = watchStateSchema.safeParse(data).data ?? fileAnswerSchema.safeParse(data).data;
  if (said === undefined) throw new SetupError(`okala watch cannot read what the installed okala tells (expected version ${String(WATCH_VERSION)}). ${MIXED_VERSIONS}`);
  return said;
}

const ANSWER_WITHIN_MS = 10_000;

/** Asks the reader for files, one question per line; `null` when it has nothing to show or does not answer. */
function fileDesk(ask: (line: string) => void): { read: (request: FileRequest) => Promise<string | null>; answer: (file: FileAnswer["file"]) => void } {
  const waiting = new Map<string, Set<(text: string | null) => void>>();
  const keyOf = ({ job, path }: FileRequest): string => `${job} ${path}`;
  return {
    read: (request) => new Promise((resolve) => {
      const key = keyOf(request);
      const askers = waiting.get(key) ?? new Set();
      waiting.set(key, askers);
      const done = (text: string | null): void => {
        clearTimeout(timer);
        askers.delete(done);
        resolve(text);
      };
      const timer = setTimeout(() => { done(null); }, ANSWER_WITHIN_MS).unref();
      askers.add(done);
      ask(`${JSON.stringify({ job: request.job, path: request.path })}\n`);
    }),
    answer: (file) => { for (const done of [...(waiting.get(keyOf(file)) ?? [])]) done(file.text); },
  };
}

export interface WatchCall {
  /** `owner/repo` from the registry, which only root can write: links come from it. */
  readonly repo: string;
  readonly file: string;
  /** Without the options this command adds. */
  readonly args: readonly string[];
  /** Shows it on a local page, on this port (0 takes a free one), instead of the terminal. */
  readonly web?: Pick<ServerOptions, "port" | "host" | "root">;
}

/** Watches until the person leaves; prints the state once when the output is not a terminal. Resolves to the exit code. */
export async function watch({ repo, file, args, web }: WatchCall): Promise<number> {
  const { stdin, stdout } = process;
  const live = web === undefined && stdin.isTTY && stdout.isTTY;
  // First, so that a port already taken says so before sudo asks for a password.
  const running: { reader?: ChildProcessWithoutNullStreams } = {};
  const desk = fileDesk((line) => { running.reader?.stdin.write(line); });
  const page = web === undefined ? undefined : await serveWatch({ ...web, now: () => Date.now(), read: desk.read });
  let linked = false;
  // sudo asks for the password on the terminal itself. The reader stops when its input closes:
  // it runs as another user, which this one cannot signal.
  const child = (running.reader = spawn(file, [...args, ...(live || page !== undefined ? [] : ["--once"])], { cwd: "/", stdio: ["pipe", "pipe", "pipe"] }));
  child.stdin.on("error", () => undefined);
  const ended = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => { resolve(code ?? 1); });
  });
  // Awaited at the end, once everything it said was read.
  ended.catch(() => undefined);
  let errors = "";
  const shown: { view?: View; quit: boolean } = { quit: false };
  const leave = (): void => {
    shown.quit = true;
    child.stdin.end();
  };
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    errors += chunk;
    // The full screen would swallow it; it is printed on the way out.
    if (shown.view === undefined) process.stderr.write(chunk);
  });

  const onKeys = (typed: string): void => { if (shown.view?.keys(typed) === "quit") leave(); };
  const onResize = (): void => { shown.view?.redraw(); };
  const open = (): View => {
    stdin.setRawMode(true).setEncoding("utf8").on("data", onKeys).resume();
    stdout.on("resize", onResize);
    return openView({
      write: (text) => { stdout.write(text); },
      size: () => ({ width: stdout.columns, height: stdout.rows }),
      now: () => Date.now(),
      color: process.env.NO_COLOR === undefined || process.env.NO_COLOR === "",
      open: openInBrowser,
    });
  };
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const signal of signals) process.on(signal, leave);
  const tick = setInterval(onResize, 1000);

  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const said = readLine(line);
      if ("file" in said) {
        desk.answer(said.file);
        continue;
      }
      const state = { ...said, repo };
      if (page !== undefined) {
        page.show(state);
        if (!linked) stdout.write(`${page.url}\nOpen this link in your browser. Ctrl+C stops the page; the run goes on.\n`);
        linked = true;
      } else if (live) (shown.view ??= open()).show(state);
      else for (const text of drawScreen(state, { width: PLAIN_WIDTH, height: null, now: Date.now(), color: false, links: false, chosen: null, footer: "" })) stdout.write(`${text}\n`);
      if (shown.quit) break;
    }
  } finally {
    clearInterval(tick);
    leaveTerminal();
    child.stdin.end();
    child.stdout.destroy();
    await page?.close();
    for (const signal of signals) process.off(signal, leave);
  }
  const code = await ended;
  if (shown.view !== undefined && !shown.quit) process.stderr.write(errors);
  if (/unknown command 'watch'/.test(errors)) throw new SetupError(MIXED_VERSIONS);
  return shown.quit ? 0 : code;

  function leaveTerminal(): void {
    if (shown.view === undefined) return;
    shown.view.close();
    stdout.off("resize", onResize);
    stdin.off("data", onKeys).setRawMode(false).pause();
  }
}
