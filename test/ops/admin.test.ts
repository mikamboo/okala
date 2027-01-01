import { access, chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeGitHub } from "../../src/github/fake.js";
import { ProbeUnavailable, TokenRefused, type TokenReport } from "../../src/github/probe.js";
import type { ChecksRunner } from "../../src/io/checks-runner.js";
import { tokenPath } from "../../src/io/installed.js";
import { claudeTokenPath, findClaude, serveAdmin, type AdminDeps } from "../../src/ops/admin.js";
import type { Finding } from "../../src/ops/report.js";
import { fixtureRepo } from "../io/fixture-repo.js";
import { FakeMachine } from "./fake-system.js";

const remote = vi.hoisted(() => ({ url: "" }));
vi.mock("../../src/github/remote.js", async (original) => ({ ...(await original<object>()), githubHttpsUrl: () => remote.url }));

async function project(files: Record<string, string>): Promise<string> {
  const fixture = await fixtureRepo();
  await fixture.commit("base", files);
  return fixture.withRemote();
}

const repo = { owner: "o", repo: "r", baseBranch: "main" };
const report: TokenReport = { login: "bot", privateRepo: true, missing: [], expiresAt: "2027-06-01 00:00:00 UTC" };
let machine: FakeMachine;
let home: string;
let github: FakeGitHub;
let outcome: { exitCode: number | null; timedOut: boolean; log: string };
const runner: ChecksRunner = { reserve: () => Promise.resolve(() => Promise.resolve()), run: () => Promise.resolve({ ...outcome }) };
const deps = (user: string, more: Partial<AdminDeps> = {}): AdminDeps => ({ user, home, system: machine, runner, now: () => Date.parse("2026-12-26T00:00:00Z"), probe: () => Promise.resolve(report), github: () => github, ...more });
const send = (d: AdminDeps, head: unknown, payload = "") => serveAdmin(d, { head, payload: Buffer.from(payload) });
async function diagnose(d: AdminDeps, checks = false): Promise<Map<string, Finding>> {
  const { head } = await send(d, { op: "doctor", repos: [repo], checks });
  return new Map((head as { findings: Finding[] }).findings.map((f) => [f.name, f]));
}

beforeEach(async () => {
  machine = await FakeMachine.create();
  home = await mkdtemp(join(tmpdir(), "okala-admin-"));
  outcome = { exitCode: 0, timedOut: false, log: "" };
  github = new FakeGitHub("bot");
});

describe("storing credentials", () => {
  const stored = (path: string): Promise<boolean> => access(path).then(() => true, () => false);

  it("stores a verified GitHub token, private, without repeating it", async () => {
    const { head } = await send(deps("okala"), { op: "store-github", repo }, "github_pat_ok\n");
    expect(await readFile(tokenPath(home, repo), "utf8")).toBe("github_pat_ok\n");
    expect((await stat(tokenPath(home, repo))).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(head)).toMatch(/acts as bot.*write access is only seen at the first write/);
    expect(JSON.stringify(head)).not.toContain("github_pat_ok");
  });

  it("keeps the previous token when the new one is refused", async () => {
    await send(deps("okala"), { op: "store-github", repo }, "github_pat_old");
    const refused = deps("okala", { probe: () => Promise.reject(new TokenRefused("expired")) });
    await expect(send(refused, { op: "store-github", repo }, "github_pat_new")).rejects.toThrow("expired");
    const partial = deps("okala", { probe: () => Promise.resolve({ ...report, missing: ["Actions"] }) });
    await expect(send(partial, { op: "store-github", repo }, "github_pat_new")).rejects.toThrow(/cannot read: Actions/);
    await expect(send(deps("okala"), { op: "store-github", repo }, "two words")).rejects.toThrow(/single word/);
    expect(await readFile(tokenPath(home, repo), "utf8")).toBe("github_pat_old\n");
  });

  it("stores a Claude token for the agent only", async () => {
    await expect(send(deps("okala-agent"), { op: "store-claude" }, "sk-ant-api-key")).rejects.toThrow(/setup-token/);
    await expect(send(deps("okala"), { op: "store-claude" }, "sk-ant-oat01-x")).rejects.toThrow(/runs as okala-agent/);
    await expect(send(deps("okala-agent"), { op: "store-github", repo }, "github_pat_x")).rejects.toThrow(/runs as okala, not/);
    expect(await stored(claudeTokenPath(home))).toBe(false);
    await send(deps("okala-agent"), { op: "store-claude" }, "sk-ant-oat01-x");
    expect((await stat(claudeTokenPath(home))).mode & 0o777).toBe(0o600);
  });

  it("refuses an unknown request or a path in a repository name", async () => {
    await expect(send(deps("okala"), { op: "shell" })).rejects.toThrow(/invalid request/);
    await expect(send(deps("okala"), { op: "store-github", repo: { ...repo, repo: "../x" } }, "github_pat_x")).rejects.toThrow(/invalid request/);
  });
});

describe("doctor, inside okala", () => {
  beforeEach(async () => {
    remote.url = await project({ ".okala/config.yml": "owners: [me]\nqueue_label: Okala\n", ".okala/checks.sh": "exit 0\n" });
    await send(deps("okala"), { op: "store-github", repo }, "github_pat_ok");
  });

  it("creates the missing labels, and leaves the others as they are", async () => {
    await github.ensureLabel({ name: "Risk/Low", color: "123456", description: "mine" });
    const { head } = await send(deps("okala"), { op: "labels", repo });
    expect((head as { created: string[] }).created).toContain("Okala");
    expect(github.labels.get("Risk/Low")?.color).toBe("123456");
    expect(github.labels.has("risk/low")).toBe(false);
    expect((await send(deps("okala"), { op: "labels", repo })).head).toEqual({ created: [] });
    await expect(send(deps("okala-agent"), { op: "labels", repo })).rejects.toThrow(/runs as okala/);
  });

  it("creates the labels before the project has a config", async () => {
    remote.url = await project({ "README.md": "hi\n" });
    const { head } = await send(deps("okala"), { op: "labels", repo });
    expect((head as { created: string[] }).created).toContain("okala");
  });

  it("does not guess a label name when the config is invalid", async () => {
    remote.url = await project({ ".okala/config.yml": "owners: [me]\nremoved_key: 1\n" });
    await expect(send(deps("okala"), { op: "labels", repo })).rejects.toThrow(/removed_key/);
    expect(github.labels.size).toBe(0);
  });

  it("tells a config it refuses from one it cannot read", async () => {
    const ask = async (d = deps("okala")): Promise<unknown> => (await send(d, { op: "configs", repos: [repo] })).head;
    expect(await ask()).toEqual({ configs: [{ repo: "o/r", state: "valid", detail: "" }] });
    remote.url = await project({ ".okala/config.yml": "owners: [me]\nremoved_key: 1\n" });
    expect(await ask()).toMatchObject({ configs: [{ repo: "o/r", state: "invalid", detail: expect.stringContaining("removed_key") as string }] });
    remote.url = "/nowhere";
    expect(await ask()).toMatchObject({ configs: [{ state: "unknown" }] });
    await rm(tokenPath(home, repo));
    expect(await ask()).toMatchObject({ configs: [{ state: "unknown", detail: expect.stringContaining("GitHub token") as string }] });
    await expect(ask(deps("okala-agent"))).rejects.toThrow(/runs as okala/);
  });

  it("checks the machine alone, without the project", async () => {
    remote.url = await project({ "README.md": "hi\n" });
    const { head } = await send(deps("okala"), { op: "doctor", repos: [repo], checks: true, machine: true });
    const { findings } = head as { findings: Finding[] };
    expect(findings).toHaveLength(1);
    expect(findings).toMatchObject([{ status: "ok", id: "github-token:o/r" }]);
  });

  it("tells a refused or missing token from a GitHub that does not answer", async () => {
    const ask = async (more: Partial<AdminDeps> = {}): Promise<Finding[]> => ((await send(deps("okala", more), { op: "doctor", repos: [repo], checks: false, machine: true })).head as { findings: Finding[] }).findings;
    expect(await ask({ probe: () => Promise.reject(new ProbeUnavailable("offline")) })).toMatchObject([{ status: "fail", id: "github-unavailable:o/r" }]);
    expect(await ask({ probe: () => Promise.reject(new TokenRefused("expired")) })).toMatchObject([{ status: "fail", id: "github-token:o/r" }]);
    await rm(tokenPath(home, repo));
    expect(await ask()).toMatchObject([{ status: "fail", id: "github-token:o/r" }]);
  });

  it("warns about missing labels", async () => {
    expect((await diagnose(deps("okala"))).get("labels of o/r")).toMatchObject({ status: "warn", fix: "sudo okala labels --repo o/r" });
  });

  it("is green on a sound project, and leaves no worktree behind", async () => {
    await send(deps("okala"), { op: "labels", repo });
    const findings = await diagnose(deps("okala"), true);
    expect([...findings.values()].map((f) => f.status)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(findings.get("checks of o/r")?.detail).toBe("green on origin/main");
    expect((await readdir(join(home, ".okala/o/r"))).filter((name) => name.startsWith("doctor-"))).toEqual([]);
  });

  it("shows why the base branch is red", async () => {
    outcome = { exitCode: 2, timedOut: false, log: "1 test failed\n" };
    expect((await diagnose(deps("okala"), true)).get("checks of o/r")).toMatchObject({ status: "fail", detail: expect.stringMatching(/exit 2.*1 test failed/) as string });
    outcome = { exitCode: null, timedOut: true, log: "" };
    expect((await diagnose(deps("okala"), true)).get("checks of o/r")?.detail).toMatch(/timed out/);
    const busy = { ...runner, reserve: () => Promise.reject(new Error("checks are busy")) };
    expect((await diagnose(deps("okala", { runner: busy }), true)).get("checks of o/r")?.detail).toBe("checks are busy");
    expect((await diagnose(deps("okala"))).has("checks of o/r")).toBe(false);
  });

  it("reports a project without config or checks", async () => {
    remote.url = await project({ ".okala/config.yml": "owners: [me]\n" });
    expect((await diagnose(deps("okala"))).get("checks of o/r")?.status).toBe("fail");
    home = await mkdtemp(join(tmpdir(), "okala-admin-"));
    await send(deps("okala"), { op: "store-github", repo }, "github_pat_ok");
    remote.url = await project({ "README.md": "x" });
    expect((await diagnose(deps("okala"))).get("config of o/r")?.status).toBe("fail");
  });

  it("judges the token", async () => {
    const token = async (probe: NonNullable<AdminDeps["probe"]>) => (await diagnose(deps("okala", { probe }))).get("GitHub token for o/r");
    expect(await token(() => Promise.resolve({ ...report, expiresAt: "2026-12-30 00:00:00 UTC" }))).toMatchObject({ status: "warn", detail: "expires in 4 days" });
    expect(await token(() => Promise.resolve({ ...report, missing: ["Actions"] }))).toMatchObject({ status: "fail", detail: "cannot read Actions" });
    expect((await token(() => Promise.resolve({ ...report, privateRepo: false, expiresAt: null })))?.detail).toMatch(/public repository, so reading proves no permission/);
    expect((await token(() => Promise.reject(new TokenRefused("revoked"))))?.fix).toBe("sudo okala auth github --repo o/r");
    expect((await token(() => Promise.reject(new ProbeUnavailable("offline"))))?.fix).toMatch(/again once GitHub answers/);
  });
});

describe("doctor, inside the unprivileged accounts", () => {
  beforeEach(() => {
    machine.answers.set("/usr/bin/sudo -n -u okala /bin/true", { code: 1 });
    machine.answers.set("/usr/bin/sudo -n -u okala /usr/local/lib/okala/bin/okala-job --config", { code: 1, stderr: "error: unknown option '--config'" });
  });

  it("is green when the boundary holds", async () => {
    const agent = await diagnose(deps("okala-agent"));
    for (const name of ["secrets, seen by okala-agent", "sudo for okala-agent", "spine, called by okala-agent"]) expect(agent.get(name)?.status, name).toBe("ok");
    expect([...(await diagnose(deps("okala-checks"))).values()].map((f) => f.status)).toEqual(["ok", "ok", "ok"]);
  });

  it("fails on each hole", async () => {
    const secret = join(machine.root, tokenPath("/home/okala", repo));
    await mkdir(dirname(secret), { recursive: true });
    await writeFile(secret, "x");
    machine.answers.set("/usr/bin/sudo -n -u okala /bin/true", { code: 0 });
    machine.answers.set("/usr/bin/sudo -n -u okala /usr/local/lib/okala/bin/okala-job --config", { code: 0 });
    const agent = await diagnose(deps("okala-agent"));
    expect(agent.get("secrets, seen by okala-agent")?.detail).toMatch(/tokens\/o__r/);
    expect(agent.get("sudo for okala-agent")?.status).toBe("fail");
    expect(agent.get("spine, called by okala-agent")).toMatchObject({ status: "fail", detail: "accepts a config chosen by the agent" });
    machine.answers.set("/usr/bin/sudo -n -u okala /usr/local/lib/okala/bin/okala-job --help", { code: 1, stderr: "a password is required" });
    expect((await diagnose(deps("okala-agent"))).get("spine, called by okala-agent")?.detail).toBe("a password is required");
    machine.answers.set("git --version", { code: 127 });
    expect((await diagnose(deps("okala-checks"))).get("tools of okala-checks")?.detail).toBe("cannot run git");
  });

  it("checks Claude Code's version and login", async () => {
    const claude = join(home, ".local/bin/claude");
    // Without the version, as the paths of the machine running the tests may hold a Claude Code.
    if ((await findClaude(home)) === null) expect((await diagnose(deps("okala-agent"))).get("Claude Code")).toMatchObject({ status: "fail", id: "claude-missing" });
    await mkdir(dirname(claude), { recursive: true });
    await writeFile(claude, "");
    await chmod(claude, 0o755);
    expect(await findClaude(home)).toBe(claude);
    machine.answers.set(`${claude} --version`, { stdout: "2.1.99 (Claude Code)" });
    machine.answers.set(`${claude} auth status`, { code: 1 });
    let found = await diagnose(deps("okala-agent"));
    expect(found.get("Claude Code")).toMatchObject({ status: "fail", id: "claude-code", detail: expect.stringMatching(/2\.1\.99/) as string });
    expect(found.get("Claude login")).toMatchObject({ status: "fail", id: "claude-login" });
    machine.answers.set(`${claude} --version`, { stdout: "2.2.0 (Claude Code)" });
    machine.answers.set(`${claude} auth status`, { code: 0 });
    found = await diagnose(deps("okala-agent"));
    expect(found.get("Claude Code")?.status).toBe("ok");
    expect(found.get("Claude login")).toMatchObject({ status: "warn", id: "claude-login" });
    await send(deps("okala-agent"), { op: "store-claude" }, "sk-ant-oat01-x");
    expect((await diagnose(deps("okala-agent"))).get("Claude login")?.status).toBe("ok");
  });

  it("in the Docker image, does not suggest installing or updating Claude Code by hand", async () => {
    const claude = join(home, ".local/bin/claude");
    const inImage = (): AdminDeps => deps("okala-agent", { channel: "docker" });
    // Without the version, as the paths of the machine running the tests may hold a Claude Code.
    if ((await findClaude(home)) === null) expect((await diagnose(inImage())).get("Claude Code")?.fix).toBe("on the host: docker compose restart okala");
    await mkdir(dirname(claude), { recursive: true });
    await writeFile(claude, "");
    await chmod(claude, 0o755);
    machine.answers.set(`${claude} --version`, { stdout: "2.1.99 (Claude Code)" });
    // The next start would put the version of the image back over any other one.
    expect((await diagnose(inImage())).get("Claude Code")?.fix).toMatch(/docker compose pull.*OKALA_CLAUDE_VERSION/);
  });
});
