import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { factoryLabels } from "../../src/core/labels.js";

describe("factoryLabels", () => {
  it("is exactly the list in docs/commands.md", () => {
    const doc = readFileSync(new URL("../../docs/commands.md", import.meta.url), "utf8");
    const table = doc.slice(doc.indexOf("## Labels"), doc.indexOf("Label names follow"));
    const documented = [...table.matchAll(/`([a-z][\w:/-]+)`/g)].map((m) => m[1] ?? "").filter((name) => !name.startsWith("/"));
    expect(factoryLabels("okala").map((l) => l.name).sort()).toEqual(documented.sort());
  });

  it("uses the configured queue label, and what GitHub accepts", () => {
    const labels = factoryLabels("agents");
    expect(labels[0]?.name).toBe("agents");
    expect(labels.some((l) => l.name === "okala")).toBe(false);
    for (const label of labels) {
      expect(label.color, label.name).toMatch(/^[0-9a-f]{6}$/);
      expect(label.description.length, label.name).toBeLessThanOrEqual(100);
    }
  });
});
