// Maintainer's tool, see RELEASING.md. Uses dist/, which `pnpm release:prepare` builds first.
//   release.mjs prepare <version>   writes the version and its changelog section
//   release.mjs notes <version>     prints the notes of a version
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { URL } from "node:url";
import { cutRelease, notesOf } from "../dist/core/changelog.js";
import { formatVersion, nextVersions, parseVersion } from "../dist/core/version.js";

const at = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(at(path), "utf8");

function prepare(wanted) {
  const manifest = read("package.json");
  const { version: current } = JSON.parse(manifest);
  const parsed = parseVersion(current);
  if (parsed === null) throw new Error(`package.json holds ${current}, which is not a release number`);
  const next = nextVersions(parsed).map(formatVersion);
  if (!next.includes(wanted)) throw new Error(`after ${current} comes ${next.join(", ")}; not ${wanted || "nothing"}`);
  // A fix changes no format: the files of its minor version still hold.
  if (wanted.endsWith(".0") && !existsSync(at(`test/compat/${wanted}/config.yml`))) {
    throw new Error(`test/compat/${wanted}/ is missing: copy the folder of the previous version, then bring it to what ${wanted} writes`);
  }
  const changelog = cutRelease(read("CHANGELOG.md"), { version: wanted, date: new Date().toISOString().slice(0, 10) });
  writeFileSync(at("CHANGELOG.md"), changelog);
  writeFileSync(at("package.json"), manifest.replace(`"version": "${current}"`, `"version": "${wanted}"`));
  process.stdout.write(`${current} -> ${wanted}. Read its section in CHANGELOG.md, then open the pull request (RELEASING.md).\n`);
}

function notes(version) {
  const text = notesOf(read("CHANGELOG.md"), version);
  if (!text) throw new Error(`CHANGELOG.md has no notes for ${version}`);
  process.stdout.write(`${text}\n`);
}

const [command, version = ""] = process.argv.slice(2);
try {
  if (command === "prepare") prepare(version);
  else if (command === "notes") notes(version);
  else throw new Error("usage: release.mjs prepare|notes <version>");
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
