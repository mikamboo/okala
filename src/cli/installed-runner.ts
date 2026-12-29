/** The checks runner of an installed spine: `okala-checks`, through sudo. */
import { join } from "node:path";
import { isolatedRunner, type ChecksRunner } from "../io/checks-runner.js";
import { commandCall } from "../io/frame.js";
import { CHECKS_USER, asUser } from "../io/layout.js";

/** Time the checks user gets to unpack the commit and clean up, on top of the script's own limit. */
const CHECKS_MARGIN_MS = 120_000;

export function installedRunner(home: string): ChecksRunner {
  return isolatedRunner({
    call: (timeoutMs) => commandCall(asUser(CHECKS_USER, "okala-checks"), { timeoutMs: timeoutMs + CHECKS_MARGIN_MS, maxBytes: 1024 * 1024 }),
    // One lock for every repository: a finished run kills every process of the checks user.
    lockPath: join(home, ".okala", "checks.lock"),
  });
}
