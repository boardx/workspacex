import { beforeEach, describe, expect, it } from "vitest";
import { personalRealtimeTranscription as C } from "@repo/contracts";
import { toOrgId, type OrgId } from "../../src/domain/org-id";
import {
  clearTranscriptSynthesisCacheForTest,
  synthesizePersonalTranscription,
  type TranscriptSynthesisModelPort,
} from "../../src/application/recording/personal-transcription-synthesis";
import {
  PersonalTranscriptionNotFound,
  PersonalTranscriptionOrgMembershipRequired,
} from "../../src/application/recording/personal-transcription-usecases";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type {
  PersonalTranscriptionDetail,
  PersonalTranscriptionRepository,
} from "../../src/application/recording/personal-transcription-ports";

const ORG_A = toOrgId("org-rec-synth-a");
const ORG_B = toOrgId("org-rec-synth-b");
const USER_1 = "user-rec-synth-1";
const USER_2 = "user-rec-synth-2";

function createFakeDeps(options?: {
  records?: PersonalTranscriptionDetail[];
  activeCaptures?: Set<string>;
  memberships?: Set<string>;
  model?: TranscriptSynthesisModelPort;
}) {
  const byKey = new Map<string, { orgId: OrgId; ownerUserId: string; detail: PersonalTranscriptionDetail }>();
  for (const detail of options?.records ?? []) {
    byKey.set(detail.sessionId, { orgId: ORG_A, ownerUserId: USER_1, detail });
  }
  const active = options?.activeCaptures ?? new Set<string>();
  const memberships = options?.memberships ?? new Set<string>([`${USER_1}:${ORG_A}`]);

  const identities = {
    findOrgMembership: async (userId: string, orgId: OrgId) =>
      memberships.has(`${userId}:${orgId}`)
        ? { userId, orgId, role: "member" as const, teamId: null }
        : null,
  } as unknown as IdentityRepository;

  const repository = {
    readOwned: async (input: { orgId: OrgId; ownerUserId: string; transcriptionId: string }) => {
      const hit = byKey.get(input.transcriptionId);
      if (!hit || hit.orgId !== input.orgId || hit.ownerUserId !== input.ownerUserId) {
        return undefined;
      }
      return hit.detail;
    },
    hasActiveCapture: async (input: { transcriptionId: string }) => active.has(input.transcriptionId),
  } as unknown as PersonalTranscriptionRepository;

  return { identities, repository, model: options?.model };
}

const sampleRecord: PersonalTranscriptionDetail = {
  sessionId: "personal-transcription-101",
  name: "Q1 产品战略与客户访谈复盘",
  tags: ["会议", "访谈"],
  status: "idle",
  durationMs: 180_000,
  createdAt: "2026-12-30T00:00:00.000Z",
  updatedAt: "2026-12-30T00:03:00.000Z",
  content: [
    "今天我们对齐一下录音转写模块的重构方向，怎么解决用户在长录音里找不到重点的问题？",
    "我们决定把右侧面板升级为实时脉搏加会后结构化纪要，并直接打通白板画布。",
    "接下来由 @小沈 在周五前完成白板桥接与 Skills 挂载联调，并发邮件同步给 pm@workspacex.cn 和 13800138000。",
    "目前最大的痛点是用户在开会途中无法实时看到已达成的结论和风险提示。",
  ].join(" "),
};

describe("synthesizePersonalTranscription (Realtime Pulse + Post-Session + Canvas + Skills)", () => {
  beforeEach(() => {
    clearTranscriptSynthesisCacheForTest();
  });

  it("splits unbroken natural Chinese ASR paragraph into timed segments and extracts decisions, actions, risks, chapters & open questions", async () => {
    const deps = createFakeDeps({ records: [sampleRecord] });
    const out = await synthesizePersonalTranscription(
      deps,
      { userId: USER_1, orgId: ORG_A },
      C.operations.synthesizePersonalTranscription.in.parse({
        sessionId: sampleRecord.sessionId,
        mode: "full_summary",
        templateId: "executive_brief",
        canvasTemplateId: "affinity_diagram",
        locale: "zh-CN",
      }),
    );

    const parsed = C.operations.synthesizePersonalTranscription.out.parse(out);
    expect(parsed.hasContent).toBe(true);
    expect(parsed.engine).toBe("deterministic");
    expect(parsed.segments.length).toBeGreaterThanOrEqual(4);
    expect(parsed.decisions.length).toBeGreaterThanOrEqual(1);
    expect(parsed.actionItems.length).toBeGreaterThanOrEqual(1);
    expect(parsed.actionItems[0]?.owner).toBe("小沈");
    expect(parsed.risks.length).toBeGreaterThanOrEqual(1);
    expect(parsed.openQuestions.length).toBeGreaterThanOrEqual(1);
    expect(parsed.chapters.length).toBeGreaterThanOrEqual(1);
    expect(parsed.citationCoveragePct).toBe(100);
    expect(parsed.canvas.templateId).toBe("affinity_diagram");
    expect(parsed.canvas.nodes.length).toBeGreaterThanOrEqual(5);
  });

  it("supports live_pulse mid-recording synthesis over finalized liveSegments when DB content is not yet flushed", async () => {
    const emptyLiveRecord: PersonalTranscriptionDetail = {
      ...sampleRecord,
      sessionId: "personal-transcription-live-1",
      status: "recording",
      content: "",
    };
    const deps = createFakeDeps({
      records: [emptyLiveRecord],
      activeCaptures: new Set([emptyLiveRecord.sessionId]),
    });

    const out = await synthesizePersonalTranscription(
      deps,
      { userId: USER_1, orgId: ORG_A },
      C.operations.synthesizePersonalTranscription.in.parse({
        sessionId: emptyLiveRecord.sessionId,
        mode: "live_pulse",
        templateId: "executive_brief",
        canvasTemplateId: "mind_map",
        locale: "zh-CN",
        liveSegments: [
          {
            segmentId: "asr-seg-1",
            ordinal: 1,
            speaker: "主持人",
            text: "我们决定本迭代优先上线实时脉搏卡片。",
            startMs: 2_000,
            endMs: 8_000,
          },
          {
            segmentId: "asr-seg-2",
            ordinal: 2,
            speaker: "研发",
            text: "接下来由 @张敏 负责跟进移动端抽屉适配。",
            startMs: 8_500,
            endMs: 15_000,
          },
        ],
      }),
    );

    expect(out.isLiveSnapshot).toBe(true);
    expect(out.hasContent).toBe(true);
    expect(out.oneLineDigest).toContain("实时脉搏");
    expect(out.decisions[0]?.segmentId).toBe("asr-seg-1");
    expect(out.decisions[0]?.timestampMs).toBe(2_000);
    expect(out.actionItems[0]?.segmentId).toBe("asr-seg-2");
    expect(out.openQuestions.length).toBeGreaterThanOrEqual(1);
    expect(out.citationCoveragePct).toBe(100);
  });

  it("produces PII-redacted structured Skill deliverable in skill_brief mode", async () => {
    const deps = createFakeDeps({ records: [sampleRecord] });
    const out = await synthesizePersonalTranscription(
      deps,
      { userId: USER_1, orgId: ORG_A },
      C.operations.synthesizePersonalTranscription.in.parse({
        sessionId: sampleRecord.sessionId,
        mode: "skill_brief",
        skillId: "skill-prd-draft",
        skillName: "产品需求 PRD 生成",
        redactPii: true,
        locale: "zh-CN",
      }),
    );

    expect(out.skillDeliverable).not.toBeNull();
    expect(out.skillDeliverable?.redactedPii).toBe(true);
    expect(out.skillDeliverable?.markdown).toContain("需求背景与核心痛点");
    expect(out.skillDeliverable?.markdown).not.toContain("pm@workspacex.cn");
    expect(out.skillDeliverable?.markdown).not.toContain("13800138000");
    expect(out.markdown).toContain("[REDACTED_EMAIL]");
    expect(out.actionsCsv).toContain("[REDACTED_EMAIL]");
  });

  it("enriches with LLM model port when available and strictly filters out hallucinated segmentId citations", async () => {
    const fakeModel: TranscriptSynthesisModelPort = {
      isAvailable: () => true,
      synthesize: async ({ segments }) => ({
        oneLineDigest: "LLM 提炼的一句话核心纪要",
        decisions: [
          { text: "采用双栏响应式转写工作台", segmentId: segments[1]!.segmentId, owner: "产品组" },
          { text: "幻觉编造的未出现段落", segmentId: "seg-hallucinated-999" },
        ],
        actionItems: [
          { text: "完成白板与技能联调验收", segmentId: segments[2]!.segmentId, owner: "小沈" },
        ],
      }),
    };

    const deps = createFakeDeps({ records: [sampleRecord], model: fakeModel });
    const out = await synthesizePersonalTranscription(
      deps,
      { userId: USER_1, orgId: ORG_A },
      C.operations.synthesizePersonalTranscription.in.parse({
        sessionId: sampleRecord.sessionId,
        mode: "full_summary",
      }),
    );

    expect(out.engine).toBe("llm");
    expect(out.oneLineDigest).toBe("LLM 提炼的一句话核心纪要");
    expect(out.decisions).toHaveLength(1);
    expect(out.decisions[0]?.text).toBe("采用双栏响应式转写工作台");
    expect(out.citationCoveragePct).toBe(100);
  });

  it("enforces strict tenant membership and session ownership boundaries", async () => {
    const deps = createFakeDeps({
      records: [sampleRecord],
      memberships: new Set([`${USER_1}:${ORG_A}`, `${USER_2}:${ORG_A}`]),
    });

    await expect(
      synthesizePersonalTranscription(
        deps,
        { userId: USER_1, orgId: ORG_B },
        C.operations.synthesizePersonalTranscription.in.parse({ sessionId: sampleRecord.sessionId }),
      ),
    ).rejects.toBeInstanceOf(PersonalTranscriptionOrgMembershipRequired);

    await expect(
      synthesizePersonalTranscription(
        deps,
        { userId: USER_2, orgId: ORG_A },
        C.operations.synthesizePersonalTranscription.in.parse({ sessionId: sampleRecord.sessionId }),
      ),
    ).rejects.toBeInstanceOf(PersonalTranscriptionNotFound);
  });
});
