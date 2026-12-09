#!/usr/bin/env node
/**
 * okala CLI entry point: `config validate` and the spine commands
 * (`okala job …`). The operations commands arrive in lot 6.
 */
import { readFileSync } from "node:fs";
import { Command } from "commander";
import { loadConfig, DEFAULT_CONFIG_PATH } from "../config/load.js";
import { ConfigError } from "../config/schema.js";
import { registerJobCommands, UsageError } from "./job.js";

function packageVersion(): string {
  const raw = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
  const parsed = JSON.parse(raw) as { version?: unknown };
  return typeof parsed.version === "string" ? parsed.version : "0.0.0";
}

const program = new Command()
  .name("okala")
  .description("Agentic SDLC factory: GitHub issues in, merged pull requests out.")
  .version(packageVersion());

program
  .command("config")
  .description("work with .okala/config.yml")
  .command("validate")
  .argument("[path]", "config file", DEFAULT_CONFIG_PATH)
  .description("validate the config and print the resolved values")
  .action(async (path: string) => {
    const config = await loadConfig(path);
    process.stdout.write(`${JSON.stringify(config, null, 2)}\n`);
  });

registerJobCommands(program, {
  out: (line) => process.stdout.write(`${line}\n`),
  setExitCode: (code) => {
    process.exitCode = code;
  },
});

program.parseAsync().catch((error: unknown) => {
  if (error instanceof ConfigError || error instanceof UsageError) {
    process.stderr.write(`okala: ${error.message}\n`);
    process.exitCode = 2;
    return;
  }
  process.stderr.write(`okala: unexpected error: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
