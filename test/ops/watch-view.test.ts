import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Board } from "../../src/core/board.js";
import { EMPTY_LOG, watchState } from "../../src/core/watch.js";
import { browsers, openInBrowser, openView, type View } from "../../src/ops/watch-view.js";

const board: Board = {
  jobs: [1, 2].map((issue) => ({ id: `issue-${String(issue)}`, issue, title: null, stage: "build", round: 1, risk: null, design: null, pr: null, costUsd: 0, waiting: null, pause: null, history: [] })),
  queued: [], unreadable: [], limits: { maxUsdPerJob: 5, maxUsdPerRun: 15, maxRounds: 3 },
};
const state = watchState({ repo: "o/r", read: { at: "2026-12-27T10:00:00.000Z", board }, log: EMPTY_LOG, running: false, sessions: [], stalls: {}, notice: null });

let written: string[];
let opened: string[];
let hasBrowser: boolean;
let view: View;
const last = (): string => written.at(-1) ?? "";

beforeEach(() => {
  written = [];
  opened = [];
  hasBrowser = true;
  view = openView({
    write: (text) => { written.push(text); }, size: () => ({ width: 100, height: 30 }), now: () => 0, color: false,
    open: (url) => {
      opened.push(url);
      return Promise.resolve(hasBrowser);
    },
  });
});

describe("openView", () => {
  it("moves between jobs with the arrows, within the list", () => {
    view.redraw();
    expect(view.keys("\u001b[Bo")).toBe("stay");
    expect(opened).toEqual([]);
    view.show(state);
    expect(last()).toContain("╭─ issue-1 ");
    view.keys("\u001b[B\u001bOB");
    expect(last()).toContain("╭─ issue-2 ");
    view.keys("k\u001b[A");
    expect(last()).toContain("╭─ issue-1 ");
    view.keys("j");
    expect(last()).toContain("╭─ issue-2 ");
  });

  it("opens the job on GitHub, or gives the link when there is no browser", async () => {
    view.show(state);
    view.keys("o");
    expect(opened).toEqual(["https://github.com/o/r/issues/1"]);
    expect(last()).toContain("opening https://github.com/o/r/issues/1");
    hasBrowser = false;
    view.keys("o");
    await vi.waitFor(() => { expect(last()).toContain("no browser here, open it yourself: https://github.com/o/r/issues/1"); });
    view.keys("x");
    expect(last()).toContain("q quit");
  });

  it("writes nothing when nothing changed", () => {
    view.show(state);
    const before = written.length;
    view.redraw();
    expect(written).toHaveLength(before);
  });

  it("leaves on q and Ctrl-C, and gives the terminal back once", () => {
    view.show(state);
    expect([view.keys("q"), view.keys("\u0003")]).toEqual(["quit", "quit"]);
    view.close();
    view.close();
    view.redraw();
    expect(last()).toBe("\u001b[?7h\u001b[?25h\u001b[?1049l");
    expect(written.filter((text) => text.includes("\u001b[?1049l"))).toHaveLength(1);
  });
});

describe("openInBrowser", () => {
  it("tries the browser of Windows first under WSL", () => {
    expect(browsers({ WSL_DISTRO_NAME: "okala" })[0]).toBe("wslview");
    expect(browsers({})[0]).toBe("xdg-open");
  });

  it("takes the first program that works, and hands it the link alone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "okala-open-"));
    const program = async (name: string, script: string): Promise<string> => {
      await writeFile(join(dir, name), `#!/bin/sh\n${script}\n`);
      await chmod(join(dir, name), 0o755);
      return join(dir, name);
    };
    const [fails, works] = [await program("fails", "exit 3"), await program("works", `printf %s "$*" > ${dir}/out`)];
    expect(await openInBrowser("https://x/$(id)", [join(dir, "missing"), fails, works])).toBe(true);
    expect(await readFile(join(dir, "out"), "utf8")).toBe("https://x/$(id)");
    expect(await openInBrowser("https://x", [fails])).toBe(false);
  });
});
