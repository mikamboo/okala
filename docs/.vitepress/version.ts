import type { DefaultTheme } from "vitepress";
import { notesOf } from "../../src/core/changelog.js";

export type SiteLang = "en" | "fr";

const REPOSITORY = "https://github.com/mikamboo/okala";
const CHANGELOG = `${REPOSITORY}/blob/main/CHANGELOG.md`;

/** The current version in the navigation bar, with its notes, the other releases and the changelog. */
export function versionMenu(version: string, lang: SiteLang): DefaultTheme.NavItemWithChildren {
  const french = lang === "fr";
  return {
    text: french ? `Version ${version}` : `Latest: ${version}`,
    items: [
      { text: french ? `Nouveautés de la ${version}` : `What's new in ${version}`, link: `${REPOSITORY}/releases/tag/v${version}` },
      { text: french ? "Toutes les versions" : "All releases", link: `${REPOSITORY}/releases` },
      { text: "Changelog", link: CHANGELOG },
    ],
  };
}

export interface VersionNotice {
  readonly text: string;
  readonly linkText: string;
  readonly link: string;
}

/** The theme of the site: the default one, with the notice shown above each page. */
export interface SiteTheme extends DefaultTheme.Config {
  versionNotice?: VersionNotice | undefined;
}

/** Says that the docs may be ahead of `version`, while **Unreleased** has entries in the changelog. */
export function versionNotice(changelog: string, version: string, lang: SiteLang): VersionNotice | undefined {
  if (!/^\s*[-*] /m.test(notesOf(changelog, "Unreleased") ?? "")) return undefined;
  const link = `${CHANGELOG}#unreleased`;
  return lang === "fr"
    ? { text: `Ces pages peuvent décrire des changements postérieurs à la ${version}.`, linkText: "Voir ce qui arrive", link }
    : { text: `These pages may describe changes that come after ${version}.`, linkText: "See what's coming", link };
}
