import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parseAgentOutput } from "../../src/core/contract.js";
import type { RunSettings } from "../../src/core/work.js";
import { agentSession, chatSession, taskMessage, type AgentSession, type AgentTask } from "../../src/ops/agent-session.js";

const repo = { owner: "o", repo: "r", baseBranch: "main" };
const settings: RunSettings = {
  orchestrator: "claude-code", model: "sonnet", maxUsdPerRun: 15, stepTimeoutMinutes: 30, scheduleEvery: "10m",
  baseBranch: "main", checks: ".okala/checks.sh", maxRounds: 3, maxChangedLines: 400, protectedPaths: [".github/**"], surfaces: ["ui", "security"],
};
const ROLES = ["intake", "spec-writer", "architect", "builder", "reviewer-code", "reviewer-security", "reviewer-ux", "approver"];

const task = (agent: string, file: string, more: Partial<AgentTask> = {}): AgentTask => ({
  repo, settings, jobDir: "/h/jobs/issue-1", worktree: "/h/worktrees/issue-1", files: ["issue.md", "spec.md"], maxUsd: 2.5,
  job: { id: "issue-1", stage: "build", round: 2, runs: [], leftUsd: 5 }, run: { agent, model: "opus", file }, ...more,
});
const after = (session: Pick<AgentSession, "args">, flag: string): string => session.args[session.args.indexOf(flag) + 1] ?? "";
interface Settings {
  permissions: { allow: string[]; deny: string[]; blockWritesOutsideWorkingDirectories: boolean };
  hooks: { Stop: { hooks: { command: string; args: string[]; timeout: number }[] }[] };
}
const settingsOf = (session: Pick<AgentSession, "args">): Settings => JSON.parse(after(session, "--settings")) as Settings;

describe("the prompts", () => {
  it.each(ROLES)("%s shows an example okala accepts", async (role) => {
    const text = await readFile(new URL(`../../agents/${role}.md`, import.meta.url), "utf8");
    const example = /```markdown\n([\s\S]*?)\n```\n/.exec(`${text}\n`)?.[1] ?? "";
    expect(parseAgentOutput(role, example).meta.agent).toBe(role);
    expect(text).not.toMatch(/—/);
  });
});

describe("agentSession", () => {
  it("gives a reader no shell, and one file to write", async () => {
    const session = await agentSession(task("reviewer-code", "round-2/review-code.md"));
    expect(after(session, "--tools")).toBe("Read,Grep,Glob,Write,Edit");
    expect(after(session, "--system-prompt")).toMatch(/You are one agent in okala[\s\S]*# Your role: reviewer-code/);
    expect(settingsOf(session).permissions.allow).toEqual(["Edit(//h/jobs/issue-1/round-2/review-code.md)"]);
    expect(settingsOf(session).permissions.blockWritesOutsideWorkingDirectories).toBe(true);
    expect(session.timeoutMs).toBe(30 * 60_000);
    expect(session.env).not.toHaveProperty("GIT_AUTHOR_NAME");
  });

  it("gives the builder a shell, its worktree and a name on its commits", async () => {
    const session = await agentSession(task("builder", "round-2/build.md"));
    expect(after(session, "--tools")).toBe("Bash,Read,Edit,Write");
    expect(after(session, "--append-system-prompt")).toContain("# Your role: builder");
    const { allow, deny } = settingsOf(session).permissions;
    expect(allow).toEqual(["Bash", "Edit(//h/worktrees/issue-1/**)", "Edit(//h/jobs/issue-1/round-2/build.md)"]);
    expect(deny).toEqual(expect.arrayContaining(["Bash(sudo *)", "Bash(git push *)", "Read(~/.config/**)", "Read(~/.claude/**)"]));
    expect(session.timeoutMs).toBe(60 * 60_000);
    expect(session.env).toMatchObject({ GIT_AUTHOR_NAME: "okala builder", GIT_COMMITTER_EMAIL: "okala-builder@localhost" });
  });

  it.each(ROLES)("keeps %s apart from the project's settings, bounded and verified", async (role) => {
    const session = await agentSession(task(role, "x.md"));
    expect(session.cwd).toBe("/h/worktrees/issue-1");
    expect(after(session, "--add-dir")).toBe("/h/jobs/issue-1");
    expect(after(session, "--permission-mode")).toBe("dontAsk");
    expect(after(session, "--setting-sources")).toBe("");
    expect(session.args).toEqual(expect.arrayContaining(["--strict-mcp-config", "--disable-slash-commands"]));
    expect(after(session, "--model")).toBe("opus");
    expect(after(session, "--max-budget-usd")).toBe("2.50");
    const hook = settingsOf(session).hooks.Stop[0]?.hooks[0];
    expect(hook?.command).toBe("/usr/local/lib/okala/bin/okala-session");
    expect(hook?.args.join(" ")).toBe(`verify --repo o/r --job issue-1 --agent ${role} --file x.md --checks .okala/checks.sh --minutes 30`);
    expect(hook?.timeout).toBeGreaterThan(30 * 60);
  });
});

describe("taskMessage", () => {
  it("tells the builder its limits, its checks and its trailers", () => {
    expect(taskMessage(task("builder", "round-2/build.md"))).toBe(`Agent: builder
Job: issue-1, stage build, round 2 of 3
Job folder: /h/jobs/issue-1
Repository: /h/worktrees/issue-1 (your current folder), base branch origin/main
Write your file to: /h/jobs/issue-1/round-2/build.md

Files in the job folder:
- issue.md
- spec.md

Protected paths: .github/**
Largest diff okala merges alone: 400 changed lines, tests included
Checks script: bash .okala/checks.sh
Trailers of your commits:
Okala-Job: issue-1
Okala-Round: 2`);
  });

  it("tells intake the surfaces, and nothing of the kind to the others", () => {
    const job = { id: "issue-1", stage: "intake", round: 0, runs: [], leftUsd: 5 } as const;
    expect(taskMessage(task("intake", "intake.md", { job }))).toMatch(/Job: issue-1, stage intake\n[\s\S]*Surfaces this project knows: ui, security$/);
    expect(taskMessage(task("intake", "intake.md", { job, settings: { ...settings, surfaces: [] } }))).toMatch(/knows: none$/);
    expect(taskMessage(task("approver", "round-2/approve.md"))).toMatch(/- spec\.md$/);
  });
});

describe("chatSession", () => {
  it("reads without asking, and asks for the rest", async () => {
    const session = await chatSession(repo, settings, "/h");
    expect(after(session, "--permission-mode")).toBe("default");
    expect(after(session, "--append-system-prompt")).toContain("The repository is o/r.");
    expect(settingsOf(session).permissions.allow).toEqual([
      "Bash(sudo -n -H -u okala /usr/local/lib/okala/bin/okala-job --repo o/r summary)",
      "Bash(sudo -n -H -u okala /usr/local/lib/okala/bin/okala-job --repo o/r queue)",
    ]);
  });
});
