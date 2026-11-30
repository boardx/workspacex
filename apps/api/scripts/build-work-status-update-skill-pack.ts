import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { stringify } from "yaml";
import { StatusUpdateCandidateInput, StatusUpdateCandidateOutput } from "@repo/contracts/status-update-candidate";
import { buildWorkContentPack, runWorkContentPackCli, type WorkContentPackSpec } from "./work-content-pack";

const scriptPath = fileURLToPath(import.meta.url);
const spec: WorkContentPackSpec = {
  root: resolve(dirname(scriptPath), "../../../skills/work-status-update"),
  packId: "work-status-update",
  packVersion: "0.1.0",
  expectedStableIds: ["S007"],
  passSections: ["## 第一阶段"],
};

export const buildStatusUpdateCandidate = () => buildWorkContentPack(spec);

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--write-contract")) {
    const work = {
      stableId: "S007",
      evalSuiteId: "S007",
      domain: "Shared",
      riskClass: "low",
      dependencies: { required: [], optional: [] },
      provenance: [{
        repo: "boardx/workspacex",
        path: "requirements/work-stack-v2/skills/S007-status-update.md",
        commit: "03010d014b3c5cca10de64e003c46071659ea609",
        license: "Apache-2.0",
        strategy: "original",
        copied: false,
      }],
      locales: ["en-US"],
      jurisdictions: ["CN", "US"],
      inputSchema: zodToJsonSchema(StatusUpdateCandidateInput, { $refStrategy: "none" }),
      outputSchema: zodToJsonSchema(StatusUpdateCandidateOutput, { $refStrategy: "none" }),
    };
    const manifest = { name: "status-update", version: "1.0.1", capability_id: "WX-WORK-S007", metadata: { work } };
    const instructions = [
      "# S007 synthetic action-item status candidate",
      "Validate input against the declared schema, then call statusUpdate(request) from scripts/status.cjs.",
      "Apply SR-A0 through SR-A8 to a synthetic action-item snapshot. Date inputs are UTC calendar days with explicit holidays and Saturday/Sunday excluded.",
      "Return the first matching rule and retain the supplied evidence reference. Input facts are not authoritative or permission-checked. Project, approval, cross-source evidence and publication remain pending.",
    ].join("\n\n");
    writeFileSync(resolve(spec.root, "status-update/SKILL.md"), "---\n" + stringify(manifest) + "---\n\n" + instructions + "\n");
  } else {
    runWorkContentPackCli(spec);
  }
}
