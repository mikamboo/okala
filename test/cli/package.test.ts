import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("installs without calling pnpm again: under corepack, that would find another version on the PATH", () => {
  const { scripts } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
  for (const name of ["preinstall", "install", "postinstall", "prepare"]) expect(scripts[name] ?? "", name).not.toMatch(/\bpnpm\b/);
});
