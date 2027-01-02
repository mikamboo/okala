/**
 * The page of the Docker image is followed word for word: its compose.yaml is
 * the file of docker/, and every okala command on it exists, with its options.
 */
import { readFileSync } from "node:fs";
import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { registerOpsCommands } from "../../src/cli/ops.js";

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const PAGES = ["docs/docker.md", "docs/fr/docker.md"];
const SECTIONS = ["quick-start", "start", "tokens", "project", "run", "tools", "repositories", "upgrade", "limits", "remove"];

const blocks = (text: string, language: string): string[] =>
  [...text.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].filter(([, found]) => found === language).map(([, , block = ""]) => block);

/** Every command line of the page: the lines of the bash blocks, and the inline code. */
const commandLines = (text: string): string[] => [
  ...blocks(text, "bash").flatMap((block) => block.split("\n").map((line) => line.replace(/(^|\s+)# .*$/, ""))),
  ...[...text.replace(/^```[\s\S]*?^```$/gm, "").matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? ""),
];

/** What follows `okala` where it is run: in the container, from npm, from the image, or alone. */
const okalaCalls = (text: string): string[] =>
  commandLines(text).flatMap((line) => {
    const call = /(?:\bexec okala okala|\bnpx okala|dist\/cli\/index\.js|^(?:sudo )?okala) +([a-z].*)$/.exec(line)?.[1];
    return call === undefined ? [] : [call.trim()];
  });

const program = new Command();
registerOpsCommands(program, { out: () => undefined, setExitCode: () => undefined }, "0.0.0");

/** The command `words` name, and the options they give it that it does not have. */
function wrong(call: string): string | undefined {
  const words = call.split(/\s+/);
  let command = program.commands.find((candidate) => candidate.name() === words[0]);
  if (command === undefined) return `no command: okala ${call}`;
  if (command.commands.length > 0) {
    command = command.commands.find((candidate) => candidate.name() === words[1]);
    if (command === undefined) return `no command: okala ${call}`;
  }
  const known = command.options.map((option) => option.long);
  const unknown = words.filter((word) => word.startsWith("--") && !known.includes(word));
  return unknown.length === 0 ? undefined : `no option ${unknown.join(", ")}: okala ${call}`;
}

describe.each(PAGES)("%s", (page) => {
  it("has the sections of the guide, in order", () => {
    expect([...read(page).matchAll(/^## .*\{#([a-z-]+)\}$/gm)].map((match) => match[1])).toEqual(SECTIONS);
  });

  it("gives the compose.yaml of the repository", () => {
    expect(blocks(read(page), "yaml")).toEqual([read("docker/compose.yaml")]);
  });

  it("runs only okala commands and options that exist", () => {
    const calls = okalaCalls(read(page));
    expect(calls).toEqual(expect.arrayContaining(["init", "auth github", "auth claude", "labels", "doctor", "run", "watch --web --port 48080 --host 0.0.0.0"]));
    expect(calls.map(wrong).filter((problem) => problem !== undefined)).toEqual([]);
  });

  it("starts the image as its compose.yaml and its Dockerfile expect", () => {
    const lines = commandLines(read(page));
    expect(lines).toContain("docker compose up --detach --wait");
    expect(lines).toContain("docker compose exec okala sudo -iu okala-agent claude setup-token");
    // init runs in the image without its entrypoint, from the copy the image holds.
    expect(read("docker/Dockerfile")).toContain("mkdir /opt/okala");
    expect(lines.join("\n")).toContain("/opt/okala/dist/cli/index.js init");
  });
});

describe("the other pages", () => {
  it.each([
    ["README.md", "(docs/docker.md)"],
    ["docs/README.md", "(docker.md)"],
    ["docs/getting-started.md", "(docker.md)"],
    ["docs/upgrade.md", "(docker.md#upgrade)"],
    ["docs/security.md", "(docker.md#limits)"],
    ["docs/fr/README.md", "(docker.md)"],
    ["docs/fr/getting-started.md", "(docker.md)"],
    ["docs/fr/upgrade.md", "(docker.md#upgrade)"],
    ["docs/fr/security.md", "(docker.md#limits)"],
  ])("%s links to the page of the image", (page, link) => {
    expect(read(page)).toContain(link);
  });

  it("has the page in both menus, after the fresh WSL", () => {
    const menu = read("docs/.vitepress/config.mts");
    expect(menu).toMatch(/link: "\/wsl" \},\n\s*\{ text: "[^"]+", link: "\/docker" \}/);
    expect(menu).toMatch(/link: "\/fr\/wsl" \},\n\s*\{ text: "[^"]+", link: "\/fr\/docker" \}/);
  });
});
