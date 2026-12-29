import type { HeadConfig } from "vitepress";

/** Where the site is published: link previews need absolute addresses. */
export const SITE_URL = "https://okala-docs.vercel.app";

/** Icons, the same on every page. The files are in docs/public/. */
export const icons: HeadConfig[] = [
  ["link", { rel: "icon", href: "/favicon.ico", sizes: "32x32" }],
  ["link", { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }],
  ["link", { rel: "apple-touch-icon", href: "/apple-touch-icon.png" }],
  ["meta", { name: "theme-color", content: "#0a2f2a" }],
];

export interface SharedPage {
  /** Page file after the rewrites, such as "index.md" or "fr/security.md". */
  file: string;
  title: string;
  description: string;
}

/** What a chat or a social network shows when someone shares the page. */
export function shareTags({ file, title, description }: SharedPage): HeadConfig[] {
  const url = `${SITE_URL}/${file.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "")}`;
  const french = file.startsWith("fr/");
  const property = (name: string, content: string): HeadConfig => ["meta", { property: name, content }];
  return [
    ["link", { rel: "canonical", href: url }],
    property("og:type", "website"),
    property("og:site_name", "okala"),
    property("og:url", url),
    property("og:title", title),
    property("og:description", description),
    property("og:locale", french ? "fr_FR" : "en_US"),
    property("og:image", `${SITE_URL}/${french ? "og-image-fr" : "og-image"}.png`),
    property("og:image:width", "1200"),
    property("og:image:height", "630"),
    property("og:image:alt", french ? "okala : des issues GitHub en entrée, des pull requests fusionnées en sortie." : "okala: GitHub issues in, merged pull requests out."),
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ];
}
