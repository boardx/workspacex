import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { zodToJsonSchema } from "zod-to-json-schema";
import { DashboardVisualizationInput, DashboardVisualizationOutput } from "@repo/contracts/dashboard-visualization-candidate";
import { parseSkillFrontmatter } from "../src/domain/skill/skill-frontmatter";
import { sha256, verifySkillStarterPack } from "../src/domain/skill/starter-pack";
import { parseWorkSkillManifest } from "../src/domain/skill/work-skill-manifest";

const scriptPath = fileURLToPath(import.meta.url);
const repo = resolve(dirname(scriptPath), "../../..");
const directory = resolve(repo, "skills/data-workflows/data-visualization/versions/1.1.0");
const packId = "data-workflows";
const packVersion = "1.1.0";
const target = resolve(repo, "skills/starter-packs", packId, packVersion + ".json");
const readFile = (path: string, mediaType: string) => {
  const bytes = readFileSync(resolve(directory, path));
  return { path, mediaType, digest: sha256(bytes), contentBase64: bytes.toString("base64") };
};

function buildCandidate() {
  const legacy = verifySkillStarterPack(JSON.parse(readFileSync(resolve(repo,
    "skills/starter-packs/data-workflows/1.0.0.json"), "utf8")), { packId, packVersion: "1.0.0" });
  const markdown = readFileSync(resolve(directory, "SKILL.md"), "utf8");
  const skill = parseSkillFrontmatter(markdown);
  const work = parseWorkSkillManifest("SKILL.md", markdown);
  if (work.kind !== "valid") throw Error("S164 metadata invalid");
  const skills = legacy.skills.map(entry => entry.stableName === skill.stableName ? {
    ...entry,
    semanticVersion: skill.semanticVersion,
    manifest: { ...entry.manifest, capabilityId: skill.capabilityId, work: work.manifest },
    files: [readFile("SKILL.md", "text/markdown"), ...entry.files.filter(file => file.path !== "SKILL.md"),
      readFile("scripts/dashboard-spec.cjs", "application/octet-stream")],
  } : entry);
  const unsigned = { schemaVersion: 1, packId, packVersion, skills };
  const candidate = { ...unsigned, packDigest: sha256(JSON.stringify(unsigned)) };
  return verifySkillStarterPack(candidate, { packId, packVersion });
}

if (process.argv.includes("--write-contract")) {
  const work = {
    stableId: "S164", evalSuiteId: "S164", domain: "Data", riskClass: "low",
    dependencies: { required: [], optional: [] },
    provenance: [{
      repo: "boardx/workspacex", path: "requirements/work-stack-v2/skills/S164-data-visualization.md",
      commit: "ddddbec4292648eb90b1cd23d514e73290a29b05", license: "Apache-2.0", strategy: "original", copied: false,
    }],
    locales: ["zh-CN", "en-US"], jurisdictions: ["CN", "US"],
    inputSchema: zodToJsonSchema(DashboardVisualizationInput, { $refStrategy: "none" }),
    outputSchema: zodToJsonSchema(DashboardVisualizationOutput, { $refStrategy: "none" }),
  };
  const frontmatter = { name: "data-visualization", version: packVersion, capability_id: "WX-S020", metadata: { work } };
  const instructions = [
    "# Dashboard trend specification",
    "Call dashboardSpec from scripts/dashboard-spec.cjs only for a bounded trend in dashboard spec mode.",
    "Preserve values and gaps; show recorded units, time window and caveats. This version provides specification-only candidate evidence.",
    "The legacy offline rendering contract and provenance remain under references/runtime.md and PROVENANCE.json.",
  ].join("\n\n");
  writeFileSync(resolve(directory, "SKILL.md"), "---\n" + stringify(frontmatter) + "---\n\n" + instructions + "\n");
} else {
  const serialized = JSON.stringify(buildCandidate(), null, 2) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync(target, "utf8") !== serialized) throw Error("S164 candidate pack is stale");
    console.log("data-workflows 1.1.0 bytes match candidate sources");
  } else writeFileSync(target, serialized);
}
