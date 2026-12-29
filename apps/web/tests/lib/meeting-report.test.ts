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

it("不把推测、否定、条件和延后拍板误作明确承诺", () => {
  const digest = meetingDigest([
    phrase("我们未达成一致。我们不决定上线。下次再决定。"),
    phrase("我不会负责。建议我来提交。如果有时间我会跟进。"),
    phrase("If approved we will follow up. I won't follow up."),
  ]);
  expect(digest.decisions).toHaveLength(0);
  expect(digest.tasks).toHaveLength(0);
});

it("提取敲定、拍板、投票和选型的明确结论并保留引用", () => {
  const source = phrase("已敲定上线时间。拍板采用 A。一致通过方案。确认选用 B。");
  expect(meetingDigest([source]).decisions.map((r) => r.source)).toEqual(Array(4).fill(source));
});

it("完整保留口述截止时刻与相对日期，不自行换算日期", () => {
  const digest = meetingDigest([
    phrase("我来跟进，下周五下午三点半前提交。"),
    phrase("我来提交，2026-12-31 17:30 前交付。"),
    phrase("我会在这星期四下班前提交。"),
  ]);
  expect(digest.tasks.map((r) => r.due)).toEqual(["下周五下午三点半前", "2026-12-31 17:30 前", "这星期四下班前"]);
});

it("明确点名的负责人和原发言人分开显示，未匹配到发言人的名字保留待确认", () => {
  const source = phrase("由小林负责验收。由小周负责巡检。", "小陈");
  const tasks = meetingDigest([phrase("收到。", "小林"), source]).tasks;
  expect(tasks).toMatchObject([{ source, owner: "小林" }, { source, owner: "待确认" }]);
});

it("转述时点名优先于我来，重名待确认，否定结论不算通过", () => {
  const source = phrase("我来说明，由小林负责验收。由我负责检查。我们没达成一致。方案并非一致通过。", "小陈");
  const peer = phrase("收到。", "小林");
  const digest = meetingDigest([source, peer]);
  expect(digest.tasks.map((task) => task.owner)).toEqual(["小林", "小陈"]);
  expect(digest.decisions).toHaveLength(0);
  const ambiguous = meetingDigest([source, peer, { ...peer, userId: "another" }]);
  expect(ambiguous.tasks[0]?.owner).toBe("待确认");
});
