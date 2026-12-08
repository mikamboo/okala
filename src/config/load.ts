/** Reads `.okala/config.yml` from disk. */
import { readFile } from "node:fs/promises";
import { ConfigError, parseConfig, type OkalaConfig } from "./schema.js";

export const DEFAULT_CONFIG_PATH = ".okala/config.yml";

export async function loadConfig(path: string = DEFAULT_CONFIG_PATH): Promise<OkalaConfig> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") throw new ConfigError(`no okala config at ${path}; run \`okala init\` first`);
    throw error;
  }
  return parseConfig(text);
}
