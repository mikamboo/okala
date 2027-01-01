import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  readonly id?: string;
  readonly if?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly with?: Record<string, unknown>;
  readonly env?: Record<string, string>;
}
interface Job {
  readonly needs?: string | string[];
  readonly if?: string;
  readonly permissions?: Record<string, string>;
  readonly env?: Record<string, string>;
  readonly strategy?: { readonly matrix?: Record<string, unknown> };
  readonly "runs-on"?: string;
  readonly steps: readonly Step[];
}
interface Workflow {
  readonly on: { readonly pull_request?: { readonly types?: string[] } | null };
  readonly permissions: Record<string, string>;
  readonly jobs: Record<string, Job & { readonly name?: string }>;
}
const load = (file: string): Workflow => parse(readFileSync(fileURLToPath(new URL(`../../.github/workflows/${file}`, import.meta.url)), "utf8")) as Workflow;
const workflow = load("ci.yml");

describe("the npm job of ci.yml", () => {
  const { npm, ...others } = workflow.jobs;

  it("alone can identify itself to npm, and can do nothing else", () => {
    expect(npm?.permissions).toEqual({ "id-token": "write" });
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const [name, job] of Object.entries(others)) expect(job.permissions ?? {}, name).not.toHaveProperty("id-token");
  });

  it("runs no code of the repository: it takes the package the release job made", () => {
    expect(npm?.needs).toBe("release");
    expect(npm?.if).toBe("needs.release.outputs.version != ''");
    const steps = npm?.steps ?? [];
    expect(steps.flatMap(({ uses }) => uses?.split("@")[0] ?? [])).toEqual(["actions/setup-node", "actions/download-artifact"]);
    expect(steps.map(({ run }) => run ?? "").join("\n")).not.toMatch(/pnpm|node scripts/);
  });

  it("stages the version for a person to approve, with a pinned npm that can", () => {
    const run = (npm?.steps ?? []).map((step) => step.run ?? "").join("\n");
    expect(run).toContain('npm stage publish "./okala-$VERSION.tgz"');
    expect(run).not.toMatch(/npm publish/);
    const [, minor] = /npm@11\.(\d+)\.\d+\b/.exec(run) ?? [];
    expect(Number(minor)).toBeGreaterThanOrEqual(15);
  });
});

describe("the container job of ci.yml", () => {
  const { container, release } = workflow.jobs as Record<string, Job & { readonly "runs-on"?: string; readonly "timeout-minutes"?: number; readonly strategy?: { readonly matrix?: Record<string, string[]> } }>;

  it("tests the image on both architectures, without emulation", () => {
    expect(container?.strategy?.matrix).toEqual({ runner: ["ubuntu-latest", "ubuntu-24.04-arm"] });
    expect(container?.["runs-on"]).toBe("${{ matrix.runner }}");
    expect(container?.["timeout-minutes"]).toBeLessThanOrEqual(15);
    expect(container?.steps.map(({ uses, run }) => uses ?? run)).toEqual(["actions/checkout@v4", "bash test/container/run.sh"]);
  });

  it("must pass before a release", () => {
    expect(release?.needs).toEqual(["verify", "isolation", "container"]);
  });
});

/**
 * Runs the scripts of steps as the runner would, with the variables each step
 * declares and a `docker` that only records its calls.
 */
function dockerCalls(steps: readonly Step[], { published = false } = {}): string[] {
  const dir = mkdtempSync(join(tmpdir(), "okala-ci-"));
  try {
    const log = join(dir, "calls");
    writeFileSync(log, "");
    writeFileSync(join(dir, "docker"), `#!/usr/bin/env bash
echo "$*" >> "${log}"
if [[ $1 == login ]]; then echo "stdin: $(cat)" >> "${log}"; fi
if [[ "$1 $2 $3" == "buildx imagetools inspect" ]]; then exit ${published ? 0 : 1}; fi
`);
    chmodSync(join(dir, "docker"), 0o755);
    const values: Record<string, string> = { "needs.release.outputs.version": "0.4.0", "matrix.arch": "arm64", "github.token": "the-token" };
    for (const step of steps) {
      const env = Object.entries(step.env ?? {}).map(([name, value]) => [name, value.replace(/\$\{\{ *(\S+) *\}\}/g, (_, key: string) => values[key] ?? "")]);
      execFileSync("bash", ["-eu", "-c", step.run ?? ""], {
        env: { PATH: `${dir}:${process.env.PATH ?? ""}`, GITHUB_ACTOR: "someone", ...(Object.fromEntries(env) as Record<string, string>) },
        stdio: "pipe",
      });
    }
    return readFileSync(log, "utf8").trim().split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the jobs that publish the image", () => {
  const { image, "image-tags": tags } = workflow.jobs;
  const publishing = { image, "image-tags": tags };
  const steps = image?.steps ?? [];
  const tested = steps.findIndex(({ run }) => run?.includes("test/container/run.sh"));
  const login = steps.findIndex(({ run }) => run?.includes("docker login"));

  it("alone can write to the registry, and cannot do more", () => {
    expect(image?.permissions).toEqual({ contents: "read", packages: "write" });
    expect(tags?.permissions).toEqual({ packages: "write" });
    for (const [name, job] of Object.entries(workflow.jobs)) {
      if (!(name in publishing)) expect(job.permissions ?? {}, name).not.toHaveProperty("packages");
    }
  });

  it("run only when there is a version to publish", () => {
    expect(image?.needs).toBe("release");
    expect(tags?.needs).toEqual(["release", "image"]);
    for (const job of Object.values(publishing)) expect(job?.if).toBe("needs.release.outputs.version != ''");
  });

  it("build and test on both architectures, without emulation", () => {
    expect(image?.strategy?.matrix).toEqual({
      include: [
        { arch: "amd64", runner: "ubuntu-latest" },
        { arch: "arm64", runner: "ubuntu-24.04-arm" },
      ],
    });
    expect(image?.["runs-on"]).toBe("${{ matrix.runner }}");
  });

  it("log in only once the image is tested, with a token that is nowhere before", () => {
    expect(steps[0]).toMatchObject({ uses: "actions/checkout@v4", with: { "persist-credentials": false } });
    expect(tested).toBeGreaterThan(0);
    expect(login).toBeGreaterThan(tested);
    expect(JSON.stringify([image?.env ?? {}, steps.slice(0, login)])).not.toMatch(/github\.token|GITHUB_TOKEN|secrets\./);
  });

  it("push the image that was just tested, with the token on the standard input", () => {
    expect(steps[tested]?.run).toBe("OKALA_VERSION=$VERSION bash test/container/run.sh");
    expect(steps[tested]?.env).toEqual({ VERSION: "${{ needs.release.outputs.version }}" });
    expect(dockerCalls(steps.slice(tested + 1))).toEqual([
      "login ghcr.io --username someone --password-stdin",
      "stdin: the-token",
      "tag ghcr.io/mikamboo/okala:0.4.0 ghcr.io/mikamboo/okala:0.4.0-arm64",
      "push ghcr.io/mikamboo/okala:0.4.0-arm64",
    ]);
  });

  it("make the version from both images, then move latest", () => {
    expect(dockerCalls(tags?.steps ?? [])).toEqual([
      "login ghcr.io --username someone --password-stdin",
      "stdin: the-token",
      "buildx imagetools inspect ghcr.io/mikamboo/okala:0.4.0",
      "buildx imagetools create --tag ghcr.io/mikamboo/okala:0.4.0 ghcr.io/mikamboo/okala:0.4.0-amd64 ghcr.io/mikamboo/okala:0.4.0-arm64",
      "buildx imagetools create --tag ghcr.io/mikamboo/okala:latest ghcr.io/mikamboo/okala:0.4.0",
    ]);
  });

  it("never overwrite a version that is already published", () => {
    expect(dockerCalls(tags?.steps ?? [], { published: true }).slice(2)).toEqual([
      "buildx imagetools inspect ghcr.io/mikamboo/okala:0.4.0",
      "buildx imagetools create --tag ghcr.io/mikamboo/okala:latest ghcr.io/mikamboo/okala:0.4.0",
    ]);
  });

  it("check out nothing to tag", () => {
    expect(tags?.steps.length).toBeGreaterThan(0);
    expect(tags?.steps.flatMap(({ uses }) => uses ?? [])).toEqual([]);
  });
});

/** Runs `script` on the merge commit GitHub checks out for a pull request that does `change`. */
function reachesBoundary(script: string, change: (repo: string) => void, event = "pull_request"): string {
  const dir = mkdtempSync(join(tmpdir(), "okala-ci-"));
  try {
    const repo = join(dir, "repo");
    const git = (...args: string[]): void => {
      execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { stdio: "pipe" });
    };
    execFileSync("git", ["init", "-q", "-b", "main", repo]);
    write(repo, "src/old.ts", "export const old = 1;\n");
    git("add", "-A");
    git("commit", "-qm", "base");
    git("switch", "-qc", "change");
    change(repo);
    git("add", "-A");
    git("commit", "-qm", "change");
    git("switch", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "merge", "change");
    const output = join(dir, "output");
    writeFileSync(output, "");
    execFileSync("bash", ["-eu", "-c", script], { cwd: repo, env: { PATH: process.env.PATH ?? "", HOME: dir, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: output }, stdio: "pipe" });
    return readFileSync(output, "utf8").trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function write(repo: string, path: string, content = "new\n"): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
}
const adds =
  (...paths: string[]) =>
  (repo: string): void => {
    for (const path of paths) write(repo, path);
  };

describe("the token boundary job of ci.yml", () => {
  const steps = workflow.jobs.isolation?.steps ?? [];
  const decides = steps.findIndex(({ id }) => id === "changes");
  const script = steps[decides]?.run ?? "";

  it("always reports, as main requires it, and skips only its steps", () => {
    expect(workflow.jobs.isolation?.if).toBeUndefined();
    expect(steps[0]).toMatchObject({ uses: "actions/checkout@v4", with: { "fetch-depth": 2 } });
    expect(decides).toBe(1);
    expect(steps.length).toBeGreaterThan(2);
    for (const step of steps.slice(decides + 1)) expect(step.if, step.run ?? step.uses).toBe("steps.changes.outputs.run == 'true'");
  });

  it.each([["docs/roadmap.md"], ["docs/fr/roadmap.md"], ["docs/public/video/en.vtt"], ["test/docs/pages.test.ts"], ["README.md"], ["CHANGELOG.md"], ["vercel.json"]])(
    "skips a pull request that changes only %s",
    (path) => {
      expect(reachesBoundary(script, adds(path))).toBe("run=false");
    },
  );

  it.each([["src/core/a.ts"], ["agents/builder.md"], ["templates/a.md"], ["INSTALL.md"], ["test/isolation/run.sh"], [".github/workflows/ci.yml"], ["package.json"], ["a-new-folder/a.txt"]])(
    "runs for a pull request that changes %s, even next to docs",
    (path) => {
      expect(reachesBoundary(script, adds("docs/roadmap.md", path))).toBe("run=true");
    },
  );

  it("runs when a file leaves the code for the docs", () => {
    expect(reachesBoundary(script, (repo) => {
      mkdirSync(join(repo, "docs"), { recursive: true });
      renameSync(join(repo, "src/old.ts"), join(repo, "docs/old.ts"));
    })).toBe("run=true");
  });

  it("runs on every push to main, which may publish a release", () => {
    expect(reachesBoundary(script, adds("docs/roadmap.md"), "push")).toBe("run=true");
  });
});

describe("the changelog check", () => {
  it("is the only thing a label change starts again", () => {
    const changelog = load("changelog.yml");
    expect(changelog.on.pull_request?.types).toEqual(["opened", "synchronize", "reopened", "labeled", "unlabeled"]);
    expect(workflow.on.pull_request?.types).toBeUndefined();
    expect(workflow.jobs).not.toHaveProperty("changelog");
  });

  it("keeps the name main requires, and can only read", () => {
    const changelog = load("changelog.yml");
    expect(changelog.jobs.changelog?.name).toBe("Changelog updated");
    expect(changelog.permissions).toEqual({ contents: "read" });
    expect(changelog.jobs.changelog?.if).toBe("!contains(github.event.pull_request.labels.*.name, 'skip-changelog')");
  });
});

describe("every job of every workflow", () => {
  it("uses only GitHub's own actions", () => {
    for (const [name, job] of Object.entries({ ...workflow.jobs, ...load("changelog.yml").jobs })) {
      for (const { uses } of job.steps) if (uses !== undefined) expect(uses, name).toMatch(/^actions\//);
    }
  });
});
