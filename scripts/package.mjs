// Packs the built okala with its dependencies (RELEASING.md). Uses dist/: build first.
//   package.mjs <folder>          okala-<version>.tgz, for a GitHub release or to hand over
//   package.mjs <folder> --npm    the same, for npm: `okala upgrade` then follows npm
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { packOkala } from "../dist/ops/package.js";

const [out, flag, ...rest] = process.argv.slice(2);
try {
  if (out === undefined || out.startsWith("-") || rest.length > 0 || (flag !== undefined && flag !== "--npm")) throw new Error("usage: package.mjs <folder> [--npm]");
  process.stdout.write(`${await packOkala(fileURLToPath(new URL("..", import.meta.url)), out, { npm: flag === "--npm" })}\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
