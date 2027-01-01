import { chmod, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { Call } from "../../src/io/frame.js";
import { doctor } from "../../src/ops/doctor.js";
import { ok, render, warn, type Finding } from "../../src/ops/report.js";
import { installOkala } from "../../src/ops/install.js";
import { FakeMachine, fakePackage } from "./fake-system.js";

let machine: FakeMachine;
let asked: string[];
const answering = (findings: unknown) => (user: string): Call => () => {
  asked.push(user);
  return Promise.resolve({ head: { findings }, payload: Buffer.alloc(0) });
};
async function examine(admin = answering([ok("inside", "fine")]), version = "1.2.3", published: () => Promise<string> = () => Promise.reject(new Error("npm was asked"))) {
  asked = [];
  const found: Finding[] = [];
  const healthy = await doctor(machine, { admin, version, checks: true, published }, (finding) => found.push(finding));
  return { healthy, bad: found.filter((f) => f.status !== "ok"), found };
}

beforeEach(async () => {
  machine = await FakeMachine.create();
  await installOkala(machine, { repo: "o/r", source: await fakePackage(), nodeCandidates: ["/usr/bin/node"], out: () => undefined });
});

describe("doctor", () => {
  it("is green right after okala install, and asks each account", async () => {
    const { healthy, bad } = await examine();
    expect({ healthy, bad }).toEqual({ healthy: true, bad: [] });
    expect(asked).toEqual(["okala-checks", "okala-agent", "okala"]);
  });

  it("asks each account about the machine alone", async () => {
    const heads: unknown[] = [];
    const admin = () => (head: unknown) => {
      heads.push(head);
      return Promise.resolve({ head: { findings: [{ ...ok("inside", "fine"), id: "some-id" }] }, payload: Buffer.alloc(0) });
    };
    const found: Finding[] = [];
    await doctor(machine, { admin, version: "1.2.3", checks: true, machine: true, published: () => Promise.reject(new Error("npm was asked")) }, (finding) => found.push(finding));
    expect(heads).toHaveLength(3);
    for (const head of heads) expect(head).toMatchObject({ op: "doctor", machine: true });
    expect(found.at(-1)?.id).toBe("some-id");
  });

  it("prints only the first cause on an empty machine, with the command that fixes it", async () => {
    machine = await FakeMachine.create();
    const { healthy, bad } = await examine();
    expect(healthy).toBe(false);
    expect(asked).toEqual([]);
    for (const finding of bad) expect(finding.fix).toMatch(/^sudo okala install/);
  });

  it.each([
    ["an open home", (at: (p: string) => string) => chmod(at("home/okala"), 0o755), "user okala"],
    ["no home", (at: (p: string) => string) => rm(at("home/okala"), { recursive: true }), "user okala"],
    ["a writable program", (at: (p: string) => string) => chmod(at("usr/local/lib/okala/bin/okala-job"), 0o777), "okala in /usr/local/lib/okala"],
    ["a writable dependency", (at: (p: string) => string) => chmod(at("usr/local/lib/okala/node_modules/a/package.json"), 0o666), "okala in /usr/local/lib/okala"],
    ["a missing program", (at: (p: string) => string) => rm(at("usr/local/lib/okala/bin/okala-job")), "okala in /usr/local/lib/okala"],
    ["no sudo rules", (at: (p: string) => string) => rm(at("etc/sudoers.d/okala")), "sudo rules"],
    ["changed sudo rules", async (at: (p: string) => string) => {
      await chmod(at("etc/sudoers.d/okala"), 0o600);
      await writeFile(at("etc/sudoers.d/okala"), "okala ALL=(ALL) NOPASSWD: ALL\n");
    }, "sudo rules"],
    ["a registry others can write", (at: (p: string) => string) => chmod(at("etc/okala/repos.json"), 0o666), "repositories"],
  ])("fails on %s", async (_name, damage, expected) => {
    await damage((path) => join(machine.root, path));
    const { healthy, bad } = await examine();
    expect(healthy).toBe(false);
    expect(bad.map((f) => f.name)).toEqual([expected]);
  });

  it("fails on an account that became an administrator, or sudo rules visudo rejects", async () => {
    machine.users.set("okala-agent", { uid: 1001, home: "/home/okala-agent", groups: "okala-agent sudo" });
    machine.answers.set("visudo", { code: 1 });
    expect((await examine()).bad.map((f) => f.name)).toEqual(["user okala-agent", "sudo rules"]);
  });

  it("fails on a passwordless rule that opens more than okala asks for", async () => {
    await writeFile(join(machine.root, "etc/sudoers.d/okala-passwordless"), "dev ALL=(okala-agent) NOPASSWD: ALL\n");
    expect((await examine()).bad.map((f) => f.name)).toEqual(["okala without password"]);
  });

  it("only warns about another version", async () => {
    const { healthy, bad } = await examine(undefined, "9.9.9");
    expect(healthy).toBe(true);
    expect(bad).toMatchObject([{ status: "warn", detail: "version 1.2.3, this command is 9.9.9" }]);
  });

  it("warns when the clone holds another build than the installed one", async () => {
    const source = await fakePackage();
    const build = (letter: string): Promise<void> => writeFile(join(source, "dist/build.json"), JSON.stringify({ commit: letter.repeat(40), date: "2026-12-27", dirty: false }));
    await build("a");
    await installOkala(machine, { source, nodeCandidates: ["/usr/bin/node"], out: () => undefined });
    const installed = "1.2.3 (aaaaaaa, 2026-12-27)";
    expect((await examine(undefined, installed)).bad).toEqual([]);
    await build("b");
    expect((await examine(undefined, installed)).bad).toMatchObject([{
      status: "warn", detail: `version ${installed}, but ${source} holds 1.2.3 (bbbbbbb, 2026-12-27)`, fix: `sudo node ${source}/dist/cli/index.js install`,
    }]);
    await rm(source, { recursive: true });
    expect((await examine(undefined, installed)).bad).toEqual([]);
  });

  describe("the releases", () => {
    const [mine, theirs] = ["a".repeat(40), "b".repeat(40)];
    const release = async (answer: object) => {
      machine.answers.set("/usr/bin/sudo", answer);
      const { healthy, found } = await examine();
      expect(healthy).toBe(true);
      return found.find((f) => f.name === "okala release");
    };

    it("warns about a newer one, without failing", async () => {
      expect(await release({ stdout: `${mine}\trefs/tags/v1.2.3\n${theirs}\trefs/tags/v1.3.0\n` })).toMatchObject({ status: "warn", detail: "1.3.0 is available, 1.2.3 is installed", fix: "okala upgrade" });
    });

    it("is green on the latest, on a newer build, or before the first", async () => {
      expect(await release({ stdout: `${mine}\trefs/tags/v1.2.3\n` })).toMatchObject({ status: "ok", detail: "1.2.3, the latest" });
      expect(await release({ stdout: `${mine}\trefs/tags/v1.2.2\n` })).toMatchObject({ status: "ok", detail: "newer than the latest, 1.2.2" });
      expect(await release({ stdout: "" })).toMatchObject({ status: "ok", detail: "none published yet" });
    });

    it("says that it could not check, and asks as the owner of the clone", async () => {
      expect(await release({ code: 128, stderr: "could not resolve host" })).toMatchObject({ status: "warn", detail: expect.stringContaining("not checked") as string });
      expect(machine.calls.find((call) => call.includes("ls-remote"))).toMatch(/^\/usr\/bin\/sudo -n -H -u #\d+ \/usr\/bin\/env GIT_TERMINAL_PROMPT=0 .* timeout 20 git -C /);
    });
  });

  describe("the releases, for an okala that came from npm", () => {
    const fromNpm = async (published: () => Promise<string>, manifest: object = { okala: { channel: "npm" } }) => {
      await installOkala(machine, { source: await fakePackage({ clone: false, manifest }), nodeCandidates: ["/usr/bin/node"], out: () => undefined });
      const { healthy, found } = await examine(undefined, undefined, published);
      expect(healthy).toBe(true);
      return found.find((f) => f.name === "okala release");
    };

    it("compares with npm", async () => {
      expect(await fromNpm(() => Promise.resolve("1.3.0"))).toMatchObject({ status: "warn", detail: "1.3.0 is available, 1.2.3 is installed", fix: "okala upgrade" });
      expect(await fromNpm(() => Promise.resolve("1.2.3"))).toMatchObject({ status: "ok", detail: "1.2.3, the latest" });
      expect(await fromNpm(() => Promise.resolve("1.0.0"))).toMatchObject({ status: "ok", detail: "newer than the latest, 1.0.0" });
    });

    it("says that it could not check", async () => {
      expect(await fromNpm(() => Promise.reject(new Error("no network")))).toMatchObject({ status: "warn", detail: "not checked: no network" });
      expect(await fromNpm(() => Promise.resolve("\u001b[31m"))).toMatchObject({ status: "warn", detail: expect.stringContaining("not checked") as string });
    });

    it("never asks npm about an okala that came from a file", async () => {
      expect(await fromNpm(() => Promise.reject(new Error("asked")), {})).toBeUndefined();
    });

    it("says nothing about releases for an okala that came with its image", async () => {
      expect(await fromNpm(() => Promise.reject(new Error("asked")), { okala: { channel: "docker" } })).toBeUndefined();
    });
  });

  it("fails when an account answers badly or not at all", async () => {
    expect((await examine(answering("nonsense"))).bad).toHaveLength(3);
    const silent = await examine(() => () => Promise.reject(new Error("did not answer")));
    expect(silent.healthy).toBe(false);
    expect(silent.bad[0]).toMatchObject({ name: "inside okala-checks", detail: "did not answer" });
  });
});

it("render puts the fix under the finding", () => {
  expect(render(warn("a", "b", "c"))).toBe("**a**: b\n    → c");
  expect(render(ok("a", "b"))).toBe("**a**: b");
});
