/** One line of `okala doctor`. */
import { z } from "zod";

export const findingSchema = z.object({
  status: z.enum(["ok", "warn", "fail"]),
  name: z.string(),
  detail: z.string(),
  /** What to run or do; expected on anything but `ok`. */
  fix: z.string().optional(),
  /** For a program that reads the findings: it never depends on their wording. */
  id: z.string().optional(),
});
export type Finding = z.infer<typeof findingSchema>;

export const ok = (name: string, detail: string): Finding => ({ status: "ok", name, detail });
export const warn = (name: string, detail: string, fix: string): Finding => ({ status: "warn", name, detail, fix });
export const fail = (name: string, detail: string, fix: string): Finding => ({ status: "fail", name, detail, fix });

export const withId = (id: string, finding: Finding): Finding => ({ ...finding, id });

const SIGN = { ok: "✓", warn: "!", fail: "✗" } as const;

export function render(finding: Finding): string {
  const line = `${SIGN[finding.status]} ${finding.name}: ${finding.detail}`;
  return finding.fix === undefined ? line : `${line}\n    → ${finding.fix}`;
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
