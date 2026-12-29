/** What the administration commands need from the machine; tests give them a folder instead of `/`. */
import { spawn } from "node:child_process";
import { chmod, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, join, relative, sep } from "node:path";

export interface RunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface System {
  /** `/` on a real machine. */
  readonly root: string;
  /** Owner of trusted files: 0 on a real machine. */
  readonly trustedUid: number;
  /** Runs a command; a non-zero exit is an answer, not an error. */
  run(file: string, args: readonly string[], env?: Readonly<Record<string, string>>): Promise<RunResult>;
}

/** A problem the administrator can fix; printed without a stack trace. */
export class SetupError extends Error {
  override readonly name = "SetupError";
}

export const realSystem: System = {
  root: "/",
  trustedUid: 0,
  run: (file, args, env = {}) =>
    new Promise((resolve) => {
      const child = spawn(file, [...args], { cwd: "/", env: { PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", LANG: "C.UTF-8", ...env }, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
      child.on("error", (error) => {
        resolve({ code: 127, stdout, stderr: error.message });
      });
      child.on("close", (code) => {
        resolve({ code: code ?? 1, stdout, stderr });
      });
    }),
};

export type Change = "created" | "updated" | "unchanged";

/** Writes a file atomically with an exact mode; `unchanged` when it already matches. */
export async function installFile(path: string, content: string, mode: number): Promise<Change> {
  const before = await readFile(path, "utf8").catch(() => null);
  if (before === content) {
    const info = await stat(path);
    if ((info.mode & 0o7777) === mode && info.uid === userInfo().uid) return "unchanged";
  }
  await mkdir(dirname(path), { recursive: true });
  // sudo ignores names with a dot in sudoers.d, so a leftover is harmless there.
  const temp = `${path}.okala-new`;
  try {
    await writeFile(temp, content, { mode: 0o600 });
    await chmod(temp, mode);
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
  return before === null ? "created" : "updated";
}

/** Why someone other than root could change `path`, or `null` if nobody can. */
export async function untrusted(system: System, path: string): Promise<string | null> {
  let current: string;
  try {
    current = await realpath(path);
  } catch {
    return `${path} does not exist`;
  }
  const root = await realpath(system.root);
  const parts = relative(root, current).split(sep);
  for (let depth = 0; depth <= parts.length; depth++) {
    const step = join(root, ...parts.slice(0, depth));
    const info = await stat(step);
    if (info.uid !== system.trustedUid) return `${step} does not belong to root`;
    if ((info.mode & 0o022) !== 0) return `${step} is writable by other users`;
  }
  return null;
}
