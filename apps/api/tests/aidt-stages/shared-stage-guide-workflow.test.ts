import { randomUUID } from "node:crypto";
import { describe, it, expect } from "vitest";
import { type SharedStageValue } from "@repo/contracts/aidt-stages";
import { AIDT_GUIDE_FIELDS, type AidtGuideStage, type AidtGuideCommand } from "@repo/contracts/aidt-workshop/guide";
import { AIDT_GUIDED_BRAINSTORM_METHOD, readAidtBrainstorm, type AidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { createAidtBrainstorm } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { emptyGuideDraft, guideConfig, applyGuideField } from "../../src/application/aidt-stages/guide-artifacts";
import { confirmedScopes } from "../../src/application/aidt-stages/guide-enrollment";
import { applyGuideBrainstorm } from "../../src/application/aidt-stages/guide-brainstorm";
import type { GuideRecord } from "../../src/application/aidt-stages/guide-workflow";
import { runAidtGuide } from "../../src/application/aidt-stages/save-workflow";

const ninePanels = Array.from({ length: 9 }, (_, index) => `${index + 1}. 午休找餐位的第 ${index + 1} 个场景`).join("\n");
describe("configured workshop graphs", () => {
  it("can fingerprint the explicit no-surprise native confirmation without optional narratives",async () => {
    const stage: SharedStageValue = { projectId:"p",stageId:3,revision:1,sourceStageRevisions:[],updatedAt:new Date().toISOString(),updatedBy:"student",
      content:{schemaVersion:1,draft:{ideas:[],selectedIdeaId:"",fields:{definitionPrimaryEntity:"true",surpriseConfirmed:"true",surpriseStatus:"none"}}} };
    expect((await confirmedScopes(stage,{})).get("primary-surprise")).toContain("none");
  });
  it.each([1,2,3,4,5,6,7] as AidtGuideStage[])("waits for a field-specific confirmation throughout stage %s", async stageId => {
    let record: GuideRecord = { revision: 0, sourceKey: "[]", confirmed: {}, proposal: null };
    const run = (command?: AidtGuideCommand) => runAidtGuide({ stageId, config: confirmed => guideConfig(stageId, null, undefined, confirmed), record, artifactRevision: 9, command });
    let { view } = await run();
    const collected: string[] = [];
    while (view.currentField) {
      const field = view.currentField, value = field.id === "prototypeType" ? "九宫格故事板" : field.id === "storyboard" ? ninePanels : "学生提供的" + field.label;
      const proposed = await run({ action: "propose", fieldId: field.id, value, expectedRevision: record.revision, operationId: randomUUID() });
      record = proposed.record;
      expect(proposed.view.phase).toBe("reviewing");
      expect((await run()).view.proposal).toEqual({ fieldId: field.id, value });
      expect(record.confirmed[field.id]).toBeUndefined();
      const confirmed = await run({ action: "confirm", fieldId: field.id, expectedRevision: record.revision, operationId: randomUUID() });
      record = confirmed.record;
      view = confirmed.view;
      collected.push(field.id);
      expect(record.confirmed[field.id]).toBe(value);
    }
    expect(view.phase).toBe("ready");
    expect(collected.length).toBeGreaterThan(2);
    if (stageId === 5) expect(collected).toContain("storyboard");
    expect(collected[0]).toBe(AIDT_GUIDE_FIELDS[stageId][0]!.id);
  });
  it("requires nine nonempty storyboard panels in reading order on proposal and confirmation", async () => {
    const stageId = 5, confirmed = { purpose: "给学生看", visualBrief: "展示场景变化", prototypeType: "九宫格故事板" };
    const empty: GuideRecord = { revision: 3, sourceKey: "[]", confirmed, proposal: null };
    const run = (record: GuideRecord, command?: AidtGuideCommand) => runAidtGuide({ stageId, record, command, artifactRevision: 9, config: values => guideConfig(stageId, null, undefined, values) });
    const propose = (value: string) => ({ operationId: randomUUID(), action: "propose" as const, expectedRevision: 3, fieldId: "storyboard", value });
    const approve = { operationId: randomUUID(), action: "confirm" as const, expectedRevision: 4, fieldId: "storyboard" };
    for (const invalid of ["一张图概括整个故事", Array.from({ length: 9 }, (_, i) => i + 1).join("\n"), ninePanels.replace("8. ", "7. "), ninePanels.replace(/9\. .+$/u, "9.")]) {
      await expect(run(empty, propose(invalid))).rejects.toThrow();
      await expect(run({ ...empty, revision: 4, proposal: { value: invalid, fieldId: "storyboard", artifactRevision: 9 } }, approve)).rejects.toThrow();
    }
    for (const value of [ninePanels, ninePanels.replace(/^\d+\. /gmu, "")]) {
      const proposed = await run(empty, propose(value));
      const result = await run(proposed.record, approve);
      expect(result.view.phase).toBe("ready");
      expect(result.record.confirmed.storyboard).toBe(value);
    }
  });
  it("applies one student sketch and variant to the real scoped method and waits for its native vote", () => {
    const id = "brainstorm-" + randomUUID(), sketch = "排队看板提前显示窗口等待人数", variant = "排队看板与线上预约合并，减少无效排队";
    const session: AidtBrainstorm = { id, method: AIDT_GUIDED_BRAINSTORM_METHOD, count: 5, candidates: [],
      source: { id: "hmw-1", revision: 2, text: "如何减少等候" }, guided: { phase: "sharing", variants: [] } };
    const draft = createAidtBrainstorm(emptyGuideDraft(), session);
    const shared = applyGuideBrainstorm(draft, id, "sketchIdea", sketch);
    expect(shared.ideas.map(idea => idea.description)).toEqual([sketch]);
    expect(() => applyGuideBrainstorm(shared, id, "seedIdea", "别的场次的点子")).toThrow();
    const seed = applyGuideBrainstorm(shared, id, "seedIdea", sketch);
    const selected = applyGuideBrainstorm(seed, id, "dimension", "组合");
    const withVariant = applyGuideBrainstorm(selected, id, "scamperIdea", variant);
    expect(readAidtBrainstorm(withVariant.fields, id)?.guided).toMatchObject({ phase: "scamper", dimension: "C", variants: [{ ideaId: withVariant.ideas[1]!.id, dimension: "C" }] });
    expect(() => applyGuideBrainstorm(withVariant, id, "selectedIdea", variant)).toThrow();
    const config = guideConfig(4, { stageId: 4, content: { draft: withVariant } } as SharedStageValue, id, {});
    expect(config.waiting(config.fields.find(field => field.id === "selectedIdea")!)).toContain("投票");
  });
  it("preserves supported native source choices and rejects unknown categories", () => {
    const updated = applyGuideField(1, emptyGuideDraft(), undefined, "problemSources", "亲自观察、听到抱怨", {});
    expect(JSON.parse(updated.fields.problemSources!)).toEqual(["observation", "complaint"]);
    expect(() => applyGuideField(1, updated, undefined, "problemSources", "未知分类", {})).toThrow();
  });
});
