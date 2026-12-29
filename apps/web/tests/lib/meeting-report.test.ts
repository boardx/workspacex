import { describe, it, expect, vi } from "vitest";
import type { MeetingSegment } from "../../lib/workspace-messaging/meeting-api";
import {
  meetingDigest,
  segmentKey,
  localMeetingSummary,
} from "../../lib/workspace-messaging/meeting-report";
import { probeLocalRuntimeCapabilities } from "../../lib/chat-capability-router";
import { invokeLocalCapability } from "../../lib/local-ai-runtime-client";

vi.mock("../../lib/chat-capability-router", () => ({
  resolveDefaultLocalRuntimeBaseUrl: () => "http://127.0.0.1:17420",
  probeLocalRuntimeCapabilities: vi.fn(),
}));
vi.mock("../../lib/local-ai-runtime-client", () => ({ invokeLocalCapability: vi.fn() }));

function phrase(text: string, userId = "alice"): MeetingSegment {
  return { segmentId: "1", userId, displayName: userId, startMs: 1100, endMs: 2400, text, sequence: 1 };
}

describe("会议报告", () => {
  it("不产生虚构结论，只提取明确的发言并可定位负责人、期限和原文", () => {
    const decision = phrase("我们决定周五发布。");
    const todo = phrase("我来跟进，明天提交验收结果。", "bob");
    const digest = meetingDigest([
      decision,
      todo,
      phrase("风险是否已经解决？"),
      phrase("还没决定改版。"),
    ]);
    expect(digest.decisions.map((r) => r.source)).toEqual([decision]);
    expect(digest.tasks).toMatchObject([{ owner: "bob", due: "明天", source: todo }]);
    expect(digest.questions[0]?.text).toContain("风险");
    expect(digest.questions.map((r) => r.text)).toContain("还没决定改版。");
    expect(segmentKey(todo)).not.toBe(segmentKey(decision));
  });
  it("无发言返回空报告，去掉语气词，未提到的负责人和日期留待确认", () => {
    expect(meetingDigest([])).toEqual({ decisions: [], tasks: [], questions: [], highlights: [] });
    const digest = meetingDigest([phrase("嗯。好的。待办，跟进回访。待办，跟进回访。")]);
    expect(digest.highlights).toHaveLength(1);
    expect(digest.tasks).toMatchObject([{ owner: "待确认", due: "待确认" }]);
  });
  it("不同人做出相同承诺时分别保留负责人和原文", () => {
    const alice = phrase("我来跟进。");
    const bob = phrase("我来跟进。", "bob");
    expect(meetingDigest([alice, alice, bob]).tasks).toMatchObject([
      { owner: "alice", source: alice },
      { owner: "bob", source: bob },
    ]);
  });
  it("模型不可用时不发起推理请求", async () => {
    vi.mocked(probeLocalRuntimeCapabilities).mockResolvedValueOnce({
      healthy: false,
      availableCapabilities: [],
      readyTextModelId: null,
    });
    expect(await localMeetingSummary([phrase("讨论")], new AbortController().signal)).toBeNull();
    expect(invokeLocalCapability).not.toHaveBeenCalled();
  });
  it("用本地运行时归纳本场对话并禁止隐式云端回退", async () => {
    vi.mocked(probeLocalRuntimeCapabilities).mockResolvedValueOnce({
      healthy: true,
      availableCapabilities: ["text.generate"],
      readyTextModelId: "local-model",
    });
    vi.mocked(invokeLocalCapability).mockResolvedValueOnce({
      ok: true,
      capability: "text.generate",
      output: { text: " 会议结论 " },
      latencyMs: 30,
    });
    expect(await localMeetingSummary([phrase("讨论")], new AbortController().signal)).toBe("会议结论");
    expect(invokeLocalCapability).toHaveBeenCalledWith(
      expect.objectContaining({
        securityMode: "local-only",
        cloudAuthorized: false,
        input: expect.objectContaining({ prompt: expect.stringContaining("alice：讨论") }),
      }),
      expect.objectContaining({ baseUrl: "http://127.0.0.1:17420" }),
    );
  });
});
