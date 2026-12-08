import { expect, it } from "vitest";
import { researchRequirementText } from "../lib/research-requirement-text";

it("reads BOM-marked Unicode exports in either byte order", () => {
  expect(researchRequirementText(Uint8Array.from([255, 254, 0x34, 0x78]).buffer)).toBe("破");
  expect(researchRequirementText(Uint8Array.from([254, 255, 0x78, 0x34]).buffer)).toBe("破");
});
it("uses textarea line endings and rejects undecodable bytes", () => {
  expect(researchRequirementText(Uint8Array.from([65, 13, 10, 66, 13, 67]).buffer)).toBe("A\nB\nC");
  expect(() => researchRequirementText(Uint8Array.from([0xe9, 0x78]).buffer)).toThrow("research.intake.fileEncoding");
});
