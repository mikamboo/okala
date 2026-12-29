/** Builds throwaway git repositories for the I/O tests. */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export interface FixtureRepo {
  readonly dir: string;
  /** Adds a bare `origin` and pushes `main` to it; returns the bare repo path. */
  withRemote(): Promise<string>;
  git(...args: string[]): Promise<string>;
  write(files: Record<string, string>): Promise<void>;
  commit(message: string, files: Record<string, string>): Promise<void>;
}

export async function fixtureRepo(): Promise<FixtureRepo> {
  const dir = await mkdtemp(join(tmpdir(), "okala-repo-"));
  const git = async (...args: string[]): Promise<string> => {
    const { stdout } = await exec("git", args, { cwd: dir });
    return stdout;
  };
  const write = async (files: Record<string, string>): Promise<void> => {
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), content);
    }
  };
  await git("init", "-q", "-b", "main");
  await git("config", "user.email", "test@example.invalid");
  await git("config", "user.name", "okala test");
  await git("config", "commit.gpgsign", "false");
  return {
    dir,
    git,
    write,
    async withRemote() {
      const bare = await mkdtemp(join(tmpdir(), "okala-remote-"));
      await exec("git", ["init", "-q", "--bare", "-b", "main", bare]);
      await git("remote", "add", "origin", bare);
      await git("push", "-q", "origin", "main");
      await git("fetch", "-q", "origin");
      return bare;
    },
    async commit(message, files) {
      await write(files);
      await git("add", "-A");
      await git("commit", "-q", "-m", message);
    },
  };
}
