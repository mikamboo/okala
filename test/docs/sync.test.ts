/**
 * Keeps the user documentation in sync with the code. When a config key, a
 * command or an agent is added, these tests fail until the docs mention it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { configFileSchema } from "../../src/config/schema.js";
import { COMMAND_NAMES, parseCommands } from "../../src/core/commands.js";
import { AGENT_NAMES } from "../../src/core/contract.js";
import { RISKS } from "../../src/core/types.js";

const doc = (name: string): string => readFileSync(new URL(`../../docs/${name}`, import.meta.url), "utf8");

/** Unwraps defaults/prefaults/optionals to reach the object schema, if any. */
function objectShape(schema: z.ZodType): Record<string, z.ZodType> | undefined {
  let current: z.ZodType = schema;
  for (let depth = 0; depth < 5; depth++) {
    if (current instanceof z.ZodObject) return current.shape;
    const inner = (current as unknown as { def?: { innerType?: z.ZodType } }).def?.innerType;
    if (inner === undefined) return undefined;
    current = inner;
  }
  return undefined;
}

/** Documented keys as they appear in docs/configuration.md. */
function documentedConfigKeys(): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(configFileSchema.shape)) {
    const shape = objectShape(value as z.ZodType);
    if (shape === undefined) {
      keys.push(key);
    } else if (key === "routing") {
      const riskShape = objectShape(Object.values(shape)[0] as z.ZodType) ?? {};
      for (const field of Object.keys(riskShape)) keys.push(`routing.<risk>.${field}`);
    } else {
      for (const field of Object.keys(shape)) keys.push(`${key}.${field}`);
    }
  }
  return keys;
}

describe("docs stay in sync with the code", () => {
  it("documents every key of .okala/config.yml", () => {
    const reference = doc("configuration.md");
    const missing = documentedConfigKeys().filter((key) => !reference.includes(`\`${key}\``));
    expect(missing, "add these keys to docs/configuration.md").toEqual([]);
  });

  it("documents every risk level in the routing table", () => {
    const concepts = doc("concepts.md");
    for (const risk of RISKS) expect(concepts).toContain(`| ${risk} |`);
  });

  it("documents every slash command", () => {
    const commands = doc("commands.md");
    const missing = COMMAND_NAMES.filter((name) => !commands.includes(`\`/${name}`));
    expect(missing, "add these commands to docs/commands.md").toEqual([]);
  });

  it("lists only commands the parser understands", () => {
    for (const name of COMMAND_NAMES) {
      const result = parseCommands({ author: "me", body: `/${name} x` }, ["me"]);
      expect(result.errors.filter((error) => error.startsWith("unknown command")), name).toEqual([]);
    }
  });

  it("documents every agent of the output contract", () => {
    const contract = doc("agent-output.md");
    const missing = AGENT_NAMES.filter((name) => !contract.includes(`\`${name}\``));
    expect(missing, "add these agents to docs/agent-output.md").toEqual([]);
    expect(contract).toContain("reviewer-<name>");
  });

  it("keeps the changelog in Keep a Changelog format with an Unreleased section", () => {
    const changelog = readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8");
    expect(changelog).toMatch(/^# Changelog/m);
    expect(changelog).toMatch(/^## \[Unreleased\]/m);
  });
});
