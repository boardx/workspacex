import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const dimensions = ["evidenceStrength", "breadth", "severity", "outcomeLink"];
const levels = ["unknown", "low", "medium", "high"];
const links = ["unproven", "indirect", "direct"];

export function compareSiblings({ parentId, opportunities }) {
  if (typeof parentId !== "string" || !parentId || !Array.isArray(opportunities)) {
    throw new TypeError("A parent ID and its opportunities are required.");
  }
  const seen = new Set();
  const rows = [];
  for (const row of opportunities) {
    if (row.parentId !== parentId || typeof row.oppId !== "string" || !row.oppId || seen.has(row.oppId)) {
      throw new TypeError("Comparison requires unique sibling IDs under the same parent.");
    }
    seen.add(row.oppId);
    if (row.retired || !row.assessment) continue;
    const { evidenceStrength, breadth, severity, outcomeLink } = row.assessment;
    const values = {
      evidenceStrength: levels.indexOf(evidenceStrength),
      breadth: levels.indexOf(breadth?.level),
      severity: levels.indexOf(severity),
      outcomeLink: links.indexOf(outcomeLink),
    };
    if (Object.values(values).some(value => value < 0)) throw new TypeError("Each assessed opportunity requires four valid dimensions.");
    rows.push({ id: row.oppId, values });
  }

  const dominance = [];
  const tradeoffs = [];
  for (const [index, a] of rows.entries()) {
    for (const b of rows.slice(index + 1)) {
      const aAhead = dimensions.filter(key => a.values[key] > b.values[key]);
      const bAhead = dimensions.filter(key => b.values[key] > a.values[key]);
      if (aAhead.length && !bAhead.length) dominance.push({ winner: a.id, loser: b.id, strictOn: aAhead });
      else if (bAhead.length && !aAhead.length) dominance.push({ winner: b.id, loser: a.id, strictOn: bAhead });
      else tradeoffs.push({ a: a.id, b: b.id, aAhead, bAhead });
    }
  }
  const excluded = new Set(dominance.map(row => row.loser));
  return { parentId, dominance, tradeoffs, frontier: rows.filter(row => !excluded.has(row.id)).map(row => row.id) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(compareSiblings(input)) + "\n");
}
