/** A machine in a temporary folder: accounts and commands are answered in memory. */
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunResult, System } from "../../src/ops/system.js";

export class FakeMachine implements System {
  readonly trustedUid = process.getuid?.() ?? 0;
  readonly users = new Map<string, { uid: number; home: string; groups: string }>();
  readonly calls: string[] = [];
  /** Answers that win over the defaults, by the start of the command line. */
  readonly answers = new Map<string, Partial<RunResult>>();

  private constructor(readonly root: string) {}

  static async create(): Promise<FakeMachine> {
    const machine = new FakeMachine(await mkdtemp(join(tmpdir(), "okala-machine-")));
    for (const dir of ["usr/bin", "usr/local/lib", "usr/local/bin", "etc/sudoers.d", "home"]) await mkdir(join(machine.root, dir), { recursive: true, mode: 0o755 });
    await writeFile(join(machine.root, "usr/bin/node"), "", { mode: 0o755 });
    machine.answers.set("/usr/bin/node --version", { stdout: "v22.12.0\n" });
    return machine;
  }

  async run(file: string, args: readonly string[]): Promise<RunResult> {
    const line = [file, ...args].join(" ");
    this.calls.push(line);
    for (const [start, answer] of this.answers) if (line.startsWith(start)) return { code: 0, stdout: "", stderr: "", ...answer };
    const name = args.at(-1) ?? "";
    const user = this.users.get(name);
    if (file === "getent") return user === undefined ? { code: 2, stdout: "", stderr: "" } : { code: 0, stdout: `${name}:x:${String(user.uid)}:${String(user.uid)}::${user.home}:/bin/bash\n`, stderr: "" };
    if (file === "id") return { code: 0, stdout: `${user?.groups ?? ""}\n`, stderr: "" };
    if (file === "useradd") {
      this.users.set(name, { uid: 1000 + this.users.size, home: `/home/${name}`, groups: name });
      await mkdir(join(this.root, "home", name), { mode: 0o755 });
    }
    if (file === "install") await mkdir(name, { mode: 0o700 });
    return { code: 0, stdout: "", stderr: "" };
  }
}

/** A built okala laid out as pnpm does: symlinks into a virtual store. It is a git clone, unless `clone` says otherwise. */
export async function fakePackage({ clone = true, manifest = {} }: { readonly clone?: boolean; readonly manifest?: object } = {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "okala-package-"));
  const { symlink } = await import("node:fs/promises");
  const pkg = async (path: string, manifest: object): Promise<void> => {
    await mkdir(join(dir, path), { recursive: true });
    await writeFile(join(dir, path, "package.json"), JSON.stringify(manifest));
  };
  await pkg(".", { name: "okala", version: "1.2.3", dependencies: { b: "1", a: "1" }, devDependencies: { dev: "1" }, ...manifest });
  if (clone) await mkdir(join(dir, ".git"));
  await mkdir(join(dir, "dist/cli"), { recursive: true });
  for (const name of ["index", "installed-job", "exchange", "checks", "admin", "session"]) await writeFile(join(dir, `dist/cli/${name}.js`), name, { mode: 0o666 });
  await mkdir(join(dir, "agents"));
  await writeFile(join(dir, "agents/intake.md"), "intake");
  await mkdir(join(dir, "web"));
  await writeFile(join(dir, "web/index.html"), "page");
  const store = "node_modules/.pnpm";
  await pkg(`${store}/a@1/node_modules/a`, { name: "a", dependencies: { b: "2" }, optionalDependencies: { absent: "1" } });
  await pkg(`${store}/b@2/node_modules/b`, { name: "b", version: "2.0.0", dependencies: { a: "1" } });
  await pkg("node_modules/b", { name: "b", version: "1.0.0" });
  await pkg("node_modules/dev", { name: "dev" });
  await symlink(".pnpm/a@1/node_modules/a", join(dir, "node_modules/a"));
  await symlink("../../b@2/node_modules/b", join(dir, `${store}/a@1/node_modules/b`));
  await symlink("../../a@1/node_modules/a", join(dir, `${store}/b@2/node_modules/a`));
  return dir;
}
