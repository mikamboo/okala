import { access, chmod, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { PASSWORDLESS_PATH, allowPasswordless, passwordlessFinding, removePasswordless, sessionWords } from "../../src/ops/passwordless.js";
import { FakeMachine } from "./fake-system.js";

const session = "/usr/local/lib/okala/bin/okala-session";
const repo = { owner: "o", repo: "my.repo", baseBranch: "main" };
const other = { ...repo, repo: "other" };
let machine: FakeMachine;
const file = (): string => join(machine.root, PASSWORDLESS_PATH);
const rules = async (): Promise<string[]> => (await readFile(file(), "utf8")).split("\n").filter((line) => line !== "" && !line.startsWith("#"));

beforeEach(async () => { machine = await FakeMachine.create(); });

describe("allowPasswordless", () => {
  it("allows run, watch and status to the word, for one person and the registered repositories", async () => {
    expect(await allowPasswordless(machine, "dev", [repo])).toBe("created");
    const start = `dev ALL=(okala-agent) NOPASSWD: ${session}`;
    expect(await rules()).toEqual([
      `${start} status`,
      `${start} status --repo o/my.repo`,
      `${start} run --repo o/my.repo`,
      `${start} watch --repo o/my.repo`,
      `${start} watch --repo o/my.repo --once`,
    ]);
    expect(await allowPasswordless(machine, "dev", [repo])).toBe("unchanged");
  });

  it("never opens a shell, a forced run, or room for another argument", async () => {
    await allowPasswordless(machine, "dev", [repo, other]);
    const text = (await rules()).join("\n");
    expect(text).not.toMatch(/chat|verify|--force|[*?[\]^!]|SETENV/);
    expect(text).not.toMatch(new RegExp(`${session}$`, "m"));
  });

  it("uses the name of a file sudo reads", () => {
    expect(PASSWORDLESS_PATH).toMatch(/^\/etc\/sudoers\.d\/[\w-]+$/);
  });

  it.each([undefined, "", "root", "okala", "okala-agent", "okala-checks", "ALL", "%sudo", "#0", "a b", "a,b", "a\nb"])("refuses to give the right to %j", async (user) => {
    await expect(allowPasswordless(machine, user, [repo])).rejects.toThrow(/from your own account/);
    await expect(access(file())).rejects.toThrow();
  });

  it("does not take the right away from someone else", async () => {
    await allowPasswordless(machine, "dev", [repo]);
    await expect(allowPasswordless(machine, "eve", [repo])).rejects.toThrow(/already on for dev.*--off/);
    expect((await rules())[0]).toMatch(/^dev /);
  });

  it("installs nothing that visudo rejects", async () => {
    machine.answers.set("visudo", { code: 1, stderr: "syntax error" });
    await expect(allowPasswordless(machine, "dev", [repo])).rejects.toThrow(/syntax error/);
    await expect(access(file())).rejects.toThrow();
    await expect(access(join(machine.root, "etc/okala/passwordless.draft"))).rejects.toThrow();
  });
});

it("removePasswordless takes the right back, once", async () => {
  await allowPasswordless(machine, "dev", [repo]);
  expect(await removePasswordless(machine)).toBe(true);
  await expect(access(file())).rejects.toThrow();
  expect(await removePasswordless(machine)).toBe(false);
});

describe("passwordlessFinding", () => {
  it("tells whether it is on, and for whom", async () => {
    expect(await passwordlessFinding(machine, [repo])).toMatchObject({ status: "ok", detail: "off, sudo asks for your password" });
    await allowPasswordless(machine, "dev", [repo]);
    expect(await passwordlessFinding(machine, [repo])).toMatchObject({ status: "ok", detail: "run, watch and status, for dev" });
  });

  it("warns when a repository was added since", async () => {
    await allowPasswordless(machine, "dev", [repo]);
    expect(await passwordlessFinding(machine, [repo, other])).toMatchObject({ status: "warn", detail: "not on for o/other", fix: "sudo okala passwordless" });
  });

  it("fails on a rule okala would not write, or a file visudo rejects", async () => {
    await allowPasswordless(machine, "dev", [repo, other]);
    expect(await passwordlessFinding(machine, [repo])).toMatchObject({ status: "fail" });
    await allowPasswordless(machine, "dev", [repo]);
    machine.answers.set("visudo", { code: 1 });
    expect(await passwordlessFinding(machine, [repo])).toMatchObject({ status: "fail" });
    machine.answers.delete("visudo");
    await chmod(file(), 0o600);
    for (const wrong of [`dev ALL=(okala-agent) NOPASSWD: ${session}\n`, "dev ALL=(ALL) NOPASSWD: ALL\n", ""]) {
      await writeFile(file(), wrong);
      expect(await passwordlessFinding(machine, [repo]), wrong).toMatchObject({ status: "fail", fix: "sudo okala passwordless --off, then sudo okala passwordless" });
    }
  });
});

it("sessionWords keeps --force out of what a rule can match", async () => {
  await allowPasswordless(machine, "dev", [repo]);
  const allowed = (words: readonly string[]): Promise<boolean> => rules().then((lines) => lines.some((line) => line.endsWith(` ${session} ${words.join(" ")}`)));
  expect(await allowed(sessionWords("run", repo))).toBe(true);
  expect(await allowed(sessionWords("status"))).toBe(true);
  expect(await allowed(sessionWords("run", repo, ["--force"]))).toBe(false);
  expect(await allowed(sessionWords("chat", repo))).toBe(false);
});
