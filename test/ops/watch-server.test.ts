import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WATCH_VERSION, type FileRequest, type WatchState } from "../../src/core/watch.js";
import { FILES, serveWatch, type WatchServer } from "../../src/ops/watch-server.js";

const state = (repo: string): WatchState => ({
  v: WATCH_VERSION, repo, readAt: "2026-12-27T10:00:00.000Z", notice: null,
  run: { state: "none", startedAt: null, endedAt: null, spentUsd: 0, maxUsd: 15 }, jobs: [],
});

const read = ({ path }: FileRequest): Promise<string | null> => Promise.resolve(path === "spec.md" ? "# Spec <script>" : null);
const offering = (): WatchState => {
  const step = { name: "spec", state: "done", agent: "spec-writer", model: null, round: 0, startedAt: null, endedAt: null, costUsd: null, reason: "", actions: [] as { at: string; text: string }[] } as const;
  return { ...state("o/r"), jobs: [{ id: "issue-1", issue: 1, title: null, state: "idle", stage: "design", gate: null, round: 0, maxRounds: 3, risk: null, pr: null, costUsd: 0, maxUsd: 5, ask: null, nextTry: null,
    steps: [{ ...step, file: "spec.md" }, { ...step, file: "design.md" }] }] };
};

let dir: string;
let server: WatchServer;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "okala-web-"));
  for (const [name, [path]] of Object.entries(FILES)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), `content of ${name}`);
  }
  await writeFile(join(dir, "secret"), "secret");
  server = await serveWatch({ port: 0, now: () => 42, read, root: pathToFileURL(`${dir}/`) });
});
afterEach(async () => {
  await server.close();
  await rm(dir, { recursive: true });
});

/** `fetch` chooses the Host header itself and tidies paths; an attacker does not. */
function raw(path: string, headers: Record<string, string> = {}, method = "GET", to = { url: server.url, host: "127.0.0.1" }): Promise<{ status: number; body: string }> {
  const { port } = new URL(to.url);
  return new Promise((resolve, reject) => {
    request({ host: to.host, port, path, method, headers }, (response) => {
      let body = "";
      response.setEncoding("utf8").on("data", (chunk: string) => { body += chunk; }).on("end", () => { resolve({ status: response.statusCode ?? 0, body }); });
    }).on("error", reject).end();
  });
}

describe("the server of okala watch --web", () => {
  it("serves its files, and lets the page load nothing from elsewhere", async () => {
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[\w-]{32}\/$/);
    for (const [name, [, type]] of Object.entries(FILES)) {
      const response = await fetch(server.url + name);
      expect(await response.text()).toBe(`content of ${name}`);
      expect(response.headers.get("content-type")).toBe(`${type}; charset=utf-8`);
      expect(response.headers.get("content-security-policy")).toContain("default-src 'none'; script-src 'self'");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it("answers nothing without the token, or to another host name", async () => {
    const { pathname, host } = new URL(server.url);
    for (const path of ["/", "/events", "/web/page.js", `/${"x".repeat(32)}/events`, pathname.slice(0, -1)]) expect((await raw(path)).status, path).toBe(404);
    for (const other of ["evil.example", `evil.example:${new URL(server.url).port}`, "127.0.0.1"]) expect((await raw(pathname, { host: other })).status, other).toBe(404);
    expect((await raw(pathname, { host: host.replace("127.0.0.1", "localhost") })).status).toBe(200);
  });

  it("reads no other file, and changes nothing", async () => {
    const { pathname } = new URL(server.url);
    for (const name of ["secret", "../secret", "web/../../secret", "%2e%2e/secret", "constructor", "?x"]) {
      const { status, body } = await raw(pathname + name);
      expect([status, body.includes("secret")], name).toEqual([404, false]);
    }
    for (const method of ["POST", "PUT", "DELETE"]) expect((await raw(pathname, {}, method)).status).toBe(405);
  });

  it("opens as plain text the files the page shows, and no other", async () => {
    expect((await fetch(`${server.url}file?job=issue-1&path=spec.md`)).status).toBe(404);
    server.show(offering());
    const response = await fetch(`${server.url}file?job=issue-1&path=spec.md`);
    expect([response.status, response.headers.get("content-type"), await response.text()]).toEqual([200, "text/plain; charset=utf-8", "# Spec <script>"]);
    const gone = await fetch(`${server.url}file?job=issue-1&path=design.md`);
    expect([gone.status, await gone.text()]).toEqual([404, expect.stringContaining("not there")]);
    for (const asked of ["file", "file?job=issue-1&path=job.json", "file?job=issue-2&path=spec.md", "file?job=issue-1&path=../../token"]) expect((await fetch(server.url + asked)).status, asked).toBe(404);
  });

  it("pushes the last state at once, then each new one, and ends with the server", async () => {
    server.show(state("o/first"));
    const reader = (await fetch(`${server.url}events`)).body?.pipeThrough(new TextDecoderStream()).getReader();
    expect((await reader?.read())?.value).toBe(`data: ${JSON.stringify({ state: state("o/first"), now: 42 })}\n\n`);
    server.show(state("o/second"));
    expect((await reader?.read())?.value).toContain("o/second");
    await server.close();
    await expect(Promise.resolve(reader?.read())).rejects.toThrow();
  });

  it("skips to the last state for a tab that is late", async () => {
    const big = "x".repeat(300_000);
    const response = await fetch(`${server.url}events`);
    for (let i = 0; i < 100; i += 1) server.show(state(`${big}${String(i)}`));
    let text = "";
    for await (const chunk of response.body?.pipeThrough(new TextDecoderStream()) ?? []) {
      text += chunk;
      if (/x99","readAt[^\n]*\n\n$/.test(text)) break;
    }
    expect(text.split("data: ").length - 1).toBeLessThan(100);
  });

  it("says so when the port is taken", async () => {
    await expect(serveWatch({ port: Number(new URL(server.url).port), now: () => 0, read, root: pathToFileURL(`${dir}/`) })).rejects.toThrow("--port");
  });

  // Another address of this machine stands for the one a container's published port arrives at.
  it("listens on 127.0.0.1 alone, unless another address is given", async () => {
    await expect(raw("/", {}, "GET", { url: server.url, host: "127.0.0.2" })).rejects.toThrow("ECONNREFUSED");
  });

  it("on another address, still wants the token and the name of this machine", async () => {
    const open = await serveWatch({ port: 0, host: "0.0.0.0", now: () => 42, read, root: pathToFileURL(`${dir}/`) });
    try {
      const { host, pathname, port } = new URL(open.url);
      const to = { url: open.url, host: "127.0.0.2" };
      expect(open.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[\w-]{32}\/$/);
      expect((await raw(pathname, { host }, "GET", to)).status).toBe(200);
      expect((await raw("/", { host }, "GET", to)).status).toBe(404);
      for (const other of [`127.0.0.2:${port}`, `0.0.0.0:${port}`, `evil.example:${port}`]) expect((await raw(pathname, { host: other }, "GET", to)).status, other).toBe(404);
    } finally {
      await open.close();
    }
  });

  it("says so when the address is not one of this machine", async () => {
    await expect(serveWatch({ port: 0, host: "192.0.2.1", now: () => 0, read, root: pathToFileURL(`${dir}/`) })).rejects.toThrow("--host");
  });
});

describe("the files of the page", () => {
  const read = (path: string): Promise<string> => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

  it("shows the logo of okala, with nothing inside that its own headers would block", async () => {
    expect(await read("web/index.html")).toContain('<link rel="icon" type="image/svg+xml" href="favicon.svg">');
    expect(FILES["favicon.svg"]).toEqual(["web/favicon.svg", "image/svg+xml"]);
    expect(await read("web/favicon.svg")).not.toMatch(/<style|<script|style=/);
    const response = await fetch(`${server.url}favicon.svg`);
    expect(response.headers.get("content-security-policy")).toContain("img-src 'self'");
  });

  it("names every button that has only an icon", async () => {
    for (const [button] of (await read("web/index.html")).matchAll(/<(?:button|a)[^>]*>(?=<svg)/g)) expect(button).toMatch(/aria-label="[^"]+"/);
  });

  it("gives every colour a light and a dark value", async () => {
    const css = await read("web/style.css");
    const [root = ""] = /:root \{[^}]*\}/.exec(css) ?? [];
    expect(root).toContain("color-scheme: light dark");
    expect(css.replace(root, "")).not.toMatch(/#[0-9a-f]{3,8}\b(?=[^{}]*;)/i);
    for (const [, name = "", value = ""] of root.matchAll(/(--[\w-]+): ([^;]+);/g)) expect(value, name).toMatch(/^light-dark\(#\w{6}, #\w{6}\)$/);
  });

  it("serves every script the page loads", async () => {
    for (const [name, [path]] of Object.entries(FILES).filter(([, [path]]) => path.endsWith(".js"))) {
      const source = await read(path.replace("dist/", "src/").replace(/\.js$/, ".ts"));
      for (const [, type, from = ""] of source.matchAll(/^import (type )?.*from "(.*)";$/gm)) {
        if (type === undefined) expect(Object.keys(FILES), `${name} imports ${from}`).toContain(new URL(from, `http://x/${name}`).pathname.slice(1));
      }
    }
    for (const [, target = ""] of (await read("web/index.html")).matchAll(/(?:src|href)="(.+?)"/g)) expect(Object.keys(FILES)).toContain(target);
  });

  it("finds every element it draws in, and never writes HTML", async () => {
    const [page, html] = [await read("src/web/page.ts"), await read("web/index.html")];
    for (const [, id = ""] of page.matchAll(/byId\("(.+?)"\)/g)) expect(html).toContain(`id="${id}"`);
    expect(page).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  });
});
