import { beforeEach, describe, expect, it } from "vitest";
import type { RegisteredRepo } from "../../src/io/installed.js";
import { CANCELLED, guide, type GuideHost } from "../../src/ops/guide.js";
import { fail, ok, warn, withId, type Finding } from "../../src/ops/report.js";
import { plainLine, type Kind } from "../../src/ops/terminal.js";

const NAME = "your-name/your-project";
const parse = (name: string): RegisteredRepo => {
  const [owner = "", repo = ""] = name.split("/");
  return { owner, repo, baseBranch: "main" };
};

/** A machine whose state changes as the commands succeed. */
class Machine implements GuideHost {
  repos: string[] = [];
  tokens = new Set<string>();
  claude: "missing" | "old" | "ready" = "missing";
  login = false;
  online = true;
  /** What the person types: names, then yes or no. */
  typed: (string | null)[] = [];
  yes = true;
  /** Exit codes that replace the effect of a command, by its words. */
  codes = new Map<string, number>();
  /** Commands that say they worked, and did nothing. */
  hollow = new Set<string>();
  ran: string[] = [];
  asked: string[] = [];
  text = "";

  private words(file: string, args: readonly string[]): string {
    const line = [file, ...args].join(" ");
    const okala = "sudo /usr/bin/node /usr/local/lib/okala/dist/cli/index.js ";
    if (line.startsWith(okala)) return line.slice(okala.length);
    const agent = /^sudo -H -u okala-agent \/bin\/bash -c .*(install\.sh|claude update|claude setup-token)/s.exec(line)?.[1];
    return agent ?? line;
  }
  private findings(): Finding[] {
    const found = this.repos.map((name) =>
      !this.online ? withId(`github-unavailable:${name}`, fail("GitHub token", "offline", "again"))
      : withId(`github-token:${name}`, this.tokens.has(name) ? ok("GitHub token", "bot") : fail("GitHub token", "none", "auth")));
    if (this.claude === "missing") return [...found, withId("claude-missing", fail("Claude Code", "none", "install"))];
    return [
      ...found,
      withId("claude-code", this.claude === "ready" ? ok("Claude Code", "9") : fail("Claude Code", "1", "update")),
      withId("claude-login", this.login ? ok("Claude login", "set") : warn("Claude login", "interactive", "auth")),
    ];
  }
  install = (repo: string | undefined): Promise<number> => {
    this.ran.push(`install ${repo ?? "-"}`);
    const code = this.codes.get("install") ?? 0;
    if (code === 0 && repo !== undefined && !this.repos.some((name) => name.toLowerCase() === repo.toLowerCase())) this.repos.push(repo);
    return Promise.resolve(code);
  };
  registered = (): Promise<RegisteredRepo[]> => Promise.resolve(this.repos.map(parse));
  run(file: string, args: readonly string[]) {
    const words = this.words(file, args);
    if (words !== "doctor --machine --json") throw new Error(`run: ${words}`);
    const code = this.codes.get(words);
    if (code !== undefined) return Promise.resolve({ code, stdout: "", stderr: "sudo: no" });
    const findings = this.findings();
    return Promise.resolve({ code: findings.some((f) => f.status === "fail") ? 1 : 0, stdout: `${JSON.stringify({ findings })}\n`, stderr: "" });
  }
  show(file: string, args: readonly string[], cwd: string): Promise<number> {
    const words = this.words(file, args);
    expect(cwd).toBe("/");
    this.ran.push(words);
    const code = this.codes.get(words) ?? 0;
    if (code !== 0) return Promise.resolve(code);
    if (this.hollow.has(words)) return Promise.resolve(0);
    if (words.startsWith("auth github --repo ")) this.tokens.add(words.slice("auth github --repo ".length));
    if (words === "install.sh" || words === "claude update") this.claude = "ready";
    if (words === "auth claude") this.login = true;
    if (words === "doctor --machine") return Promise.resolve(this.findings().some((f) => f.status === "fail") ? 1 : 0);
    return Promise.resolve(0);
  }
  ask(question: string): Promise<string | null> {
    this.asked.push(question);
    return Promise.resolve(this.typed.shift() ?? null);
  }
  confirm(question: string): Promise<boolean> {
    this.asked.push(question);
    return Promise.resolve(this.yes);
  }
  out(line: string, kind?: Kind): void {
    this.text += `${plainLine(line, kind)}\n`;
  }
}

const RESUME = "run okala install again to go on from here";
let machine: Machine;
const start = (repo?: string): Promise<boolean> => guide(machine, { node: "/usr/bin/node", registered: machine.registered, install: machine.install, ...(repo === undefined ? {} : { repo }) });
const ready = (...repos: string[]): void => {
  machine.repos = repos;
  machine.tokens = new Set(repos);
  machine.claude = "ready";
  machine.login = true;
};

beforeEach(() => {
  machine = new Machine();
});

describe("the guided installation", () => {
  it("prepares an empty machine", async () => {
    machine.typed = [NAME];
    expect(await start()).toBe(true);
    expect(machine.ran).toEqual([`install ${NAME}`, `auth github --repo ${NAME}`, `labels --repo ${NAME}`, "install.sh", "claude setup-token", "auth claude", "doctor --machine"]);
    for (const text of ["1/5", "2/5", "3/5", "4/5", "5/5", "personal-access-tokens/new", "Only select repositories", "Commit statuses", "The machine is ready", "okala init", "sudo okala doctor"]) expect(machine.text).toContain(text);
  });

  it("skips what is already in place, and asks nothing", async () => {
    ready(NAME);
    expect(await start()).toBe(true);
    expect(machine.ran).toEqual(["install -", `labels --repo ${NAME}`, "doctor --machine"]);
    expect(machine.asked).toEqual([]);
  });

  it("asks again for a name that is not a repository, and stops without one", async () => {
    ready();
    machine.typed = ["not a repo", ` ${NAME} `];
    await start();
    expect(machine.asked).toHaveLength(2);
    expect(machine.ran[0]).toBe(`install ${NAME}`);
    machine = new Machine();
    machine.typed = [null];
    expect(await start()).toBe(false);
    expect(machine.ran).toEqual([]);
  });

  it("looks after every registered repository, or the one named", async () => {
    ready("a/b", "c/d");
    machine.tokens = new Set(["a/b"]);
    expect(await start()).toBe(true);
    expect(machine.ran).toEqual(["install -", "labels --repo a/b", "auth github --repo c/d", "labels --repo c/d", "doctor --machine"]);
    machine.ran = [];
    expect(await start("C/D")).toBe(true);
    expect(machine.ran.slice(1)).toEqual(["labels --repo c/d", "doctor --machine"]);
  });

  it("lets the installation repair a registry it cannot read", async () => {
    ready(NAME);
    let broken = true;
    const registered = (): Promise<RegisteredRepo[]> => (broken ? Promise.reject(new Error("others can write it")) : machine.registered());
    const install = (repo: string | undefined): Promise<number> => {
      broken = false;
      return machine.install(repo);
    };
    expect(await guide(machine, { node: "/usr/bin/node", registered, install })).toBe(true);
    expect(machine.asked).toEqual([]);
  });

  it("stops when the installation fails", async () => {
    machine.codes.set("install", 2);
    expect(await start(NAME)).toBe(false);
    expect(machine.ran).toEqual([`install ${NAME}`]);
  });

  it("stops when the state cannot be read", async () => {
    machine.codes.set("doctor --machine --json", 1);
    expect(await start(NAME)).toBe(false);
    expect(machine.ran).toEqual([`install ${NAME}`]);
    expect(machine.text).toContain("sudo: no");
    expect(machine.text).toContain(RESUME);
  });

  it("asks for a refused GitHub token three times at most", async () => {
    machine.codes.set(`auth github --repo ${NAME}`, 2);
    expect(await start(NAME)).toBe(false);
    expect(machine.ran.slice(1)).toEqual(Array(3).fill(`auth github --repo ${NAME}`));
    expect(machine.text).toContain("--base-branch");
    expect(machine.text).toContain(RESUME);
  });

  it("stops at once on Ctrl-C at a token", async () => {
    machine.codes.set(`auth github --repo ${NAME}`, CANCELLED);
    expect(await start(NAME)).toBe(false);
    expect(machine.ran.slice(1)).toEqual([`auth github --repo ${NAME}`]);
    expect(machine.text).toContain(RESUME);
  });

  it("does not ask for a new token when GitHub does not answer", async () => {
    ready(NAME);
    machine.online = false;
    expect(await start()).toBe(false);
    expect(machine.ran).toEqual(["install -"]);
    expect(machine.text).toContain("once GitHub answers");
    expect(machine.text).toContain(RESUME);
  });

  it("says what to look at when the labels cannot be created", async () => {
    machine.codes.set(`labels --repo ${NAME}`, 2);
    expect(await start(NAME)).toBe(false);
    expect(machine.ran.at(-1)).toBe(`labels --repo ${NAME}`);
    for (const text of ["Issues: Read and write", "--base-branch", RESUME]) expect(machine.text).toContain(text);
  });

  it("does not install Claude Code without a yes", async () => {
    machine.yes = false;
    expect(await start(NAME)).toBe(false);
    expect(machine.ran.at(-1)).toBe(`labels --repo ${NAME}`);
    expect(machine.text).toContain("sudo -iu okala-agent bash -c 'curl -fsSL https://claude.ai/install.sh | bash'");
    expect(machine.text).toContain(RESUME);
  });

  it("does not believe an installer that installed nothing", async () => {
    machine.hollow.add("install.sh");
    expect(await start(NAME)).toBe(false);
    expect(machine.ran.at(-1)).toBe("install.sh");
    expect(machine.text).toContain(RESUME);
  });

  it("updates an old Claude Code", async () => {
    ready(NAME);
    machine.claude = "old";
    expect(await start()).toBe(true);
    expect(machine.ran).toEqual(["install -", `labels --repo ${NAME}`, "claude update", "doctor --machine"]);
  });

  it.each(["claude setup-token", "auth claude", "doctor --machine"])("stops when %s fails", async (words) => {
    machine.codes.set(words, 1);
    expect(await start(NAME)).toBe(false);
    expect(machine.ran.at(-1)).toBe(words);
    expect(machine.text).not.toContain("The machine is ready");
    if (words === "auth claude") expect(machine.text).toContain("sudo okala auth claude");
    expect(machine.text).toContain(RESUME);
  });
});
