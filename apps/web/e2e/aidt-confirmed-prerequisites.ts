import { createHash, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { files } from "@repo/contracts";
import { SharedStage, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { AidtResearchMaterial, aidtResearchContentPath, researchMaterialKey } from "@repo/contracts/aidt-workshop/aidt-research-material-reference";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@repo/contracts/aidt-workshop/aidt-round-completion";

export async function seedAidtConfirmedResearch(page: Page, projectId: string, headers: Record<string, string>) {
  const endpoint = `/__fullstack_api/projects/${projectId}/aidt/stages`;
  const evidenceId = randomUUID();
  const topic = "学生如何在午间点单时比较饮品口味？";
  const note = "合成访谈笔记：午间学生站在食堂点单，先比较两款饮品的口味。";
  const name = `U01-合成访谈-${evidenceId.slice(0, 8)}.txt`;
  const buffer = Buffer.from(note);
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const meta = files.operations.uploadArtifact.in.parse({ projectId, agendaSegmentId: null,
    files: [{ filename: name, sizeBytes: buffer.length, sha256 }], confidential: false,
    visibilityScope: "org-wide", onDuplicate: "use-existing" });
  const uploaded = await page.request.post(`/__fullstack_api/projects/${projectId}/artifacts/upload`, {
    headers, multipart: { meta: JSON.stringify(meta), files: { name, mimeType: "text/plain", buffer } },
  });
  expect(uploaded.status(), await uploaded.text()).toBe(201);
  const { runs } = files.operations.uploadArtifact.out.parse(await uploaded.json());
  expect(runs).toHaveLength(1);
  const { ingestionRunId: runId, artifactId } = runs[0]!;
  const original = await page.request.get(`/__fullstack_api${aidtResearchContentPath({ projectId, runId })}`, { headers });
  expect(original.ok()).toBe(true);
  expect(await original.body()).toEqual(buffer);
  expect(original.headers()["x-content-sha256"]).toBe(sha256);
  expect(original.headers()["x-artifact-id"]).toBe(artifactId);
  const source = AidtResearchMaterial.parse({ projectId, runId, artifactId, name, sha256, bytes: buffer.length,
    versionId: original.headers()["x-artifact-version-id"], mime: original.headers()["content-type"]?.split(";")[0] });
  const sourceKey = `interviewMaterial:${evidenceId}:${source.artifactId}`;

  async function saveConfirmed(stageId: number, draft: SharedStageValue["content"]["draft"], prior?: SharedStageValue) {
    const sourceStageRevisions = prior ? [{ stageId: prior.stageId, revision: prior.revision }] : [];
    const digest = await aidtRoundDigest(aidtRoundPayload(projectId, stageId, draft, sourceStageRevisions));
    const saved = await page.request.put(`${endpoint}/${stageId}`, {
      headers, data: { operationId: randomUUID(), expectedRevision: 0, sourceStageRevisions,
        content: { schemaVersion: 1, draft: { ...draft, fields: { ...draft.fields, roundCompletion: aidtRoundConfirmation(projectId, stageId, digest) } } } },
    });
    expect(saved.status(), await saved.text()).toBe(200);
    const stage = SharedStage.parse((await saved.json()).stage);
    expect(stage.sourceStageRevisions).toEqual(sourceStageRevisions);
    return stage;
  }

  const problem = await saveConfirmed(1, { fields: { rewrittenTheme: topic }, ideas: [], selectedIdeaId: "" });
  const interview = await saveConfirmed(2, {
    fields: {
      interviewObject: "午间学生",
      [`interviewConfirmed:${evidenceId}`]: "true",
      [sourceKey]: JSON.stringify(source),
      [researchMaterialKey("source", evidenceId)]: JSON.stringify(source),
      [`interviewTranscript:${evidenceId}`]: JSON.stringify({ sourceKey, text: note, locator: "第 1 行", checked: true }),
      [`interviewRecord:${evidenceId}`]: JSON.stringify({
        version: 1, id: evidenceId, code: "U01", displayName: "午间学生",
        topic, topicRevision: problem.revision, goal: "如何比较口味", original: "如何比较？", adopted: "当时如何判断口味？", guideConfirmed: true,
        consent: { observedAt: new Date().toISOString(), notes: true, audio: false, photos: false },
      }),
    },
    ideas: [], selectedIdeaId: "",
    discoveryCards: [{ id: evidenceId, participantCode: "U01", headlineKind: "student-summary", headline: "难以比较口味", context: "午间点单", quote: "", sourceRef: `${name} · 第 1 行`, photoRef: "" }],
  }, problem);
  return { evidenceId, interview, saveConfirmed };
}
