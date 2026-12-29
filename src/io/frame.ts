/**
 * How two okala processes under different OS users talk: one JSON line, then
 * raw bytes, on stdin and stdout. Nothing else crosses the boundary: no shared
 * folder, no path one side opens for the other.
 */
import { spawn } from "node:child_process";

export class ExchangeError extends Error {
  override readonly name = "ExchangeError";
}

export interface Frame {
  readonly head: unknown;
  readonly payload: Buffer;
}

const NEWLINE = 0x0a;

export function encodeFrame(head: unknown, payload: Buffer = Buffer.alloc(0)): Buffer {
  return Buffer.concat([Buffer.from(`${JSON.stringify(head)}\n`, "utf8"), payload]);
}

export function decodeFrame(data: Buffer): Frame {
  const end = data.indexOf(NEWLINE);
  if (end === -1) throw new ExchangeError("malformed message: no header line");
  let head: unknown;
  try {
    head = JSON.parse(data.subarray(0, end).toString("utf8"));
  } catch {
    throw new ExchangeError("malformed message: the header is not JSON");
  }
  return { head, payload: data.subarray(end + 1) };
}

/** Sends one frame to the other side and resolves to its answer. */
export type Call = (head: unknown, payload?: Buffer) => Promise<Frame>;

export interface CommandCallOptions {
  readonly timeoutMs: number;
  /** Largest answer accepted; the other side is not trusted. */
  readonly maxBytes: number;
}

/**
 * A `Call` that starts `command` once per message. The child gets only a
 * `PATH`: never the spine's environment, which may hold a token.
 */
export function commandCall(command: readonly [string, ...string[]], options: CommandCallOptions): Call {
  return (head, payload) =>
    new Promise((resolve, reject) => {
      const [file, ...args] = command;
      const child = spawn(file, args, { cwd: "/", env: { PATH: process.env.PATH ?? "/usr/bin:/bin" }, stdio: ["pipe", "pipe", "pipe"] });
      const chunks: Buffer[] = [];
      let size = 0;
      let stderr = "";
      let settled = false;
      const settle = (finish: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        finish();
      };
      const abort = (message: string): void => {
        settle(() => {
          // Through sudo the child belongs to root and cannot be killed from
          // here; closing its pipes ends it.
          child.kill("SIGKILL");
          child.stdin.destroy();
          child.stdout.destroy();
          child.stderr.destroy();
          reject(new ExchangeError(message));
        });
      };
      const timer = setTimeout(() => {
        abort(`${file} did not answer within ${String(options.timeoutMs)} ms`);
      }, options.timeoutMs);
      child.stdout.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > options.maxBytes) abort(`${file} answered more than ${String(options.maxBytes)} bytes`);
        else chunks.push(chunk);
      });
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
        stderr = (stderr + chunk).slice(-2000);
      });
      // The child may exit before reading everything; its exit code says why.
      child.stdin.on("error", () => undefined);
      child.on("error", (error) => {
        settle(() => {
          reject(new ExchangeError(`cannot run ${file}: ${error.message}`));
        });
      });
      child.on("close", (code) => {
        settle(() => {
          if (code !== 0) {
            reject(new ExchangeError(`${file} failed (${code === null ? "killed" : `exit ${String(code)}`}): ${stderr.trim() || "no message"}`));
            return;
          }
          try {
            resolve(decodeFrame(Buffer.concat(chunks)));
          } catch (error) {
            reject(error instanceof Error ? error : new ExchangeError(String(error)));
          }
        });
      });
      child.stdin.end(encodeFrame(head, payload));
    });
}
