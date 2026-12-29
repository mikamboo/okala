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

/** To print with its status as the kind of message. */
export const render = ({ name, detail, fix }: Finding): string => `**${name}**: ${detail}${fix === undefined ? "" : `\n    → ${fix}`}`;

const count = (n: number, one: string): string => `${String(n)} ${one}${n === 1 ? "" : "s"}`;

/** The last line of `okala doctor`. */
export function summary(findings: readonly Finding[]): { readonly text: string; readonly kind: "done" | "warn" | "fail" } {
  const having = (status: Finding["status"]): number => findings.filter((finding) => finding.status === status).length;
  const [failed, warned] = [having("fail"), having("warn")];
  const passed = `${count(having("ok"), "check")} passed`;
  if (failed > 0) return { text: `${count(failed, "problem")} to fix${warned === 0 ? "" : `, ${count(warned, "warning")}`}; ${passed}. The → under each one says how.`, kind: "fail" };
  if (warned > 0) return { text: `okala can work, with ${count(warned, "warning")}; ${passed}.`, kind: "warn" };
  return { text: `Everything is in order: ${passed}.`, kind: "done" };
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
