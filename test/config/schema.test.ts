import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "../../src/config/schema.js";

const minimal = `
owners: [mikamboo]
`;

describe("parseConfig", () => {
  it("fills every default from a minimal file", () => {
    const config = parseConfig(minimal);
    expect(config.owners).toEqual(["mikamboo"]);
    expect(config.baseBranch).toBe("main");
    expect(config.queueLabel).toBe("okala");
    expect(config.orchestrator).toBe("claude-code");
    expect(config.concurrency).toBe(1);
    expect(config.maxRounds).toBe(3);
    expect(config.merge.mode).toBe("auto");
    expect(config.merge.method).toBe("squash");
    expect(config.merge.maxChangedLines).toBe(400);
    expect(config.budget.maxUsdPerJob).toBe(5);
    expect(config.protectedPaths).toContain(".okala/**");
    expect(config.routing.low).toEqual({ code: "haiku", g1: "auto", design: "skip" });
    expect(config.routing.high).toEqual({ code: "sonnet", g1: "human", design: "human" });
    expect(config.surfaceReviewers.security).toEqual({ security: "opus" });
    expect(config.models).toEqual({ orchestrator: "sonnet", large: "opus" });
  });

  it("accepts snake_case keys as written in .okala/config.yml", () => {
    const config = parseConfig(`
owners: [a, b]
base_branch: trunk
queue_label: factory
max_rounds: 2
step_timeout_minutes: 10
schedule_every: 5m
budget: { max_usd_per_job: 2, max_usd_per_run: 6 }
merge: { mode: manual, method: rebase, max_changed_lines: 50 }
protected_paths: ["infra/**"]
surface_reviewers: { ui: { ux: haiku } }
`);
    expect(config.baseBranch).toBe("trunk");
    expect(config.queueLabel).toBe("factory");
    expect(config.maxRounds).toBe(2);
    expect(config.stepTimeoutMinutes).toBe(10);
    expect(config.scheduleEvery).toBe("5m");
    expect(config.budget).toEqual({ maxUsdPerJob: 2, maxUsdPerRun: 6 });
    expect(config.merge).toEqual({ mode: "manual", method: "rebase", maxChangedLines: 50 });
    expect(config.protectedPaths).toEqual(["infra/**"]);
    expect(config.surfaceReviewers).toEqual({ ui: { ux: "haiku" } });
  });

  it("rejects a config without owners", () => {
    expect(() => parseConfig("concurrency: 1")).toThrow(ConfigError);
  });

  it("rejects a reviewer okala does not have", () => {
    expect(() => parseConfig(`${minimal}\nsurface_reviewers: { data: { privacy: opus } }`)).toThrow(/surface_reviewers\.data/);
    expect(parseConfig(`${minimal}\nsurface_reviewers: { data: { security: opus } }`).surfaceReviewers).toEqual({ data: { security: "opus" } });
  });

  it("rejects unknown merge modes with a path in the message", () => {
    expect(() => parseConfig(`${minimal}\nmerge: { mode: yolo }`)).toThrow(/merge\.mode/);
  });

  it("rejects a launcher okala does not have", () => {
    expect(() => parseConfig(`${minimal}orchestrator: hermes\n`)).toThrow(/orchestrator/);
    expect(parseConfig(`${minimal}orchestrator: daemon\n`).orchestrator).toBe("daemon");
  });

  it("rejects an invalid schedule interval", () => {
    expect(() => parseConfig(`${minimal}\nschedule_every: often`)).toThrow(/schedule_every/);
  });

  it("rejects unknown top-level keys to catch typos", () => {
    expect(() => parseConfig(`${minimal}\nmax_round: 4`)).toThrow(/max_round/);
  });

  it("rejects a non-mapping document", () => {
    expect(() => parseConfig("- just\n- a list")).toThrow(ConfigError);
  });

  it("reports YAML syntax errors as ConfigError", () => {
    expect(() => parseConfig("owners: [unclosed")).toThrow(ConfigError);
  });
});
