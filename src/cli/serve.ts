/** Answers one framed request on stdin and stdout; an error goes to stderr with exit code 1. */
import { decodeFrame, encodeFrame, type Frame } from "../io/frame.js";
import { enterTrustedProcess } from "./trusted-process.js";

export async function serveOnce(handle: (frame: Frame) => Promise<{ head: unknown; payload?: Buffer }>): Promise<void> {
  try {
    enterTrustedProcess();
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const { head, payload } = await handle(decodeFrame(Buffer.concat(chunks)));
    process.stdout.write(encodeFrame(head, payload));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
