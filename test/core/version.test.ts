import { expect, it } from "vitest";
import { formatVersion, nextVersions, parseVersion } from "../../src/core/version.js";

it("reads a release number and nothing else", () => {
  expect(parseVersion("0.12.3")).toEqual({ major: 0, minor: 12, patch: 3 });
  for (const text of ["", "1.2", "v1.2.3", "1.2.3-beta.1", "01.2.3", "1.2.3\n", " 1.2.3"]) expect(parseVersion(text), text).toBeNull();
});

it("gives the numbers that can follow", () => {
  expect(nextVersions({ major: 0, minor: 1, patch: 4 }).map(formatVersion)).toEqual(["0.1.5", "0.2.0", "1.0.0"]);
});
