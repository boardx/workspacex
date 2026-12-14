import { describe, expect, it } from "vitest";
import { parseCatalogFile } from "../lib/catalog-file-import";

describe("catalog file import", () => {
  it("reads multiline YAML and preserves Markdown instructions", () => {
    const content = "---\r\nname: brief\r\nrisk_level: L2\r\ndescription: >-\r\n  Write a\r\n  brief\r\n---\r\n# Steps\r\n1. Read the brief\r\n";
    expect(parseCatalogFile("skill", "\uFEFF" + content))
      .toEqual({ kind: "skill", input: { name: "brief", stableName: "brief", description: "Write a brief", content } });
  });
  it("imports portable Agent instructions without embedding an organization", () => {
    expect(parseCatalogFile("agent", '{"name":"Helper","instructions":"Assist"}')).toEqual({
      kind: "agent", input: { name: "Helper", instructions: "Assist", description: "", modelId: null },
    });
  });
  it("rejects incomplete files", () => {
    expect(() => parseCatalogFile("skill", "---\nname: brief\n---\nMissing description")).toThrow();
    expect(() => parseCatalogFile("agent", '{"name":"Helper"}')).toThrow();
  });
});
