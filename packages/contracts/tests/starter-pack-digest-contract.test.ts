import { describe, expect, it } from "vitest";
import { operations } from "../src/wave2-runtime";

const VALID_DIGEST = "a".repeat(64);

describe("importSkillStarterPack.in expectedPackDigest contract (#7213)", () => {
  const base = {
    packId: "standard-web",
    packVersion: "1.0.0",
    idempotencyKey: "import-key-1",
  };

  it("allows omitting expectedPackDigest for backward compatibility", () => {
    expect(operations.importSkillStarterPack.in.safeParse(base).success).toBe(true);
  });

  it("accepts a 64-char lowercase hex SHA-256 expectedPackDigest", () => {
    const parsed = operations.importSkillStarterPack.in.safeParse({
      ...base,
      expectedPackDigest: VALID_DIGEST,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.expectedPackDigest).toBe(VALID_DIGEST);
    }
  });

  it("rejects malformed expectedPackDigest values", () => {
    for (const bad of ["A".repeat(64), "a".repeat(63), "a".repeat(65), "g".repeat(64), ""]) {
      expect(
        operations.importSkillStarterPack.in.safeParse({
          ...base,
          expectedPackDigest: bad,
        }).success,
      ).toBe(false);
    }
  });

  it("keeps importAgentStarterPack.in strict without expectedPackDigest", () => {
    expect(
      operations.importAgentStarterPack.in.safeParse({
        ...base,
        expectedPackDigest: VALID_DIGEST,
      }).success,
    ).toBe(false);
  });
});
