/** The terminal of `okala watch`: draws each state, reads the keys, and gives the terminal back as it was. */
import { spawn } from "node:child_process";
import { jobUrl, shownJob } from "../core/present.js";
import { drawScreen } from "../core/screen.js";
import type { WatchState } from "../core/watch.js";

const UP = new Set(["\u001b[A", "\u001bOA", "k"]);
const DOWN = new Set(["\u001b[B", "\u001bOB", "j"]);
const KEYS = "↑↓ choose a job    o open on GitHub    q quit, the run goes on";
/** Another screen, no cursor, no line wrap. */
const ENTER = "\u001b[?1049h\u001b[?25l\u001b[?7l";
const LEAVE = "\u001b[?7h\u001b[?25h\u001b[?1049l";
/** Terminals that know these show a whole frame at once; the others ignore them. */
const FRAME_START = "\u001b[?2026h\u001b[H";
const FRAME_END = "\u001b[J\u001b[?2026l";

export interface ViewDeps {
  readonly write: (text: string) => void;
  readonly size: () => { readonly width: number; readonly height: number };
  readonly now: () => number;
  readonly color: boolean;
  /** Opens a page in the person's browser; `false` when there is none. */
  readonly open: (url: string) => Promise<boolean>;
}

export interface View {
  show(state: WatchState): void;
  /** Draws again: time went by, or the window changed. */
  redraw(): void;
  /** Takes what was typed; `quit` when the person is done. */
  keys(typed: string): "quit" | "stay";
  close(): void;
}

export function openView(deps: ViewDeps): View {
  let state: WatchState | undefined;
  let chosen: string | null = null;
  let message: string | undefined;
  let drawn = "";
  let closed = false;

  const redraw = (): void => {
    if (state === undefined || closed) return;
    const lines = drawScreen(state, { ...deps.size(), now: deps.now(), color: deps.color, links: true, chosen, footer: message ?? KEYS });
    const frame = `${FRAME_START}${lines.map((line) => `\u001b[2K${line}`).join("\r\n")}${FRAME_END}`;
    if (frame === drawn) return;
    drawn = frame;
    deps.write(frame);
  };
  const move = (by: number): void => {
    const jobs = state?.jobs ?? [];
    const current = state === undefined ? undefined : shownJob(state, chosen);
    if (current === undefined) return;
    chosen = jobs[Math.min(jobs.length - 1, Math.max(0, jobs.indexOf(current) + by))]?.id ?? null;
  };
  const open = (): void => {
    const job = state === undefined ? undefined : shownJob(state, chosen);
    if (state === undefined || job === undefined) return;
    const url = jobUrl(state.repo, job);
    message = `opening ${url}`;
    void deps.open(url).then((opened) => {
      // Without a browser here, the person can still copy or click it.
      if (!opened) message = `no browser here, open it yourself: ${url}`;
      redraw();
    });
  };

  deps.write(ENTER);
  return {
    show(next) {
      state = next;
      redraw();
    },
    redraw,
    keys(typed) {
      // eslint-disable-next-line no-control-regex -- keys are control characters
      for (const key of typed.match(/\u001b[[O][A-Z]|[^\u001b]/g) ?? []) {
        if (key === "q" || key === "\u0003") return "quit";
        message = undefined;
        if (UP.has(key)) move(-1);
        else if (DOWN.has(key)) move(1);
        else if (key === "o") open();
      }
      redraw();
      return "stay";
    },
    close() {
      if (!closed) deps.write(LEAVE);
      closed = true;
    },
  };
}

/** Programs that open a page, the first one that works. Under WSL, Windows has the browser, when it can be reached. */
export function browsers(env: NodeJS.ProcessEnv): readonly string[] {
  return env.WSL_DISTRO_NAME === undefined ? ["xdg-open", "open"] : ["wslview", "explorer.exe", "xdg-open"];
}

/** How long a program has to fail; past it, the page is being opened. */
const FAILS_WITHIN_MS = 3000;

function start(file: string, url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(file, [url], { stdio: "ignore", detached: true });
    const settle = (opened: boolean): void => {
      clearTimeout(timer);
      resolve(opened);
    };
    const timer = setTimeout(() => { settle(true); }, FAILS_WITHIN_MS);
    child.unref();
    child.on("error", () => { settle(false); });
    // explorer.exe answers 1 even when it works.
    child.on("exit", (code) => { settle(code === 0 || file === "explorer.exe"); });
  });
}

export async function openInBrowser(url: string, programs: readonly string[] = browsers(process.env)): Promise<boolean> {
  for (const program of programs) if (await start(program, url)) return true;
  return false;
}
