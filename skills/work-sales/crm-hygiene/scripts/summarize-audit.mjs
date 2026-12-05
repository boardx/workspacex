import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function summarizeAudit({ records, findings }) {
  if (!Array.isArray(records) || !Array.isArray(findings)) {
    throw new TypeError("An audit requires records and findings.");
  }

  const audited = new Map();
  for (const { sourceRecordRef, ownerId } of records) {
    if (typeof sourceRecordRef !== "string" || !sourceRecordRef || typeof ownerId !== "string" || audited.has(sourceRecordRef)) {
      throw new TypeError("Each audited record requires a unique reference and an owner ID.");
    }
    audited.set(sourceRecordRef, { ownerId, findings: [] });
  }

  const byRule = Object.create(null);
  for (const { sourceRecordRef, rule, severity } of findings) {
    const record = audited.get(sourceRecordRef);
    if (!record || typeof rule !== "string" || !rule || !["critical", "attention", "info"].includes(severity)) {
      throw new TypeError("Every finding requires an audited record, rule and valid severity.");
    }
    record.findings.push({ rule, severity });
    byRule[rule] = (byRule[rule] ?? 0) + 1;
  }

  const summary = { critical: 0, attention: 0, clean: 0, byRule, byOwner: Object.create(null) };
  const recordVerdicts = Array.from(audited, ([sourceRecordRef, record]) => {
    let verdict = "usable";
    if (record.findings.some(row => row.severity === "critical")) {
      verdict = "quarantine";
      summary.critical++;
    } else if (record.findings.some(row => row.severity === "attention")) {
      verdict = "usable-with-caveats";
      summary.attention++;
    } else {
      summary.clean++;
    }

    if (record.findings.length) summary.byOwner[record.ownerId] = (summary.byOwner[record.ownerId] ?? 0) + 1;
    const ruleIds = [...new Set(record.findings.map(row => row.rule))].sort();
    return { sourceRecordRef, verdict, ruleIds };
  });

  return { recordsAudited: audited.size, recordVerdicts, summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(summarizeAudit(input)) + "\n");
}
