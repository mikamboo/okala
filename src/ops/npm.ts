/** The releases of okala on npm. */
import { z } from "zod";

export const NPM_PACKAGE = "okala";
const LATEST = `https://registry.npmjs.org/${NPM_PACKAGE}/latest`;
const latestSchema = z.object({ version: z.string() });

/** The number of the latest release; rejects when npm does not answer. For `doctor`, which is root and must not run npm. */
export async function latestOnNpm(send: typeof fetch = fetch): Promise<string> {
  const response = await send(LATEST, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`npm answers ${String(response.status)}`);
  return latestSchema.parse(await response.json()).version;
}
