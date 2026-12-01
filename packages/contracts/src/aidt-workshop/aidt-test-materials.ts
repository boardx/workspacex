import { z } from "zod";
import type { AidtTestGroup } from "./aidt-test-groups";
import type { AidtUiStageDraft } from "./types";

const text = z.string().trim().min(1).max(600);
const TestMaterials = z.object({
  schemaVersion: z.literal(1), stage5Revision: z.number().int().positive(), designId: text,
  versionId: text, goal: text, task: text, questions: text, observation: text,
}).strict();
export type AidtTestMaterials = z.infer<typeof TestMaterials>;
export const aidtTestMaterialsKey = (id: string) => "testMaterials:" + id;

export function readAidtTestMaterials(draft: Pick<AidtUiStageDraft, "fields">, group: AidtTestGroup) {
  const raw = draft.fields[aidtTestMaterialsKey(group.id)];
  if (!raw) return null;
  try {
    const record = TestMaterials.parse(JSON.parse(raw));
    return record.designId === group.designId && record.versionId === group.versionId && record.stage5Revision === group.stage5Revision ? record : null;
  } catch { return null; }
}

export function hasAidtTestMaterials(draft: Pick<AidtUiStageDraft, "fields">, group: AidtTestGroup, goal: string) {
  return Boolean(goal.trim() && readAidtTestMaterials(draft, group)?.goal === goal.trim());
}
