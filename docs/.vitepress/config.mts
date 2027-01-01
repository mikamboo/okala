import { readFileSync } from "node:fs";
import { defineConfigWithTheme, type DefaultTheme, type LocaleSpecificConfig } from "vitepress";
import { skipCommentsOnCopy } from "./code.js";
import { icons, shareTags } from "./head.js";
import { versionMenu, versionNotice, type SiteTheme } from "./version.js";

const editLink = (text: string): DefaultTheme.EditLink => ({
  pattern: ({ filePath }) => `https://github.com/mikamboo/okala/edit/main/docs/${filePath.replace(/(^|\/)index\.md$/, "$1README.md")}`,
  text,
});

// Read at each build: a release changes both files, so the site follows it by itself (decision 047).
const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const { version } = JSON.parse(read("package.json")) as { version: string };
const changelog = read("CHANGELOG.md");

const en: LocaleSpecificConfig<SiteTheme> = {
  description: "You write the intent, the factory does the rest.",
  themeConfig: {
    nav: [
      { text: "Guide", link: "/concepts" },
      { text: "Roadmap", link: "/roadmap" },
      versionMenu(version, "en"),
    ],
    versionNotice: versionNotice(changelog, version, "en"),
    sidebar: [
      {
        text: "Understand",
        items: [
          { text: "Overview", link: "/" },
          { text: "Architecture", link: "/architecture" },
          { text: "Concepts", link: "/concepts" },
          { text: "Job lifecycle", link: "/job-lifecycle" },
          { text: "Security model", link: "/security" },
          { text: "Harness engineering", link: "/harness" },
        ],
      },
      {
        text: "Use",
        items: [
          { text: "Getting started (tutorial)", link: "/getting-started" },
          { text: "Start from a fresh WSL", link: "/wsl" },
          { text: "Upgrade okala", link: "/upgrade" },
          { text: "Configuration", link: "/configuration" },
          { text: "Commands and labels", link: "/commands" },
          { text: "Agent output contract", link: "/agent-output" },
          { text: "Which OS user runs okala", link: "/os-users" },
          { text: "GitHub token", link: "/github-token" },
        ],
      },
      {
        text: "Project",
        items: [
          { text: "Roadmap", link: "/roadmap" },
          { text: "Design decisions", link: "/decisions" },
          { text: "Study: resume in place (021)", link: "/proposals/021-resume-in-place" },
        ],
      },
    ],
    editLink: editLink("Edit this page on GitHub"),
  },
};

const fr: LocaleSpecificConfig<SiteTheme> = {
  description: "Tu écris l'intention, l'usine fait le reste.",
  themeConfig: {
    nav: [
      { text: "Guide", link: "/fr/concepts" },
      { text: "Feuille de route", link: "/fr/roadmap" },
      versionMenu(version, "fr"),
    ],
    versionNotice: versionNotice(changelog, version, "fr"),
    sidebar: [
      {
        text: "Comprendre",
        items: [
          { text: "Vue d'ensemble", link: "/fr/" },
          { text: "Architecture", link: "/fr/architecture" },
          { text: "Concepts", link: "/fr/concepts" },
          { text: "Cycle de vie d'un job", link: "/fr/job-lifecycle" },
          { text: "Modèle de sécurité", link: "/fr/security" },
          { text: "Harness engineering", link: "/fr/harness" },
        ],
      },
      {
        text: "Utiliser",
        items: [
          { text: "Prise en main (tutoriel)", link: "/fr/getting-started" },
          { text: "Partir d'un WSL neuf", link: "/fr/wsl" },
          { text: "Mettre à jour okala", link: "/fr/upgrade" },
          { text: "Configuration", link: "/fr/configuration" },
          { text: "Commandes et labels", link: "/fr/commands" },
          { text: "Contrat de sortie des agents", link: "/fr/agent-output" },
          { text: "Quel utilisateur système exécute okala", link: "/fr/os-users" },
          { text: "Token GitHub", link: "/fr/github-token" },
        ],
      },
      {
        text: "Projet",
        items: [
          { text: "Feuille de route", link: "/fr/roadmap" },
          { text: "Décisions de conception (en anglais)", link: "/decisions" },
          { text: "Étude : reprendre sur place (021, en anglais)", link: "/proposals/021-resume-in-place" },
        ],
      },
    ],
    editLink: editLink("Modifier cette page sur GitHub"),
    outline: { level: "deep", label: "Sur cette page" },
    docFooter: { prev: "Page précédente", next: "Page suivante" },
    lastUpdated: { text: "Dernière mise à jour" },
    darkModeSwitchLabel: "Apparence",
    lightModeSwitchTitle: "Passer au thème clair",
    darkModeSwitchTitle: "Passer au thème sombre",
    sidebarMenuLabel: "Menu",
    returnToTopLabel: "Retour en haut",
    langMenuLabel: "Changer de langue",
    skipToContentLabel: "Aller au contenu",
  },
};

const searchInFrench: Partial<DefaultTheme.LocalSearchOptions> = {
  translations: {
    button: { buttonText: "Rechercher", buttonAriaLabel: "Rechercher" },
    modal: {
      displayDetails: "Afficher le détail",
      resetButtonTitle: "Effacer la recherche",
      backButtonTitle: "Fermer la recherche",
      noResultsText: "Aucun résultat pour",
      footer: { selectText: "ouvrir", navigateText: "naviguer", closeText: "fermer" },
    },
  },
};

/**
 * Site for the docs/ folder, published on Vercel, open to everyone
 * (decision 045; build settings in vercel.json). The Markdown files stay
 * readable on GitHub as they are; docs/README.md becomes the home page.
 * docs/fr/ is the French version (decision 036).
 */
export default defineConfigWithTheme<SiteTheme>({
  title: "okala",
  cleanUrls: true,
  lastUpdated: true,
  // Specs okala commits with its own jobs (decision 028): for the repository, not the site.
  srcExclude: ["specs/**"],
  rewrites: { "README.md": "index.md", "fr/README.md": "fr/index.md" },
  // Only links leaving the site, which VitePress cannot check, are allowed to dangle.
  ignoreDeadLinks: [/^https?:\/\//],
  markdown: { codeTransformers: [skipCommentsOnCopy] },
  // The home page has no outline, its own class for the hero, and leads to the
  // tutorial. Set here and not in the page: GitHub would show the frontmatter as a table.
  transformPageData: (page) => {
    if (!/^(fr\/)?index\.md$/.test(page.relativePath)) return undefined;
    const next = page.relativePath.startsWith("fr/") ? { text: "Prise en main", link: "/fr/getting-started" } : { text: "Getting started", link: "/getting-started" };
    return { frontmatter: { ...page.frontmatter, aside: false, pageClass: "home", next } };
  },
  head: icons,
  transformHead: ({ pageData, title, description }) => shareTags({ file: pageData.relativePath, title, description }),
  locales: {
    root: { label: "English", lang: "en", ...en },
    fr: { label: "Français", lang: "fr", ...fr },
  },
  themeConfig: {
    // The logo already spells the name.
    logo: { light: "/logo-light.svg", dark: "/logo-dark.svg", alt: "okala" },
    siteTitle: false,
    socialLinks: [{ icon: "github", link: "https://github.com/mikamboo/okala" }],
    search: { provider: "local", options: { locales: { fr: searchInFrench } } },
    outline: "deep",
  },
});
