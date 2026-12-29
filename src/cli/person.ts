/** The developer's own account and terminal, for `okala upgrade`. */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { question, type Out } from "../ops/terminal.js";
import type { UpgradeHost } from "../ops/upgrade.js";

/** One line, trimmed; null when the input closes or on Ctrl-C. */
export function askLine(asked: string, input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): Promise<string | null> {
  return new Promise((resolve) => {
    const terminal = createInterface({ input, output });
    terminal.on("SIGINT", () => { terminal.close(); });
    terminal.on("close", () => { resolve(null); });
    terminal.question(asked, (answer) => {
      resolve(answer.trim());
      terminal.close();
    });
  });
}

/** Only `y` or `yes` is a yes: not an empty line, a closed input or Ctrl-C. */
export function askYes(asked: string, input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): Promise<boolean> {
  return askLine(asked, input, output).then((answer) => answer !== null && /^y(es)?$/i.test(answer));
}

export const personHost = (out: Out): UpgradeHost => ({
  out,
  confirm: (text) => askYes(question(text)),
  // git may ask for a password: it does so on the terminal, not through these pipes.
  run: (file, args, cwd) =>
    new Promise((resolve) => {
      const child = spawn(file, [...args], { ...(cwd === undefined ? {} : { cwd }), stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
      child.on("error", (error) => { resolve({ code: 127, stdout, stderr: error.message }); });
      child.on("close", (code) => { resolve({ code: code ?? 1, stdout, stderr }); });
    }),
  show: (file, args, cwd) =>
    new Promise((resolve) => {
      const child = spawn(file, [...args], { cwd, stdio: "inherit", env: { ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: "0" } });
      child.on("error", (error) => {
        out(`cannot run ${file}: ${error.message}`, "fail");
        resolve(127);
      });
      // As a shell reports Ctrl-C.
      child.on("close", (code, signal) => { resolve(code ?? (signal === "SIGINT" ? 130 : 1)); });
    }),
});
