/** What the installed okala is doing right now, on Linux. */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { installRoot } from "../io/layout.js";
import { plain } from "../core/activity.js";
import type { System } from "./system.js";

const SCRIPTS = `${installRoot}/dist/cli/`;

/**
 * The programs of the installed okala that are running, in words. The `okala`
 * command itself (`index.js`) is left out: it only starts the others, and it may
 * be the caller.
 */
export async function runningPrograms(system: System): Promise<string[]> {
  const proc = join(system.root, "proc");
  const found = new Set<string>();
  for (const pid of (await readdir(proc).catch(() => [])).filter((name) => /^\d+$/.test(name))) {
    // A process can end between the two reads.
    const words = (await readFile(join(proc, pid, "cmdline"), "utf8").catch(() => "")).split("\0");
    // Node.js runs the script it gets first; anything else only mentions the path.
    const script = words[1] ?? "";
    if (!script.startsWith(SCRIPTS) || script === `${SCRIPTS}index.js`) continue;
    if (script !== `${SCRIPTS}session.js`) {
      found.add("a step of okala run");
      continue;
    }
    const repo = words[words.indexOf("--repo") + 1];
    found.add(plain(`okala ${words[2] ?? ""}${words.includes("--repo") && repo !== undefined ? ` for ${repo}` : ""}`));
  }
  return [...found].sort();
}
