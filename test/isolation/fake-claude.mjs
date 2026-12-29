#!/usr/bin/env node
/**
 * Stands in for Claude Code in session.sh. It plays each agent from the prompt
 * okala gives it, obeys the `Stop` hook as the real one does, tells what it does
 * and reports a cost, one JSON message per line.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";

const args = process.argv.slice(2);
const flag = (name) => args[args.indexOf(name) + 1];
const prompt = args.includes("-p") ? flag("-p") : "";
const told = (name) => new RegExp(`^${name}: (.*)$`, "m").exec(prompt)?.[1];
const agent = told("Agent");
const log = (entry) => appendFileSync(join(homedir(), "claude.log"), `${JSON.stringify(entry)}\n`);
log({ agent, user: userInfo().username, cwd: process.cwd(), env: Object.keys(process.env).sort(), args });

if (agent === undefined) process.exit(7); // okala chat
const flagged = (name) => existsSync(join(homedir(), name));
if (flagged("limit")) {
  console.log(JSON.stringify({ type: "result", session_id: "s", subtype: "success", is_error: true, result: "You've hit your session limit", total_cost_usd: 0 }));
  process.exit(1);
}
if (flagged("hang")) {
  const child = spawn("sleep", ["300"]);
  writeFileSync(join(homedir(), "grandchild"), String(child.pid));
  await new Promise((resolve) => child.on("close", resolve));
}

const round = Number(/round (\d+) of/.exec(prompt)?.[1] ?? 0);
const write = (header) => {
  const path = told("Write your file to");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `---\nagent: ${agent}\n${header}---\n## Summary\n- Played by the fake Claude, round ${round}.\n`);
};
const commit = (script) => {
  writeFileSync("test.sh", script);
  execFileSync("git", ["add", "-A"]);
  execFileSync("git", ["commit", "-q", "-m", `test: round ${round}\n\nOkala-Job: ${told("Okala-Job")}\nOkala-Round: ${told("Okala-Round")}`]);
};
/** What each agent does, one entry per time it is asked to go on. */
const turns = {
  intake: [() => write("verdict: ACCEPT\nrisk: low\nkind: chore\n")],
  "spec-writer": [() => {}, () => write("verdict: DONE\n"), () => write("")],
  builder: round === 1
    ? [() => { write("verdict: READY\n"); writeFileSync("new.txt", "not committed"); }, () => commit("echo broken; exit 1\n"), () => commit("echo round 1\n")]
    : [() => { commit(`echo round ${round}\n`); write("verdict: READY\n"); }],
  "reviewer-code": [() => write(`verdict: ${round === 1 ? "CHANGES" : "PASS"}\n`)],
  approver: [() => write("verdict: APPROVE\n")],
}[agent];

if (!args.includes("--verbose") || flag("--output-format") !== "stream-json") throw new Error("Claude Code would refuse these options");
console.log(JSON.stringify({ type: "system", subtype: "init" }));
const input = { file_path: told("Write your file to"), content: "not for the journal" };
console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t", name: "Write", input }] } }));

const hook = JSON.parse(flag("--settings")).hooks.Stop[0].hooks[0];
const reasons = [];
for (const turn of turns) {
  turn();
  const { status, stdout, stderr } = spawnSync(hook.command, hook.args, { encoding: "utf8", input: "{}", timeout: hook.timeout * 1000 });
  if (status !== 0) throw new Error(`the Stop hook failed: ${stderr}`);
  if (stdout === "") break;
  const { decision, reason } = JSON.parse(stdout);
  if (decision === "block") reasons.push(reason.split("\n")[0]);
}
log({ agent, reasons });
console.log(JSON.stringify({ type: "result", session_id: "s", subtype: "success", is_error: false, result: "done", total_cost_usd: 0.25 }));
