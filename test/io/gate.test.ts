import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { newJob } from "../../src/core/state.js";
import { runChecksGate, type GateOptions } from "../../src/io/gate.js";
import { jobStore, type JobStore } from "../../src/io/job-store.js";
import { fixtureRepo, type FixtureRepo } from "./fixture-repo.js";

let repo: FixtureRepo;
let store: JobStore;

const CHECKS = '#!/usr/bin/env bash\nset -eu\necho "running checks"\ntest -f ok.txt || { echo "ok.txt missing" >&2; exit 1; }\n';

beforeEach(async () => {
  repo = await fixtureRepo();
  await repo.commit("base", { ".okala/checks.sh": CHECKS, "src/a.ts": "a\n" });
  await repo.git("checkout", "-q", "-b", "agent/issue-1");
  const home = await mkdtemp(join(tmpdir(), "okala-gate-"));
  store = jobStore({ home, owner: "o", repo: "r" });
  await store.create(newJob({ id: "issue-1", issue: 1, kind: "chore", now: "2026-12-08T10:00:00.000Z" }));
});

function options(overrides: Partial<GateOptions> = {}): GateOptions {
  return {
    worktree: repo.dir,
    baseRef: "main",
    checksPath: ".okala/checks.sh",
    timeoutMs: 10_000,
    protectedPaths: [".okala/**", ".claude/**"],
    store,
    jobId: "issue-1",
    round: 1,
    ...overrides,
  };
}

async function report(round = 1): Promise<string> {
  return readFile(join(store.jobDir("issue-1"), `round-${String(round)}`, "checks.md"), "utf8");
}

describe("runChecksGate", () => {
  it("passes when the base checks pass on the branch, and writes checks.md", async () => {
    await repo.commit("work", { "ok.txt": "yes\n" });
    const result = await runChecksGate(options());
    expect(result.verdict).toBe("PASS");
    const md = await report();
    expect(md).toMatch(/^---\nverdict: PASS\n/);
    expect(md).toContain("## Summary");
    expect(md).toContain("running checks");
  });

  it("fails with the tail of the log when the checks fail", async () => {
    await repo.commit("work", { "src/a.ts": "b\n" });
    const result = await runChecksGate(options());
    expect(result).toMatchObject({ verdict: "FAIL" });
    expect(result.summary).toMatch(/exited with code 1/);
    expect(await report()).toContain("ok.txt missing");
  });

  it("uses checks.sh from the base, never from the branch, and flags the protected path", async () => {
    await repo.commit("cheat", { ".okala/checks.sh": "#!/usr/bin/env bash\nexit 0\n" });
    const result = await runChecksGate(options());
    expect(result.verdict).toBe("FAIL");
    expect(result.summary).toContain(".okala/checks.sh is a protected path");
    expect(await report()).toContain("ok.txt missing");
  });

  it("fails when the base has no checks script", async () => {
    const result = await runChecksGate(options({ checksPath: ".okala/none.sh" }));
    expect(result.verdict).toBe("FAIL");
    expect(result.summary).toMatch(/no \.okala\/none\.sh on main/);
  });

  it("kills checks that run past the timeout", async () => {
    await repo.git("checkout", "-q", "main");
    await repo.commit("slow checks", { ".okala/checks.sh": "#!/usr/bin/env bash\nsleep 30\n" });
    await repo.git("checkout", "-q", "-B", "agent/issue-1");
    const started = Date.now();
    const result = await runChecksGate(options({ timeoutMs: 300 }));
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(result.verdict).toBe("FAIL");
    expect(result.summary).toMatch(/timed out after 300 ms/);
  });

  it("does not leak secrets from the environment into the checks", async () => {
    await repo.git("checkout", "-q", "main");
    await repo.commit("env checks", {
      ".okala/checks.sh": '#!/usr/bin/env bash\necho "token=${GH_TOKEN:-none} ci=${CI:-unset}"\n',
    });
    await repo.git("checkout", "-q", "-B", "agent/issue-1");
    process.env.GH_TOKEN = "secret-value";
    try {
      const result = await runChecksGate(options());
      expect(result.verdict).toBe("PASS");
      const md = await report();
      expect(md).toContain("token=none ci=true");
      expect(md).not.toContain("secret-value");
    } finally {
      delete process.env.GH_TOKEN;
    }
  });

  it("keeps only the tail of a huge log", async () => {
    await repo.git("checkout", "-q", "main");
    await repo.commit("noisy", { ".okala/checks.sh": "#!/usr/bin/env bash\nseq 1 5000\n" });
    await repo.git("checkout", "-q", "-B", "agent/issue-1");
    await runChecksGate(options());
    const md = await report();
    expect(md).toContain("\n5000\n");
    expect(md).not.toContain("\n1\n2\n");
  });
});
