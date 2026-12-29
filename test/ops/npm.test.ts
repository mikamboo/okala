import { expect, it } from "vitest";
import { latestOnNpm } from "../../src/ops/npm.js";

const answering = (body: string, status = 200): typeof fetch => () => Promise.resolve(new Response(body, { status }));

it("reads the latest release, and rejects any other answer", async () => {
  expect(await latestOnNpm(answering('{"name":"okala","version":"0.2.0"}'))).toBe("0.2.0");
  await expect(latestOnNpm(answering("{}", 404))).rejects.toThrow("npm answers 404");
  await expect(latestOnNpm(answering("<html>"))).rejects.toThrow();
});
