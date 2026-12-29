/** Every spine scenario again, with the agents and the checks behind the exchange. */
import { setDefaultMode } from "./harness.js";

setDefaultMode("isolated");
await import("./scenarios.test.js");
