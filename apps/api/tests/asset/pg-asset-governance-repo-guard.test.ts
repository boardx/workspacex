/**
 * TD-012 (#8248): mechanical guard for the four `lint-permission-paths` allowlist entries
 * covering the PostgreSQL-backed asset governance adapters:
 *   - `src/infrastructure/asset/pg-asset-governance-repository.ts`
 *   - `src/infrastructure/asset/pg-review-clock-repository.ts`
 *   - `src/infrastructure/asset/pg-asset-owner-status.ts`
 *   - `src/infrastructure/asset/pg-asset-gate-status.ts`
 *
 * If this test is ever deleted, remove the four corresponding allowlist entries from
 * `apps/api/scripts/lint-permission-paths.mjs`.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ADAPTERS: readonly {
  readonly file: string;
  readonly allowedTables: ReadonlySet<string>;
}[] = [
  {
    file: "src/infrastructure/asset/pg-asset-governance-repository.ts",
    allowedTables: new Set(["asset_governance"]),
  },
  {
    file: "src/infrastructure/asset/pg-review-clock-repository.ts",
    allowedTables: new Set(["asset_review_clocks"]),
  },
  {
    file: "src/infrastructure/asset/pg-asset-owner-status.ts",
    allowedTables: new Set(["org_memberships"]),
  },
  {
    file: "src/infrastructure/asset/pg-asset-gate-status.ts",
    allowedTables: new Set(["asset_gate_verdicts"]),
  },
];

const API_ROOT = join(__dirname, "..", "..");
const INTERFACE_ROOT = join(API_ROOT, "src", "interface");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
}

function tablesNamedIn(source: string): Set<string> {
  const found = new Set<string>();
  const code = stripComments(source);
  const re = /\b(?:FROM|JOIN|INTO|(?<!DO\s)UPDATE)\s+([a-z_][a-z0-9_]*)/gi;
  for (const match of code.matchAll(re)) {
    const name = match[1];
    if (name !== undefined) found.add(name.toLowerCase());
  }
  return found;
}

function tsFilesUnder(root: string): string[] {
  const files: string[] = [];
  (function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) files.push(p);
    }
  })(root);
  return files;
}

describe("TD-012 (#8248): PG asset governance adapter permission-path guard", () => {
  it.each(ADAPTERS)("$file only queries its allowed tenant table and uses withTenant exclusively", ({ file, allowedTables }) => {
    const source = readFileSync(join(API_ROOT, file), "utf8");
    const named = tablesNamedIn(source);
    const unexpected = [...named].filter((table) => !allowedTables.has(table));

    expect(named.size).toBeGreaterThan(0);
    expect(unexpected).toEqual([]);
    expect(source).toContain("withTenant");
    expect(source).not.toContain("withoutTenant");
  });

  it("no interface-layer file imports the four PG asset governance adapters directly", () => {
    const interfaceFiles = tsFilesUnder(INTERFACE_ROOT);
    const forbiddenImports = [
      "pg-asset-governance-repository",
      "pg-review-clock-repository",
      "pg-asset-owner-status",
      "pg-asset-gate-status",
    ];
    const offenders: string[] = [];

    for (const file of interfaceFiles) {
      const source = readFileSync(file, "utf8");
      if (forbiddenImports.some((name) => source.includes(name))) {
        offenders.push(file);
      }
    }

    expect(offenders).toEqual([]);
  });
});
