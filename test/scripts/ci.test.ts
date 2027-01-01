import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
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
const workflow = parse(readFileSync(fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)), "utf8")) as {
  readonly permissions: Record<string, string>;
  readonly jobs: Record<string, Job>;
};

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

describe("every job of ci.yml", () => {
  it("uses only GitHub's own actions", () => {
    for (const [name, job] of Object.entries(workflow.jobs)) {
      for (const { uses } of job.steps) if (uses !== undefined) expect(uses, name).toMatch(/^actions\//);
    }
  });
});
