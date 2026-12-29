/** Reads a secret: typed without echo in a terminal, or the whole of a pipe. */
import type { ReadStream } from "node:tty";
import { UsageError } from "./job.js";

/** The person left a question with Ctrl-C. */
export class Cancelled extends UsageError {}

type Input = Pick<ReadStream, "isTTY" | "setRawMode" | "setEncoding" | "on" | "off" | "pause" | "resume">;

export function readSecret(prompt: string, input: Input = process.stdin, write: (text: string) => void = (text) => process.stderr.write(text)): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    const terminal = input.isTTY;
    const finish = (error?: Error): void => {
      input.off("data", onData);
      input.off("end", onEnd);
      if (terminal) {
        input.setRawMode(false);
        write("\n");
      }
      input.pause();
      if (error === undefined) resolve(text.trim());
      else reject(error);
    };
    const onEnd = (): void => {
      finish();
    };
    const onData = (chunk: string): void => {
      if (!terminal) {
        text += chunk;
        return;
      }
      // A token copied over two lines would be stored cut, and only fail at the first run.
      if (/[\r\n]\s*\S/.test(chunk)) {
        finish(new UsageError("that was more than one line, nothing was stored: paste the token on one line"));
        return;
      }
      for (const key of chunk) {
        if (key === "\r" || key === "\n" || key === "\u0004") {
          finish();
          return;
        }
        if (key === "\u0003") {
          finish(new Cancelled("cancelled, nothing was stored"));
          return;
        }
        if (key === "\u007f" || key === "\b") text = text.slice(0, -1);
        else text += key;
      }
    };
    input.setEncoding("utf8");
    if (terminal) {
      write(prompt);
      input.setRawMode(true);
    }
    input.on("data", onData);
    input.on("end", onEnd);
    input.resume();
  });
}
