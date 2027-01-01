/**
 * Checks on the Markdown pages themselves: links to sections, and the French
 * version (docs/fr/), which must keep the structure and the commands of the
 * English one. It cannot tell whether a sentence was translated again.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";

const docs = new URL("../../docs/", import.meta.url);
const read = (page: string): string => readFileSync(new URL(page, docs), "utf8");
const pagesIn = (folder: string): string[] => readdirSync(new URL(folder, docs)).filter((name) => name.endsWith(".md"));

/** Dated records, kept in English only; docs/fr/ has a page that says so. */
const ENGLISH_ONLY = ["decisions.md"];

const withoutCode = (text: string): string => text.replace(/^```[\s\S]*?^```$/gm, "");

/** The id VitePress gives to a heading: the one written as {#id}, or its text, emoji included. */
function idOf(title: string): string {
  const written = /\{#([^}]+)\}$/.exec(title)?.[1];
  if (written !== undefined) return written;
  const slug = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, "-").replace(/^-|-$/g, "");
  return slug.replace(/^(\d)/, "_$1");
}

/** Level and id of every section, under the page title. */
const sections = (page: string): string[] =>
  [...withoutCode(read(page)).matchAll(/^(#{2,}) (.+)$/gm)].map(([, level = "", title = ""]) => `${level} ${idOf(title)}`);

/** Code blocks without their comments, which are translated. */
const code = (page: string): string[] =>
  [...read(page).matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].map(([, language = "", block = ""]) =>
    `${language}\n${block.split("\n").map((line) => (language === "text" || language === "markdown" ? line : line.replace(/(^|\s+)# .*$/, ""))).join("\n")}`);

const tableRows = (page: string): number => withoutCode(read(page)).match(/^\|/gm)?.length ?? 0;

describe("pages of the docs", () => {
  it("links only to sections that exist", () => {
    const pages = [...pagesIn("."), ...pagesIn("fr/").map((name) => `fr/${name}`)];
    const broken = pages.flatMap((page) =>
      [...read(page).matchAll(/\]\(((?:\.{1,2}\/)*[a-z-]+\.md)?#([^)\s]+)\)/g)]
        .filter(([, target, id = ""]) => {
          const file = target === undefined ? page : posix.join(posix.dirname(page), target);
          return !existsSync(new URL(file, docs)) || !sections(file).some((section) => section.endsWith(` ${id}`));
        })
        .map(([link]) => `${page}: ${link}`));
    expect(broken).toEqual([]);
  });

  it("has the same pages in French", () => {
    expect(pagesIn("fr/")).toEqual(pagesIn("."));
  });

  it("starts okala with the same commands in the README and on the home page", () => {
    const [start] = code("README.md");
    expect(start).toContain("npx okala install\n");
    expect(code("../README.md")).toContain(start);
  });

  describe.each(pagesIn(".").filter((page) => !ENGLISH_ONLY.includes(page)))("docs/fr/%s follows the English page", (page) => {
    it("has the same sections, with the same ids", () => {
      expect(sections(`fr/${page}`)).toEqual(sections(page));
    });

    it("has the same commands and as many table rows", () => {
      expect(code(`fr/${page}`)).toEqual(code(page));
      expect(tableRows(`fr/${page}`)).toBe(tableRows(page));
    });
  });
});

describe("the videos", () => {
  it("are not in the repository (decision 056)", () => {
    const files = readdirSync(new URL("public/", docs), { recursive: true, encoding: "utf8" });
    expect(files.filter((name) => /\.(?:mp4|webm|mov)$/i.test(name))).toEqual([]);
  });

  it.each([["README.md", "en"], ["fr/README.md", "fr"]])("%s plays a numbered version from Blob, with captions of the site", (page, language) => {
    const text = read(page);
    expect(text).toMatch(new RegExp(`<source src="https://[a-z0-9]+\\.public\\.blob\\.vercel-storage\\.com/video/okala-${language}-v\\d+\\.mp4"`));
    expect(existsSync(new URL(`public/video/okala-${language}.vtt`, docs))).toBe(true);
    expect(text).toContain(`src="/video/okala-${language}.vtt"`);
  });
});
