import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareRunInstructionContext } from "../../src/application/agent-run/prepare-run-instruction-context";
import { aidtEntityArtifactInstructions } from "../../src/application/aidt-run-context/entity-artifact-instructions";

const skill = { versionId: "version", stableName: "aidt-define", name: "定义问题", content: "固定 Skill 正文" };
const base = {
  agentInstructions: "agent", threadId: "ordinary-thread", inputText: "hello",
  skills: [skill], isAidtTurn: false, systemPromptMode: "full" as const,
  canvasGuidance: null, canvasMode: "all" as const, readOnlyIntroduction: false,
};
const stepInfo = { state: {
  stageId: 3 as const, revision: 7, phase: "collecting" as const, currentField: null,
  proposal: null, confirmed: {}, artifactRevision: 12, waitingFor: null,
}, fields: [] };
// Copied from the pre-extraction gateway; including its original two-newline separator.
const legacyPrefix = "你是 AIDT 本阶段的「定义问题」Skill。每轮只按这个 Skill 的规则引导，不介绍通用助手能力。用户只打招呼时，说明本阶段身份，举一个可提供的输入例子，说明会帮助形成什么产物，并邀请用户开始。前序产物仅作为本阶段的参考，不负责代做其他阶段。\n\n";

afterEach(() => vi.unstubAllEnvs());

describe("gateway instruction extraction preserves prompts and native tool visibility", () => {
  it("keeps the full native policy byte-identical to the original gateway, with trusted state untouched", async () => {
    const prepareNativeGuide = vi.fn(async () => stepInfo);
    const result = await prepareRunInstructionContext({ ...base, isAidtTurn: true,
      systemPromptMode: "native", readOnlyIntroduction: true, prepareNativeGuide });
    // SHA-256 captured from the original execute-run.ts policy before extraction, including agent prefix.
    expect(createHash("sha256").update(result.instructions).digest("hex"))
      .toBe("ad151311b4ab54bd4cdaf476cb963aef06a5b10ed210f12cea0285f14e717257");
    expect(result.nativeGuideStepInfo).toBe(stepInfo);
    expect(result.excludedTools).toBeUndefined();
    expect(result.catalogSkills).toBe(base.skills);
    expect(prepareNativeGuide).toHaveBeenCalledTimes(1);
  });

  it.each(["full", "native", "deep-agent-catalog"] as const)("preserves legacy AIDT %s instructions when no native context exists", async systemPromptMode => {
    const result = await prepareRunInstructionContext({ ...base, isAidtTurn: true,
      threadId: "thr_aidt_entity", systemPromptMode });
    expect(result.instructions).toBe(legacyPrefix + (systemPromptMode === "full" ? "" : skill.content)
      + aidtEntityArtifactInstructions(skill.stableName));
    expect(result.nativeGuideStepInfo).toBeUndefined();
  });

  it("keeps non-entity legacy prompts free of entity artifact instructions", async () => {
    const result = await prepareRunInstructionContext({ ...base, isAidtTurn: true });
    expect(result.instructions).toBe(legacyPrefix);
  });

  it("does not prepare AIDT state or override an ordinary Agent's introduction shortcut", async () => {
    const prepareNativeGuide = vi.fn(async () => stepInfo);
    const result = await prepareRunInstructionContext({ ...base, readOnlyIntroduction: true, prepareNativeGuide });
    expect(prepareNativeGuide).not.toHaveBeenCalled();
    expect(result.instructions).toBe("agent");
    expect(result.excludedTools).toEqual(["*"]);
  });

  it("preserves the ordinary unmatched catalog hint", async () => {
    vi.stubEnv("KERNEL_SKILL_CATALOG_MODE", "matched");
    const ordinary = await prepareRunInstructionContext({ ...base, systemPromptMode: "deep-agent-catalog" });
    expect(ordinary.catalogSkills).toEqual([]);
    expect(ordinary.instructions).toBe("agent\n\n本组织有 1 个已启用的 Skill，本轮未列出目录；需要时先调用 `list_org_skills` 查看，再用 `call_skill` 调用。");

  });

  it("propagates native preparation failure instead of silently falling back to a legacy prompt", async () => {
    await expect(prepareRunInstructionContext({ ...base, isAidtTurn: true,
      prepareNativeGuide: async () => { throw new Error("source unavailable"); } }))
      .rejects.toThrow("source unavailable");
  });

  it("retains matched-canvas tool exclusion except for an actual native AIDT state", async () => {
    vi.stubEnv("KERNEL_SKILL_CATALOG_MODE", "matched");
    const canvas = { ...base, canvasMode: "matched" as const, canvasGuidance: "canvas",
      systemPromptMode: "deep-agent-catalog" as const };
    const ordinary = await prepareRunInstructionContext(canvas);
    expect(ordinary.catalogSkills).toEqual([]);
    expect(ordinary.excludedTools).toEqual(["*"]);
    expect(ordinary.instructions).toBe("agent");
    const native = await prepareRunInstructionContext({ ...canvas, isAidtTurn: true,
      prepareNativeGuide: async () => stepInfo });
    expect(native.excludedTools).toBeUndefined();
    expect(native.catalogSkills).toBe(base.skills);
    expect(native.canvasRequested).toBe(true);
  });
});
