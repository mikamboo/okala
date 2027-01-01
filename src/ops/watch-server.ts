/**
 * The local server of `okala watch --web`: one page, the few files it needs, and
 * a stream of states, and the files the agents wrote.
 *
 * It listens on this machine only, unless told otherwise (a container, decision
 * 056), but every program and every web page open here can reach it. So the address holds a random token, and a request that
 * does not name this server as its host is refused: another site that points its
 * own name at 127.0.0.1 learns nothing.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { offers, type FileRequest, type WatchState } from "../core/watch.js";
import { SetupError } from "./system.js";

/** Every file the page can ask for; nothing else is ever read. */
export const FILES: Readonly<Record<string, readonly [path: string, type: string]>> = {
  "": ["web/index.html", "text/html"],
  "style.css": ["web/style.css", "text/css"],
  "favicon.svg": ["web/favicon.svg", "image/svg+xml"],
  "web/page.js": ["dist/web/page.js", "text/javascript"],
  "web/markdown.js": ["dist/web/markdown.js", "text/javascript"],
  "web/view.js": ["dist/web/view.js", "text/javascript"],
  "core/present.js": ["dist/core/present.js", "text/javascript"],
};

const HEADERS = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
} as const;

export interface WatchServer {
  /** The link to open, token included. */
  readonly url: string;
  show(state: WatchState): void;
  close(): Promise<void>;
}

export interface ServerOptions {
  /** 0 takes a free one. */
  readonly port: number;
  /** The address to listen on. The link, and the host a request must name, stay 127.0.0.1. */
  readonly host?: string;
  readonly now: () => number;
  /** The text an agent wrote; `null` when there is nothing to show. */
  readonly read: (file: FileRequest) => Promise<string | null>;
  /** Folder of the package. */
  readonly root?: URL;
}

const PACKAGE = new URL("../../", import.meta.url);

export async function serveWatch({ port, host = "127.0.0.1", now, read, root = PACKAGE }: ServerOptions): Promise<WatchServer> {
  const files = new Map(await Promise.all(Object.entries(FILES).map(async ([name, [path, type]]) => [name, { type, body: await readFile(new URL(path, root)) }] as const)));
  const token = randomBytes(24).toString("base64url");
  const viewers = new Set<ServerResponse>();
  const late = new Set<ServerResponse>();
  let last: WatchState | undefined;
  let hosts: readonly string[] = [];

  const refuse = (response: ServerResponse, status: number): void => {
    response.writeHead(status, { ...HEADERS, "content-type": "text/plain; charset=utf-8" }).end(status === 405 ? "read only\n" : "not found: open the whole link okala watch gave\n");
  };
  const message = (state: WatchState): string => `data: ${JSON.stringify({ state, now: now() })}\n\n`;

  const answer = (request: IncomingMessage, response: ServerResponse): void => {
    if (!hosts.includes(request.headers.host ?? "")) { refuse(response, 404); return; }
    const [, given = "", ...rest] = (request.url ?? "").split("/");
    if (!sameToken(given, token) || rest.length === 0) { refuse(response, 404); return; }
    if (request.method !== "GET") { refuse(response, 405); return; }
    const [name = "", query = ""] = rest.join("/").split("?");
    if (name === "file") {
      const asked = new URLSearchParams(query);
      const file = { job: asked.get("job") ?? "", path: asked.get("path") ?? "" };
      // Only what the page shows can be asked for.
      if (last === undefined || !offers(last, file)) { refuse(response, 404); return; }
      void read(file).then((text) => {
        response.writeHead(text === null ? 404 : 200, { ...HEADERS, "content-type": "text/plain; charset=utf-8" }).end(text ?? "This file is not there: the agent wrote nothing, or it was replaced.\n");
      });
      return;
    }
    if (query !== "") { refuse(response, 404); return; }
    if (name === "events") {
      response.writeHead(200, { ...HEADERS, "content-type": "text/event-stream" });
      response.flushHeaders();
      viewers.add(response);
      response.on("close", () => {
        viewers.delete(response);
        late.delete(response);
      });
      // A tab too slow to follow skips to the last state, instead of piling them up in memory.
      response.on("drain", () => { if (late.delete(response) && last !== undefined) response.write(message(last)); });
      if (last !== undefined) response.write(message(last));
      return;
    }
    const file = files.get(name);
    if (file === undefined) { refuse(response, 404); return; }
    response.writeHead(200, { ...HEADERS, "content-type": `${file.type}; charset=utf-8` }).end(file.body);
  };

  const server = createServer(answer);
  await new Promise<void>((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRNOTAVAIL") reject(new SetupError(`${host} is not an address of this machine; choose another with --host, or leave it out`));
      else reject(error.code === "EADDRINUSE" || error.code === "EACCES" ? new SetupError(`port ${String(port)} cannot be used (${error.code}); choose another with --port, or leave it out`) : error);
    });
    server.listen(port, host, resolve);
  });
  const { port: taken } = server.address() as AddressInfo;
  hosts = [`127.0.0.1:${String(taken)}`, `localhost:${String(taken)}`];

  return {
    url: `http://127.0.0.1:${String(taken)}/${token}/`,
    show(state) {
      last = state;
      for (const viewer of viewers) {
        if (viewer.writableNeedDrain) late.add(viewer);
        else viewer.write(message(state));
      }
    },
    close: () => new Promise((resolve) => {
      server.close(() => { resolve(); });
      server.closeAllConnections();
    }),
  };
}

function sameToken(given: string, token: string): boolean {
  const [a, b] = [Buffer.from(given), Buffer.from(token)];
  return a.length === b.length && timingSafeEqual(a, b);
}
