// Packs the built okala with its dependencies (RELEASING.md). Uses dist/: build first.
//   package.mjs <folder>          okala-<version>.tgz, for a GitHub release or to hand over
//   package.mjs <folder> --npm    the same, for npm: `okala upgrade` then follows npm
//   package.mjs <folder> --docker the same, for the Docker image: `okala upgrade` then refuses, and says how to pull
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { packOkala } from "../dist/ops/package.js";

const [out, flag, ...rest] = process.argv.slice(2);
try {
  if (out === undefined || out.startsWith("-") || rest.length > 0 || (flag !== undefined && flag !== "--npm" && flag !== "--docker")) throw new Error("usage: package.mjs <folder> [--npm | --docker]");
  process.stdout.write(`${await packOkala(fileURLToPath(new URL("..", import.meta.url)), out, flag === undefined ? {} : { channel: flag.slice(2) })}\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
