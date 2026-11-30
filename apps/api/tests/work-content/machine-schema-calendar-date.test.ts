import { describe, expect, it } from "vitest";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";

describe("strict Gregorian calendar dates in Work Skill machine schemas", () => {
  const compiler = newWorkSkillSchemaValidator();
  const check = compiler.compile({ type: "string", format: "date" });

  it.each(["0000-02-29", "0001-01-01", "2000-02-29", "2024-02-29", "2026-04-30", "9999-12-31"])(
    "accepts exact leap or boundary date %j", value => expect(check(value)).toBe(true),
  );

  it.each(["1900-02-29", "2025-02-29", "2026-04-31", "2026-00-15", "2026-01-00", "2026-13-01",
    "2026-2-01", "2026-02-1", "10000-01-01", "2026-02-01\n", " 2026-02-01", "2026-02-01T00:00:00Z",
    "2026-02-01+01:00", "2026/02/01", 20260201, null])(
    "refuses invalid or ambiguous value %j", value => expect(check(value)).toBe(false),
  );

  it("keeps unrelated unsupported formats and keywords strict", () => {
    expect(() => compiler.compile({ type: "string", format: "unknown-calendar-format" })).toThrow(/unknown format/);
    expect(() => compiler.compile({ type: "string", format: "date", summary: "not a JSON Schema keyword" })).toThrow(/unknown keyword/);
    const datetime = compiler.compile({ type: "string", format: "date-time" });
    expect(datetime("2026-02-01T00:00:00Z")).toBe(true);
    expect(datetime("2026-02-01")).toBe(false);
  });

  it("applies date validation inside nested nullable date fields", () => {
    const nested = compiler.compile({
      type: "object",
      properties: { due: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] } },
      required: ["due"],
      additionalProperties: false,
    });
    expect(nested({ due: "2024-02-29" })).toBe(true);
    expect(nested({ due: null })).toBe(true);
    expect(nested({ due: "2025-02-29" })).toBe(false);
  });
});
