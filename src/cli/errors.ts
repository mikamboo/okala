/** Prints an error for the terminal: 2 for a usage or config mistake, 130 for Ctrl-C at a question, 1 for the rest. */
import { ConfigError } from "../config/schema.js";
import { ExchangeError } from "../io/frame.js";
import { InstallError } from "../io/installed.js";
import { CANCELLED } from "../ops/guide.js";
import { SetupError } from "../ops/system.js";
import { draw, lookOf } from "../ops/terminal.js";
import { UsageError } from "./job.js";
import { Cancelled } from "./secret-input.js";

/** `okala … | head` closes the pipe early: the command goes on to its end, unheard. */
export function ignoreClosedPipe(stream: NodeJS.EventEmitter): void {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") throw error;
  });
}

/** `okala: …` in a log; the icon says it in a terminal. */
function complain(message: string): void {
  const look = lookOf(process.stderr, process.env);
  process.stderr.write(`${look === null ? `okala: ${message}` : draw(message, "fail", look)}\n`);
}

export function reportError(error: unknown): void {
  if (error instanceof ConfigError || error instanceof UsageError || error instanceof InstallError || error instanceof SetupError || error instanceof ExchangeError) {
    complain(error.message);
    process.exitCode = error instanceof Cancelled ? CANCELLED : 2;
    return;
  }
  complain(`unexpected error: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 1;
}
