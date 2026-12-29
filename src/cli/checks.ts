/** `okala-checks`: runs as `okala-checks`, started by the spine through sudo. */
import { userInfo } from "node:os";
import { serveChecks } from "../io/checks-runner.js";
import { ExchangeError } from "../io/frame.js";
import { CHECKS_USER } from "../io/layout.js";
import { serveOnce } from "./serve.js";

/** Ends whatever the checks left running, so it cannot touch the next run. */
function killLeftovers(): void {
  try {
    // Every process of this OS user except this one.
    process.kill(-1, "SIGKILL");
  } catch {
    // None left.
  }
}

await serveOnce(async (frame) => {
  // killLeftovers would end the whole session of any other user.
  if (userInfo().username !== CHECKS_USER) throw new ExchangeError(`run this as ${CHECKS_USER} only`);
  return { head: await serveChecks(frame, killLeftovers) };
});
