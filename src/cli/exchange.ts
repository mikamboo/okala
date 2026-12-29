/** `okala-exchange`: runs as `okala-agent`, started by the spine through sudo. */
import { userInfo } from "node:os";
import { serveExchange } from "../io/exchange.js";
import { serveOnce } from "./serve.js";

await serveOnce((frame) => serveExchange(userInfo().homedir, frame));
