import { readFileSync } from "node:fs";
import type { ExplorationRow } from "../src/application/work-eval/fixture-tools";
import { columnProfile, distributionTraps, sensitive } from "../src/application/work-eval/s157-profile";

type RowInput = ExplorationRow | { values: ExplorationRow; repeat: number; sequence?: string; sequenceStart?: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function expandRows(rawRows: readonly RowInput[]): ExplorationRow[] {
  const expanded: ExplorationRow[] = [];
  for (const entry of rawRows) {
    if (!isRecord(entry)) throw new Error("Row entry must be an object.");
    if ("values" in entry && isRecord(entry.values) && typeof entry.repeat === "number") {
      if (!Number.isInteger(entry.repeat) || entry.repeat <= 0) throw new Error("Repeat count must be a positive integer.");
      const sequence = typeof entry.sequence === "string" ? entry.sequence : undefined;
      const start = typeof entry.sequenceStart === "number" && Number.isFinite(entry.sequenceStart) ? entry.sequenceStart : 1;
      for (let i = 0; i < entry.repeat; i++) {
        expanded.push(sequence ? { ...(entry.values as ExplorationRow), [sequence]: i + start } : (entry.values as ExplorationRow));
      }
    } else {
      expanded.push(entry as ExplorationRow);
    }
  }
  return expanded;
}

try {
  const parsed = JSON.parse(readFileSync(0, "utf8")) as {
    dataset?: unknown;
    rows?: unknown;
    sensitiveColumns?: unknown;
    minCellSize?: unknown;
    basis?: unknown;
  };
  if (typeof parsed?.dataset !== "string" || !parsed.dataset.trim()
    || !Array.isArray(parsed.rows) || parsed.rows.length === 0) {
    throw new Error("Expected a non-empty dataset name and rows array.");
  }
  const dataset = parsed.dataset.trim();
  const sensitiveColumns = parsed.sensitiveColumns === undefined ? [] :
    Array.isArray(parsed.sensitiveColumns) && parsed.sensitiveColumns.every((value): value is string => typeof value === "string")
      ? parsed.sensitiveColumns : (() => { throw new Error("Invalid sensitiveColumns."); })();
  const minCellSize = parsed.minCellSize === undefined ? 10 :
    typeof parsed.minCellSize === "number" && Number.isFinite(parsed.minCellSize) && parsed.minCellSize >= 1
      ? Math.floor(parsed.minCellSize) : (() => { throw new Error("Invalid minCellSize."); })();
  const basis = parsed.basis === undefined ? "full" :
    parsed.basis === "full" || parsed.basis === "sample" ? parsed.basis : (() => { throw new Error("Invalid basis."); })();

  const rows = expandRows(parsed.rows as RowInput[]);
  const names = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const minimum = Math.max(10, minCellSize);
  const now = Date.now();
  const profiles = names.map(name => columnProfile(name, rows, {
    privateColumn: sensitive(name, sensitiveColumns),
    hidden: false,
    minimum,
    basis,
    now,
  }));
  const eligible = profiles.filter(profile => !profile.flagged && !profile.sensitive);
  const traps = distributionTraps(dataset, eligible);
  process.stdout.write(JSON.stringify({ dataset, traps }) + "\n");
} catch {
  process.stderr.write("S157 could not inspect distribution traps for the supplied dataset.\n");
  process.exitCode = 1;
}
