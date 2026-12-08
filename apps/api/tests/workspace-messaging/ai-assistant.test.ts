import { describe, expect, it } from "vitest";
import {
  buildAiDigest,
  buildSmartReplies,
  classifyNotificationUrgency,
  extractActionCandidates,
  rewriteDraftText,
  synthesizeRoomAgentAnswer,
  translateMessageText,
  type ContextMessage,
} from "../../src/application/workspace-messaging/ai-assistant";
import { aiOperations } from "@repo/contracts/workspace-messaging-ai";

const sampleRoomId = "9e5ab274-fa98-4c35-8a03-d66c505bdb4d";
const sampleMessages: ContextMessage[] = [
  {
    messageId: "11111111-1111-4111-8111-111111111111",
    authorUserId: "u-alice",
    authorDisplayName: "Alice",
    text: "我们确认本周五采用新的 3D 会议室方案并上线。",
    createdAt: "2026-12-09T01:00:00.000Z",
  },
  {
    messageId: "22222222-2222-4222-8222-222222222222",
    authorUserId: "u-bob",
    authorDisplayName: "Bob",
    text: "请 @Charlie 明天前完成压测报告并在频道里同步。",
    createdAt: "2026-12-09T01:02:00.000Z",
  },
];

describe("Workspace Messaging AI-Native Engine (Rounds 11-20)", () => {
  it("synthesizes structured catch-up and meeting recap digests", () => {
    const catchup = buildAiDigest(sampleRoomId, "catchup", sampleMessages);
    expect(catchup.decisions.length).toBeGreaterThanOrEqual(1);
    expect(catchup.suggestedActions.length).toBeGreaterThanOrEqual(1);
    expect(catchup.messageCount).toBe(2);

    const recap = buildAiDigest(sampleRoomId, "meeting_recap", sampleMessages, "- 决定下周一发布\n- 请 Alice 跟进回归测试");
    expect(recap.kind).toBe("meeting_recap");
    expect(recap.decisions.length).toBeGreaterThanOrEqual(2);
  });

  it("extracts deduplicated action candidates with assignee and due hints", () => {
    const actions = extractActionCandidates(sampleMessages, "- 请 @Charlie 明天前完成压测报告并在频道里同步。");
    expect(actions.length).toBeGreaterThanOrEqual(1);
    const bobAction = actions.find((a) => a.title.includes("压测报告"));
    expect(bobAction?.assigneeHint).toBe("Charlie");
    expect(bobAction?.dueHint).toBe("明天");
  });

  it("generates context-aware smart replies, 5-tone rewrites, translations, and agent answers", () => {
    expect(buildSmartReplies("这个方案今天能上线吗？")).toHaveLength(3);
    expect(buildSmartReplies("请明天提交 PR")).toHaveLength(3);

    expect(rewriteDraftText("今天发版", "professional")).toContain("各位好");
    expect(rewriteDraftText("今天发版", "bilingual")).toContain("[EN]");
    expect(rewriteDraftText("第一项。第二项。", "bullets")).toContain("• 第一项");

    expect(translateMessageText("准备发版", "en")).toContain("[EN Translation]");
    expect(translateMessageText("Ready to ship", "zh")).toContain("[中文翻译]");

    const answer = synthesizeRoomAgentAnswer("请总结一下刚才的讨论", sampleMessages);
    expect(answer).toContain("WorkspaceX AI");
  });

  it("classifies notification urgency and validates poll & schedule contracts strictly", () => {
    expect(classifyNotificationUrgency("mention")).toBe("urgent");
    expect(classifyNotificationUrgency("huddle")).toBe("urgent");
    expect(classifyNotificationUrgency("message")).toBe("normal");
    expect(classifyNotificationUrgency("email")).toBe("digest");

    expect(
      aiOperations.createPoll.in.safeParse({
        roomId: sampleRoomId,
        question: "评审时间？",
        options: ["周三", "周四"],
      }).success,
    ).toBe(true);
    expect(
      aiOperations.createPoll.in.safeParse({
        roomId: sampleRoomId,
        question: "只有一个选项",
        options: ["唯一"],
      }).success,
    ).toBe(false);
  });

  it("processes 1,000-message room digest & action extraction within 50ms", () => {
    const bulk: ContextMessage[] = Array.from({ length: 1000 }, (_, i) => ({
      messageId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      authorUserId: `u-${i % 10}`,
      authorDisplayName: `Member ${i % 10}`,
      text: i % 15 === 0 ? `确认方案 #${i}，请明天完成验证` : `同步讨论消息进度 #${i}`,
      createdAt: "2026-12-09T01:00:00.000Z",
    }));
    const t0 = performance.now();
    const digest = buildAiDigest(sampleRoomId, "catchup", bulk);
    const actions = extractActionCandidates(bulk);
    const elapsed = performance.now() - t0;
    expect(digest.messageCount).toBe(1000);
    expect(actions.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(50);
  });
});
