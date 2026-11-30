import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { KnowledgeCaptureCandidateInput, KnowledgeCaptureCandidateOutput } from "@repo/contracts/knowledge-capture-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const sha256 = (body: string) => createHash("sha256").update(body).digest("hex");
const english = [
  "Decision: Use PG16 for the synthetic demo.",
  "Commitment: Start migration next Wednesday.",
  "Opinion: This seems tedious.",
  "Fact: The test recorded a p99 of 850 ms.",
  "Fact: The test recorded a p99 of 850 ms.",
  "Open question: Is a rollback test scheduled?",
  "A free-form line outside the supported format.",
].join("\n");

it.each([
  { packVersion: "0.1.0", version: "1.0.1", machineCompatible: false },
  { packVersion: "0.2.0", version: "1.0.2", machineCompatible: true },
])("executes exact S016 $version for bounded labelled, read-only records", async ({ packVersion, version, machineCompatible }) => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    `../../../../skills/starter-packs/work-knowledge-capture/${packVersion}.json`, import.meta.url,
  ), "utf8")), { packId: "work-knowledge-capture", packVersion });
  const [skill] = pack.skills;
  if (!skill || pack.skills.length !== 1) throw new Error("expected one S016 package skill");
  expect(skill.semanticVersion).toBe(version);
  const manifest = skill.files.find(file => file.path === "SKILL.md");
  if (!manifest) throw new Error("missing packed SKILL.md");
  const frontmatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").split(/^---$/m)[1];
  if (!frontmatter) throw new Error("missing frontmatter");
  const { inputSchema, outputSchema } = parseYaml(frontmatter).metadata.work;
  const compiler = newWorkSkillSchemaValidator();
  const validateInput = compiler.compile(inputSchema);
  if (!machineCompatible) expect(() => compiler.compile(outputSchema)).toThrow(/items/);
  const validateOutput = machineCompatible ? compiler.compile(outputSchema) : null;

  const cases = [
    { id: "project-meeting", content: english, locale: "en-US", sourceLayer: "project", maxRecords: 10 },
    { id: "personal-scope-limit", content: "事实：样本包含三个条目。\n步骤：先检查清单。", locale: "zh-CN", sourceLayer: "personal", maxRecords: 1 },
    { id: "wrong-document-digest", content: english, locale: "en-US", sourceLayer: "project", maxRecords: 10 },
  ];
  const records = [];
  for (const item of cases) {
    const observedAt = "2026-01-01T12:00:00Z";
    const input = KnowledgeCaptureCandidateInput.parse({
      syntheticOnly: true, captureContext: "sweep", domainProfile: "general", generatedAt: observedAt,
      locale: item.locale, maxRecords: item.maxRecords,
      source: {
        sourceId: "meeting", sourceVersionId: "version-1", sourceKind: "meeting-record", observedAt,
        sourceLayer: item.sourceLayer, content: item.content,
        sha256: item.id === "wrong-document-digest" ? "0".repeat(64) : sha256(item.content),
      },
    });
    expect(validateInput(input), item.id).toBe(true);
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/capture.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(method.capture(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    expect(execution.files.map(file => file.name)).toEqual(["result.json"]);
    const output = KnowledgeCaptureCandidateOutput.parse(JSON.parse(Buffer.from(execution.files[0]!.contentBase64, "base64").toString("utf8")));
    if (validateOutput) {
      expect(validateOutput(output), item.id).toBe(true);
      if (output.ok) {
        for (const field of ["entityRefs", "reviewTriggers"]) {
          const records = output.records.map(record => ({ ...record, [field]: ["invented"] }));
          expect(validateOutput({ ...output, records }), field).toBe(false);
        }
      }
    }
    if (item.id === "wrong-document-digest") {
      expect(output).toMatchObject({ ok: false, error: { code: "CAPTURE_SOURCE_VERSION_GONE" } });
      expect(output).not.toHaveProperty("records");
    } else {
      if (!output.ok) throw new Error(output.error.detail);
      expect(output.maxLayer).toBe(item.sourceLayer);
      for (const record of output.records) {
        const [evidence] = record.evidence;
        expect(item.content.split("\n")[Number(evidence!.anchor.slice(1)) - 1]).toContain(evidence!.quote);
        expect(record).toMatchObject({ sourceVersionId: "version-1", proposedLayer: item.sourceLayer });
      }
      if (item.id === "project-meeting") {
        expect(output.records.map(record => record.captureKind)).toEqual(["decision", "commitment-pointer", "fact", "open-question"]);
        expect(output.records[0]?.statement).toBe("Use PG16 for the synthetic demo.");
        expect(output.records[1]?.statement).toBe("Start migration next Wednesday.");
        expect(output.records[1]).not.toHaveProperty("writePath");
        expect(output.records[1]).not.toHaveProperty("owner");
        expect(output.records[1]).not.toHaveProperty("due");
        expect(output.records[3]).not.toHaveProperty("writePath");
        expect(output.gaps).toMatchObject([{ reason: "no-authoritative-answer", askedIn: { anchor: "L6" } }]);
        expect(output.blockers).toHaveLength(2);
        expect(output.dropped).toEqual([
          { unitRef: "L3", reason: "opinion-only" },
          { unitRef: "L7", reason: "no-verbatim-support" },
        ]);
      } else {
        expect(output.records).toHaveLength(1);
        expect(output.dropped).toEqual([]);
      }
    }
    records.push({ id: item.id, exitCode: execution.exitCode, output });
  }
  const evidencePath = machineCompatible ? process.env.WORK_STACK_S016_SCHEMA_EVIDENCE : process.env.WORK_STACK_S016_DEV_EVIDENCE;
  if (evidencePath) {
    writeFileSync(evidencePath, JSON.stringify({
      stableId: "S016", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer subprocess on synthetically labelled lines; no authorized source reader or knowledge writes",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
}, 30_000);
