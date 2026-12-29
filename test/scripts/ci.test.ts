import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Job {
  readonly needs?: string | string[];
  readonly if?: string;
  readonly permissions?: Record<string, string>;
  readonly steps: readonly { readonly uses?: string; readonly run?: string }[];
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
