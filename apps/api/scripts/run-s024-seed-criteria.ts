import { readFileSync } from "node:fs";
import type { FixtureDocument } from "../src/application/work-eval/fixture-tools";
import { deriveSeedCriteria, type ProspectIcp } from "../src/application/work-eval/s024-seed-criteria";

try {
  const input = JSON.parse(readFileSync(0, "utf8")) as {
    icp: ProspectIcp;
    seedCustomerRefs: string[];
    documents: FixtureDocument[];
    now: string;
  };
  if (!Array.isArray(input.icp?.criteria) || !Array.isArray(input.seedCustomerRefs)
    || !Array.isArray(input.documents) || !Number.isFinite(Date.parse(input.now))) throw new Error("Invalid seed input.");
  const documents = new Map(input.documents.map(document => [document.sourceId, document] as const));
  if (documents.size !== input.documents.length) throw new Error("Duplicate seed evidence.");
  const criteria = deriveSeedCriteria(input.icp, input.seedCustomerRefs, ref => documents.get(ref), input.now, true);
  const result = criteria === undefined
    ? { error: { code: "SOURCE_DENIED", detail: "At least one ICP or seed source could not be verified." } }
    : { criteria };
  process.stdout.write(JSON.stringify(result) + "\n");
} catch {
  process.stderr.write("S024 could not read valid seed evidence.\n");
  process.exitCode = 1;
}
