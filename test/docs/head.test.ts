import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { icons, shareTags, SITE_URL } from "../../docs/.vitepress/head.js";

const publicFile = (path: string): boolean => existsSync(new URL(`../../docs/public${path}`, import.meta.url));
const tag = (file: string, name: string): string | undefined =>
  shareTags({ file, title: "T", description: "D" }).map(([, attributes]) => attributes).find((a) => a.property === name)?.content;

describe("page head of the docs site", () => {
  it("points to icons that exist", () => {
    const paths = icons.flatMap(([, attributes]) => attributes.href ?? []);
    expect(paths).toHaveLength(3);
    expect(paths.filter((path) => !publicFile(path))).toEqual([]);
  });

  it("gives each page its own address, without .md or index", () => {
    expect(tag("index.md", "og:url")).toBe(`${SITE_URL}/`);
    expect(tag("security.md", "og:url")).toBe(`${SITE_URL}/security`);
    expect(tag("proposals/021-resume-in-place.md", "og:url")).toBe(`${SITE_URL}/proposals/021-resume-in-place`);
  });

  it("describes French pages in French", () => {
    expect(tag("fr/index.md", "og:url")).toBe(`${SITE_URL}/fr/`);
    expect(tag("fr/security.md", "og:locale")).toBe("fr_FR");
    expect(tag("security.md", "og:locale")).toBe("en_US");
    expect(tag("fr/security.md", "og:image")).not.toBe(tag("security.md", "og:image"));
  });

  it.each(["index.md", "fr/index.md"])("shares an image that exists for %s, by its absolute address", (file) => {
    const image = tag(file, "og:image") ?? "";
    expect(image.startsWith(`${SITE_URL}/`)).toBe(true);
    expect(publicFile(image.slice(SITE_URL.length))).toBe(true);
  });
});

describe("address of the docs site", () => {
  const root = new URL("../../", import.meta.url);
  const text = (file: string): string => readFileSync(new URL(file, root), "utf8");

  it("is the one npm shows", () => {
    expect((JSON.parse(text("package.json")) as { homepage: string }).homepage).toBe(SITE_URL);
  });

  it.each(["README.md", "docs/README.md", "docs/fr/README.md"])("is the only one %s links to", (file) => {
    const links = [...text(file).matchAll(/\]\((https:\/\/[a-z-]+\.vercel\.app)/g)].map(([, link]) => link);
    expect(new Set(links)).toEqual(new Set([SITE_URL]));
  });
});
