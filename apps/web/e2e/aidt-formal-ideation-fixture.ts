import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";
import { files } from "@repo/contracts";
import { readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { createAidtBrainstorm, addAidtBrainstormCandidates, confirmAidtBrainstormSelection, aidtBrainstormRoundClassificationDraft, confirmAidtBrainstormClassification, confirmAidtBrainstormCompletion, readAidtConfirmedBrainstormRounds } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { confirmAidtIdeaFromChat } from "@repo/contracts/aidt-workshop/aidt-idea-chat";
import { AIDT_IDEA_CLASSIFICATION_FIELDS, confirmAidtIdeaClassification, setAidtIdeaCategory, setAidtIdeaClassificationReason } from "@repo/contracts/aidt-workshop/aidt-idea-classification";
import { readAidtIdeaHandoff } from "@repo/contracts/aidt-workshop/aidt-idea-handoff";
import { AidtResearchMaterial, aidtResearchContentPath, type AidtResearchMaterialReference } from "@repo/contracts/aidt-workshop/aidt-research-material-reference";
import type { AidtUiStageDraft } from "@repo/contracts/aidt-workshop/types";

export function syntheticReviewedSources(projectId: string, draft: AidtUiStageDraft, source: { id: string; text: string; revision: number }, images: readonly AidtResearchMaterialReference[]) {
  // Helper-prepared formal source data. Original images are uploaded/read back
  // through the API below; this does not claim student UI or model acceptance.
  expect(images).toHaveLength(3);
  const items = [
    { title: "合成来源 · 等候比较卡", description: "用纸卡展示两处队列的预计等候。学生比较后选择队列。" },
    { title: "合成来源 · 领取路线图", description: "用箭头展示领取食品的顺序。学生按图寻找领取位置。" },
    { title: "合成来源 · 课间预约单", description: "用纸质清单记录可领取的时段。学生选择合适时段并登记。" },
  ];
  const brainstormId = "brainstorm-directory-" + randomUUID();
  let reviewed: AidtUiStageDraft = createAidtBrainstorm(draft, { id: brainstormId, title: "合成目录正式来源轮", source, method: "free", count: 3, candidates: [] });
  reviewed = addAidtBrainstormCandidates(reviewed, brainstormId, [{ messageId: "fixture-" + randomUUID(), items }]);
  const sheetIds = readAidtBrainstorm(reviewed.fields, brainstormId)!.candidates;
  const fixtures = sheetIds.map(id => reviewed.ideas.find(idea => idea.id === id)!);
  for (const [index, idea] of fixtures.entries()) {
    const reference = AidtResearchMaterial.parse(images[index]);
    expect(reference.projectId).toBe(projectId);
    reviewed.fields["ideaFile:" + idea.id] = JSON.stringify(reference);
    reviewed = confirmAidtIdeaFromChat(reviewed, idea.id, idea.description);
  }
  const selectedIds = sheetIds.slice(0, 2);
  reviewed = confirmAidtBrainstormSelection(reviewed, brainstormId, selectedIds);
  let classification = aidtBrainstormRoundClassificationDraft(reviewed, brainstormId, sheetIds);
  classification = setAidtIdeaCategory(classification, fixtures[0]!.id, "easy", true);
  classification = setAidtIdeaClassificationReason(classification, fixtures[0]!.id, "合成分类理由：纸卡材料容易准备。");
  classification = confirmAidtIdeaClassification(classification);
  const fields = Object.fromEntries(Object.values(AIDT_IDEA_CLASSIFICATION_FIELDS).map(key => [key, classification.fields[key]!]));
  reviewed = confirmAidtBrainstormClassification(reviewed, brainstormId, sheetIds, fields);
  const completed = confirmAidtBrainstormCompletion(reviewed, brainstormId, sheetIds, projectId);
  expect(completed).not.toBe(reviewed);
  expect(readAidtConfirmedBrainstormRounds(completed, projectId, { sessionId: brainstormId })[0]).toMatchObject({ sheetIds, selectedIds, legacy: false });
  expect(readAidtIdeaHandoff(completed, projectId)).toMatchObject({ hmw: source, sheetIds, selectedIds });
  return { draft: completed, brainstormId, sheetIds, selectedIds, chosenTitle: fixtures[0]!.title };
}

export async function uploadIdeaImage(page: Page, projectId: string, headers: Record<string, string>, name: string) {
  const buffer = await readFile(resolve("e2e/fixtures/aidt-v2", name));
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const meta = files.operations.uploadArtifact.in.parse({ projectId, agendaSegmentId: null,
    files: [{ filename: name, sizeBytes: buffer.length, sha256 }], confidential: false,
    visibilityScope: "org-wide", onDuplicate: "use-existing" });
  const uploaded = await page.request.post("/__fullstack_api/projects/" + projectId + "/artifacts/upload", { headers,
    multipart: { meta: JSON.stringify(meta), files: { name, mimeType: "image/png", buffer } } });
  expect(uploaded.status()).toBe(201);
  const { runs } = files.operations.uploadArtifact.out.parse(await uploaded.json());
  expect(runs).toHaveLength(1);
  const runId = runs[0]!.ingestionRunId;
  const original = await page.request.get("/__fullstack_api" + aidtResearchContentPath({ projectId, runId }), { headers });
  expect(original.ok()).toBe(true);
  expect(await original.body()).toEqual(buffer);
  expect(original.headers()["x-content-sha256"]).toBe(sha256);
  expect(original.headers()["x-artifact-id"]).toBe(runs[0]!.artifactId);
  return AidtResearchMaterial.parse({ projectId, runId, artifactId: runs[0]!.artifactId,
    versionId: original.headers()["x-artifact-version-id"], mime: original.headers()["content-type"]?.split(";")[0],
    name, sha256, bytes: buffer.length });
}
