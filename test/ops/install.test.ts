import { chmod, chown, lstat, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { Call } from "../../src/io/frame.js";
import { sudoRules } from "../../src/io/layout.js";
import { schedule } from "../../src/ops/schedule.js";
import { installAsPerson, installOkala, trustedNode, type InstallOptions } from "../../src/ops/install.js";
import { FakeMachine, fakePackage } from "./fake-system.js";
import { plainLine } from "../../src/ops/terminal.js";

let machine: FakeMachine;
let source: string;
let lines: string[];
const at = (path: string): string => join(machine.root, path);
const missing = (path: string): Promise<boolean> => lstat(at(path)).then(() => false, () => true);
const setup = (options: Partial<InstallOptions> = {}): Promise<void> => {
  lines = [];
  return installOkala(machine, { source, nodeCandidates: ["/usr/bin/node"], out: (line, kind) => lines.push(plainLine(line, kind)), ...options });
};
/** Every file with its mode and content. */
async function snapshot(dir: string): Promise<string[]> {
  const names = (await readdir(dir, { recursive: true })).sort();
  return Promise.all(names.map(async (name) => {
    const info = await stat(join(dir, name));
    return `${name} ${info.mode.toString(8)} ${info.isFile() ? await readFile(join(dir, name), "utf8") : ""}`;
  }));
}

beforeEach(async () => {
  machine = await FakeMachine.create();
  source = await fakePackage();
});

describe("installOkala", () => {
  it("leaves the next step to the guide when there is one", async () => {
    await setup({ repo: "o/r" });
    expect(lines.slice(-4)).toEqual(["\nokala is installed. Next:", "  sudo okala auth github", "  sudo okala auth claude", "  sudo okala doctor"]);
    const before = lines.length;
    await setup({ repo: "o/r", guided: true });
    expect(lines.slice(before).join("\n")).not.toContain("Next:");
  });

  it("creates the accounts, the installation, the registry and the sudo rules", async () => {
    await setup({ repo: "o/r" });
    expect([...machine.users.keys()]).toEqual(["okala", "okala-agent", "okala-checks"]);
    for (const user of machine.users.keys()) expect((await stat(at(`home/${user}`))).mode & 0o7777).toBe(0o700);
    expect(JSON.parse(await readFile(at("etc/okala/repos.json"), "utf8"))).toEqual({ repos: [{ owner: "o", repo: "r", base_branch: "main" }] });
    expect(await readFile(at("etc/sudoers.d/okala"), "utf8")).toBe(sudoRules);
    expect((await stat(at("etc/sudoers.d/okala"))).mode & 0o7777).toBe(0o440);
    expect(await readFile(at("usr/local/lib/okala/bin/okala-job"), "utf8")).toBe('#!/bin/sh\nexec /usr/bin/node /usr/local/lib/okala/dist/cli/installed-job.js "$@"\n');
    expect(await readFile(at("usr/local/bin/okala"), "utf8")).toContain("dist/cli/index.js");
  });

  it("installs production dependencies only, as real files nobody else can write", async () => {
    await setup({ repo: "o/r" });
    const lib = at("usr/local/lib/okala");
    expect(JSON.parse(await readFile(join(lib, "node_modules/a/node_modules/b/package.json"), "utf8"))).toMatchObject({ version: "2.0.0" });
    expect(JSON.parse(await readFile(join(lib, "node_modules/b/package.json"), "utf8"))).toMatchObject({ version: "1.0.0" });
    expect(await missing("usr/local/lib/okala/node_modules/dev")).toBe(true);
    for (const name of await readdir(lib, { recursive: true })) {
      const info = await lstat(join(lib, name));
      expect(info.isSymbolicLink(), name).toBe(false);
      expect(info.mode & 0o022, name).toBe(0);
    }
  });

  // Only root can give files away; test/isolation/run.sh covers this in CI.
  it.runIf(process.getuid?.() === 0)("takes the files over from the user who built okala", async () => {
    for (const name of await readdir(source, { recursive: true })) if (!(await lstat(join(source, name))).isSymbolicLink()) await chown(join(source, name), 1234, 1234);
    await setup({ repo: "o/r" });
    await chown(at("etc/okala/repos.json"), 1234, 1234);
    await setup();
    for (const name of await readdir(machine.root, { recursive: true })) {
      const { uid, gid } = await lstat(at(name));
      expect({ name, uid, gid }).toEqual({ name, uid: 0, gid: 0 });
    }
  });

  it("changes nothing the second time, even when run from the installed copy", async () => {
    await setup({ repo: "o/r" });
    const first = await snapshot(machine.root);
    await setup({ source: at("usr/local/lib/okala") });
    expect(await snapshot(machine.root)).toEqual(first);
    expect(lines.filter((line) => /created|updated/.test(line))).toEqual([]);
    expect(machine.calls.filter((call) => call.startsWith("useradd"))).toHaveLength(3);
  });

  it("adds repositories, and keeps a base branch until it is changed", async () => {
    await setup({ repo: "o/r", baseBranch: "develop" });
    await setup({ repo: "o/a" });
    await setup({ repo: "O/R" });
    expect(JSON.parse(await readFile(at("etc/okala/repos.json"), "utf8"))).toEqual({
      repos: [{ owner: "O", repo: "R", base_branch: "develop" }, { owner: "o", repo: "a", base_branch: "main" }],
    });
  });

  it("refuses a missing or malformed repository before creating anyone", async () => {
    await expect(setup()).rejects.toThrow(/--repo owner\/repo/);
    await expect(setup({ repo: "../x" })).rejects.toThrow(/not a repository name/);
    await expect(setup({ baseBranch: "main" })).rejects.toThrow(/needs --repo/);
    expect(machine.users.size).toBe(0);
  });

  it("names OKALA_REPO when okala came with its Docker image, where --repo is not typed", async () => {
    const manifest = JSON.parse(await readFile(join(source, "package.json"), "utf8")) as object;
    await writeFile(join(source, "package.json"), JSON.stringify({ ...manifest, okala: { channel: "docker" } }));
    await expect(setup()).rejects.toThrow(/OKALA_REPO=owner\/repo/);
    expect(machine.users.size).toBe(0);
  });

  it("repairs a home that is open or gone", async () => {
    await setup({ repo: "o/r" });
    await chmod(at("home/okala"), 0o755);
    await rm(at("home/okala-agent"), { recursive: true });
    await setup();
    for (const user of ["okala", "okala-agent"]) expect((await stat(at(`home/${user}`))).mode & 0o777).toBe(0o700);
  });

  it.each([
    [{ uid: 0, home: "/home/okala", groups: "okala" }, /is root/],
    [{ uid: 1000, home: "/home/okala", groups: "okala sudo" }, /administrator rights \(sudo\)/],
    [{ uid: 1000, home: "/home/okala", groups: "okala docker" }, /administrator rights \(docker\)/],
    [{ uid: 1000, home: "/srv/okala", groups: "okala" }, /home of okala is \/srv\/okala/],
  ])("refuses an existing account that is not a dedicated one: %o", async (user, message) => {
    machine.users.set("okala", user);
    await expect(setup({ repo: "o/r" })).rejects.toThrow(message);
    expect(await missing("etc/sudoers.d/okala")).toBe(true);
  });

  it("explains a failing useradd", async () => {
    machine.answers.set("useradd", { code: 1, stderr: "useradd: no space left\n" });
    await expect(setup({ repo: "o/r" })).rejects.toThrow(/cannot create the user okala: useradd: no space left/);
  });

  it("installs no sudo rule that visudo rejects", async () => {
    machine.answers.set("visudo", { code: 1, stderr: "syntax error" });
    await expect(setup({ repo: "o/r" })).rejects.toThrow(/visudo rejects.*syntax error/);
    expect(await readdir(at("etc/sudoers.d"))).toEqual([]);
    expect(await missing("etc/okala/sudoers.draft")).toBe(true);
  });

  it("keeps an okala command that is not ours", async () => {
    await writeFile(at("usr/local/bin/okala"), "something else");
    await setup({ repo: "o/r" });
    expect(await readFile(at("usr/local/bin/okala"), "utf8")).toBe("something else");
    expect(lines.join("\n")).toMatch(/kept/);
  });

  it("refuses to install where others can write, or from an unbuilt package", async () => {
    for (const folder of ["usr/local/lib", "usr/local/bin", "etc/sudoers.d"]) {
      await chmod(at(folder), 0o777);
      await expect(setup({ repo: "o/r" })).rejects.toThrow(`${folder} is writable by other users`);
      await chmod(at(folder), 0o755);
    }
    expect(machine.users.size).toBe(0);
    await rm(join(source, "dist"), { recursive: true });
    await expect(setup({ repo: "o/r" })).rejects.toThrow(/pnpm build/);
  });

  it("names a dependency that is not installed", async () => {
    await rm(join(source, "node_modules/a"));
    await expect(setup({ repo: "o/r" })).rejects.toThrow(/a, needed by .*pnpm install/);
  });
});

describe("upgrading", () => {
  const COMMITS = { old: "a".repeat(40), new: "b".repeat(40) };
  const build = (dir: string, commit: string): Promise<void> => writeFile(join(dir, "dist/build.json"), JSON.stringify({ commit, date: "2026-12-27", dirty: false }));
  const installedCopy = (): string => at("usr/local/lib/okala");
  /** A process of the installed okala, as Linux shows it. */
  const running = async (pid: string, script: string, ...args: string[]): Promise<void> => {
    await mkdir(at(`proc/${pid}`), { recursive: true });
    await writeFile(at(`proc/${pid}/cmdline`), ["/usr/bin/node", `/usr/local/lib/okala/dist/cli/${script}.js`, ...args, ""].join("\0"));
  };
  const timer = async (): Promise<void> => {
    await mkdir(at("run/systemd/system"), { recursive: true });
    await mkdir(at("etc/systemd/system"), { recursive: true });
    await schedule(machine, { owner: "o", repo: "r", baseBranch: "main" }, "30m");
    machine.calls.length = 0;
  };
  const systemctl = (): string[] => machine.calls.filter((call) => call.startsWith("systemctl"));

  beforeEach(async () => {
    await build(source, COMMITS.old);
    await setup({ repo: "o/r" });
    await build(source, COMMITS.new);
    machine.calls.length = 0;
  });

  it("says which version it replaces, and by which", async () => {
    await setup();
    expect(lines.join("\n")).toContain("1.2.3 (aaaaaaa, 2026-12-27) replaced by 1.2.3 (bbbbbbb, 2026-12-27)");
  });

  it("says that the installed copy cannot upgrade itself, and what does", async () => {
    await setup({ source: installedCopy() });
    expect(lines.join("\n")).toContain("repaired, still 1.2.3 (aaaaaaa, 2026-12-27)");
    expect(lines.join("\n")).toContain("okala upgrade, without sudo");
  });

  it("refuses a clone that was pulled but not built, and changes nothing", async () => {
    const before = await snapshot(machine.root);
    machine.answers.set(`git -C ${source} rev-parse HEAD`, { stdout: `${"c".repeat(40)}\n` });
    await expect(setup()).rejects.toThrow(/built from bbbbbbb.*now at ccccccc.*pnpm build/s);
    expect(await snapshot(machine.root)).toEqual(before);
  });

  it("refuses while okala works, and changes nothing", async () => {
    const before = await snapshot(installedCopy());
    await running("41", "session", "run", "--repo", "o/r");
    await running("42", "installed-job", "--repo", "o/r", "work");
    await expect(setup()).rejects.toThrow(/okala run for o\/r/);
    expect(await snapshot(installedCopy())).toEqual(before);
  });

  it("does not take itself, or another program, for a run", async () => {
    await running("43", "index", "install");
    await mkdir(at("proc/44"), { recursive: true });
    await writeFile(at("proc/44/cmdline"), "vim\0/usr/local/lib/okala/package.json\0");
    await setup();
    expect(lines.join("\n")).toContain("replaced by");
  });

  it("stops the timers meanwhile, and starts them again at their interval", async () => {
    await timer();
    await setup();
    expect(systemctl()[0]).toBe("systemctl is-active --quiet okala-o__r.timer");
    expect(systemctl()[1]).toBe("systemctl stop okala-o__r.timer");
    expect(systemctl().at(-1)).toBe("systemctl restart okala-o__r.timer");
    expect(await readFile(at("etc/systemd/system/okala-o__r.timer"), "utf8")).toContain("OnUnitInactiveSec=30m");
  });

  it("starts the timers again when it refuses", async () => {
    await timer();
    await running("41", "session", "run", "--repo", "o/r");
    await expect(setup()).rejects.toThrow(/okala run/);
    expect(systemctl().at(-1)).toBe("systemctl restart okala-o__r.timer");
  });

  it("still tells why it refused, or that the version is in, when a timer does not start again", async () => {
    await timer();
    machine.answers.set("systemctl restart", { code: 1, stderr: "Access denied" });
    await expect(setup()).rejects.toThrow(/new version is installed, but its timer did not start.*Access denied/);
    await running("41", "session", "run", "--repo", "o/r");
    await expect(setup()).rejects.toThrow(/okala is working/);
    expect(lines.join("\n")).toMatch(/timers are stopped.*Access denied/);
  });

  it("leaves a timer alone that someone stopped", async () => {
    await timer();
    machine.answers.set("systemctl is-active", { code: 3 });
    await setup();
    expect(systemctl()).toEqual(["systemctl is-active --quiet okala-o__r.timer"]);
  });

  it("keeps the installed version when the new one does not start", async () => {
    const before = await snapshot(installedCopy());
    machine.answers.set(`/usr/bin/node ${installedCopy()}.new/dist/cli/index.js --version`, { code: 1, stderr: "SyntaxError: boom\n" });
    await expect(setup()).rejects.toThrow(/does not start.*SyntaxError: boom/s);
    expect(await snapshot(installedCopy())).toEqual(before);
    expect(await missing("usr/local/lib/okala.new")).toBe(true);
  });

  describe("the projects' configs", () => {
    const asked: string[] = [];
    const answering = (state: string, detail = "") => (node: string, dir: string): Call => (head) => {
      asked.push(`${node} ${dir} ${JSON.stringify(head)}`);
      return Promise.resolve({ head: { configs: [{ repo: "o/r", state, detail }] }, payload: Buffer.alloc(0) });
    };
    beforeEach(() => { asked.length = 0; });

    it("are read by the new version, before it replaces the old one", async () => {
      await setup({ newAdmin: answering("valid") });
      expect(asked).toEqual([`/usr/bin/node ${installedCopy()}.new {"op":"configs","repos":[{"owner":"o","repo":"r","baseBranch":"main"}]}`]);
      expect(lines.join("\n")).toContain("config of o/r: valid for the new version");
    });

    it("keep the installed version when the new one refuses one", async () => {
      const before = await snapshot(installedCopy());
      await expect(setup({ newAdmin: answering("invalid", "unknown key old_key") })).rejects.toThrow(/nothing was replaced.*o\/r: unknown key old_key/s);
      expect(await snapshot(installedCopy())).toEqual(before);
      expect(await missing("usr/local/lib/okala.new")).toBe(true);
    });

    it("do not stop an upgrade when nobody can read them", async () => {
      await setup({ newAdmin: answering("unknown", "GitHub is down") });
      expect(lines.join("\n")).toContain("config of o/r: not checked (GitHub is down)");
      await setup({ newAdmin: () => () => Promise.reject(new Error("did not answer")) });
      expect(lines.join("\n")).toContain("config of o/r: not checked (did not answer)");
    });

    it("are not read for a repair", async () => {
      await setup({ source: installedCopy(), newAdmin: answering("invalid") });
      expect(asked).toEqual([]);
    });
  });

  it("asks for credentials only when some are missing", async () => {
    await setup();
    expect(lines.slice(-2)).toEqual(["\nokala is installed. Next:", "  sudo okala doctor"]);
    await setup({ repo: "o/other" });
    expect(lines.slice(-2)).toEqual(["  sudo okala auth github --repo o/other", "  sudo okala doctor"]);
  });
});

describe("trustedNode", () => {
  it("refuses a Node.js under a user's home, an old one or a link to one", async () => {
    await mkdir(at("home/me"));
    await chmod(at("home/me"), 0o775);
    await writeFile(at("home/me/node"), "");
    await symlink(at("home/me/node"), at("usr/local/bin/node"));
    machine.answers.set("/usr/bin/node --version", { stdout: "v20.19.0\n" });
    await expect(trustedNode(machine, ["/usr/local/bin/node", "/usr/bin/node", "/opt/node"])).rejects.toThrow(
      /nvm.*home\/me is writable by other users.*v20\.19\.0, okala needs 22\.12.*\/opt\/node does not exist/,
    );
  });
});

describe("from a package, without a clone", () => {
  it("records no clone to build the next version in, and forgets an earlier one", async () => {
    await setup({ repo: "o/r" });
    expect(await readFile(at("etc/okala/source"), "utf8")).toBe(`${source}\n`);
    await setup({ source: await fakePackage({ clone: false }) });
    expect(await missing("etc/okala/source")).toBe(true);
    expect(lines.join("\n")).toContain("installed again, 1.2.3");
  });

  it("does not take the git repository around it, such as a home folder, for its clone", async () => {
    source = await fakePackage({ clone: false });
    await writeFile(join(source, "dist/build.json"), JSON.stringify({ commit: "a".repeat(40), date: "2026-12-28", dirty: false }));
    machine.answers.set("git", { stdout: `${"b".repeat(40)}\n` });
    await setup({ repo: "o/r" });
    expect(await missing("usr/local/lib/okala/package.json")).toBe(false);
  });

  it("asks for sudo itself, with a Node.js only root can replace", async () => {
    const shown: string[] = [];
    const show = (file: string, args: readonly string[]): Promise<number> => (shown.push([file, ...args].join(" ")), Promise.resolve(3));
    const options = { source: "/pkg", args: ["--repo", "o/r"], nodeCandidates: ["/usr/bin/node"], out: () => undefined };
    expect(await installAsPerson(machine, show, options)).toBe(3);
    expect(shown).toEqual(["sudo /usr/bin/node /pkg/dist/cli/index.js install --repo o/r"]);
    machine.answers.set("/usr/bin/node --version", { stdout: "v18.0.0\n" });
    await expect(installAsPerson(machine, show, options)).rejects.toThrow(/no system-wide Node\.js.*v18/);
    expect(shown).toHaveLength(1);
  });
});
