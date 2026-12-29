#!/usr/bin/env node
/**
 * okala CLI entry point: `config validate` and the spine commands
 * (`okala job …`), `init`, and administration (`install`, `upgrade`, `auth`, `labels`, `doctor`, `schedule`), `run`, `status`, `chat` and `watch`.
 */
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { loadConfig, DEFAULT_CONFIG_PATH } from "../config/load.js";
import { versionOf } from "../ops/build.js";
import { printer } from "../ops/terminal.js";
import { ignoreClosedPipe, reportError } from "./errors.js";
import { registerJobCommands } from "./job.js";
import { registerOpsCommands } from "./ops.js";

const version = versionOf(fileURLToPath(new URL("../..", import.meta.url))) ?? "0.0.0";

const program = new Command()
  .name("okala")
  .description("Agentic SDLC factory: GitHub issues in, merged pull requests out.")
  .version(version);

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

ignoreClosedPipe(process.stdout);

const io = {
  out: printer(process.stdout, process.env),
  setExitCode: (code: number) => {
    process.exitCode = code;
  },
};
registerJobCommands(program, io);
registerOpsCommands(program, io, version);

program.parseAsync().catch(reportError);
