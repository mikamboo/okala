import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "coverage/**", "node_modules/**", "docs/.vitepress/cache/**", "docs/.vitepress/dist/**",
    // Local folder of Claude Code: its worktrees hold copies of the whole repository.
    ".claude/**",
    // Vue components of the docs site: built by VitePress, outside the TypeScript project (vue is not a direct dependency).
    "docs/.vitepress/theme/**", "test/isolation/**"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    files: ["eslint.config.js", "scripts/**/*.mjs"],
    ...tseslint.configs.disableTypeChecked,
  },
);
