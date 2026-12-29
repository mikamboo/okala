import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/core/**", "src/config/**", "src/io/**", "src/github/**", "src/spine/**", "src/ops/**", "src/web/view.ts", "src/web/markdown.ts"],
      thresholds: { lines: 90, functions: 90, branches: 85, statements: 90 },
    },
  },
});
