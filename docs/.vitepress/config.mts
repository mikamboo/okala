import { defineConfig } from "vitepress";

/**
 * Site for the docs/ folder, published on GitHub Pages at
 * https://mikamboo.github.io/okala/. The Markdown files stay readable on
 * GitHub as they are; docs/README.md becomes the home page.
 */
export default defineConfig({
  title: "okala",
  description: "Agentic SDLC factory: GitHub issues in, merged pull requests out.",
  base: "/okala/",
  lang: "en",
  cleanUrls: true,
  lastUpdated: true,
  rewrites: { "README.md": "index.md" },
  // Only links leaving the site, which VitePress cannot check, are allowed to dangle.
  ignoreDeadLinks: [/^https?:\/\//],
  themeConfig: {
    nav: [
      { text: "Guide", link: "/concepts" },
      { text: "Roadmap", link: "/roadmap" },
      { text: "Changelog", link: "https://github.com/mikamboo/okala/blob/main/CHANGELOG.md" },
    ],
    sidebar: [
      {
        text: "Understand",
        items: [
          { text: "Overview", link: "/" },
          { text: "Architecture", link: "/architecture" },
          { text: "Concepts", link: "/concepts" },
          { text: "Job lifecycle", link: "/job-lifecycle" },
          { text: "Security model", link: "/security" },
        ],
      },
      {
        text: "Use",
        items: [
          { text: "Getting started (tutorial)", link: "/getting-started" },
          { text: "Configuration", link: "/configuration" },
          { text: "Commands and labels", link: "/commands" },
          { text: "Agent output contract", link: "/agent-output" },
          { text: "Which OS user runs okala", link: "/os-users" },
          { text: "GitHub token", link: "/github-token" },
          { text: "M2 validation checklist", link: "/testing-m2" },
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
    socialLinks: [{ icon: "github", link: "https://github.com/mikamboo/okala" }],
    editLink: {
      pattern: ({ filePath }) =>
        `https://github.com/mikamboo/okala/edit/main/docs/${filePath === "index.md" ? "README.md" : filePath}`,
      text: "Edit this page on GitHub",
    },
    search: { provider: "local" },
    outline: "deep",
  },
});
