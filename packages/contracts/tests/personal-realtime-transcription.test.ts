import { describe, expect, it } from "vitest";
import * as C from "../src/personal-realtime-transcription";

describe("personal realtime transcription contract", () => {
  it.each([
    ["北城", "北城新区", "北城新区，北城", "北城新区，北城新区", 1],
    ["北城", "新北城区", "新北城区北城北城", "新北城区新北城区新北城区", 2],
    ["北城", "新北城", "北城，新北城", "新北城，新北城", 1],
    ["AB", "ABAB", "ABABAB AB", "ABABAB ABAB", 1],
    ["AA", "AAB", "AAAB", "AAAB", 0],
    ["Xy", "XY", "Xy xy Xy", "XY xy XY", 2],
  ] as const)("protects complete names when correcting %s to %s", (from, to, input, text, count) => {
    expect(C.applyPersonalTermCorrection(input, { from, to })).toEqual({ text, count });
    expect(C.applyPersonalTermCorrection(text, { from, to })).toEqual({ text, count: 0 });
  });

  it("counts replacements on a long draft without rescanning the inserted names", () => {
    const text = "北城，".repeat(20_000) + "北城新区";
    expect(C.applyPersonalTermCorrection(text, { from: "北城", to: "北城新区" }))
      .toEqual({ count: 20_000, text: "北城新区，".repeat(20_000) + "北城新区" });
  });

  it("accepts one optional, trimmed literal correction only at capture start", () => {
    const client = C.RealtimeAsrClientEvent;
    const correction = { from: " 北辰中心 ", to: "北城中心" };
    expect(client.parse({ type: "start" })).toEqual({ type: "start" });
    expect(client.parse({ type: "start", correction })).toEqual({
      type: "start", correction: { from: "北辰中心", to: "北城中心" },
    });
    expect(client.safeParse({ type: "stop", correction }).success).toBe(false);
    for (const invalid of [
      { ...correction, from: "北" }, { ...correction, to: "  " },
      { ...correction, to: "北辰中心" }, { ...correction, from: "x".repeat(33) },
      { ...correction, from: ".*" }, { ...correction, to: "北\n城" },
      { ...correction, save: true }, [correction],
    ]) {
      expect(client.safeParse({ type: "start", correction: invalid }).success).toBe(false);
    }
  });

  it("creates a personal document without a project id", () => {
    const parsed = C.operations.createPersonalTranscription.in.safeParse({
      name: "客户访谈",
      tags: ["客户", "市场研究"],
    });

    expect(parsed.success).toBe(true);
    expect(
      C.operations.createPersonalTranscription.in.safeParse({
        name: "客户访谈",
        tags: [],
        projectId: "project-must-not-be-accepted",
      }).success,
    ).toBe(false);
  });

  it("keeps project-role errors out of the personal API", () => {
    const errorCodes = Object.values(C.operations).flatMap((operation) => operation.err);
    expect(errorCodes).not.toContain("NO_PROJECT_ROLE");
    expect(errorCodes).toContain("TRANSCRIPTION_NOT_FOUND");
  });

  it("names both query parameters used by the one-time ticket stream", () => {
    expect(C.streamOperation.ticketQueryParameter).toBe("ticket");
    expect(C.streamOperation.captureQueryParameter).toBe("captureId");
  });

  it("describes owner-scoped tag, metadata update and delete operations", () => {
    expect(C.operations.createPersonalTranscription.path).toBe("/recording/realtime-asr/sessions");
    expect(C.operations.listPersonalTranscriptions.method).toBe("GET");
    expect(C.operations.readPersonalTranscription.path).toContain(":sessionId");
    expect(C.operations.updatePersonalTranscriptionContent.method).toBe("PATCH");
    expect(C.operations.updatePersonalTranscriptionContent.path).toContain("/content");
    expect(C.operations.issueRealtimeAsrTicket.path).toContain("/tickets");
    expect(C.operations.listPersonalTranscriptionTags).toMatchObject({
      method: "GET",
      path: "/recording/realtime-asr/tags",
    });
    expect(C.operations.updatePersonalTranscriptionMetadata).toMatchObject({
      method: "PATCH",
      path: "/recording/realtime-asr/sessions/:sessionId",
    });
    expect(C.operations.stopPersonalTranscription).toMatchObject({
      method: "POST",
      path: "/recording/realtime-asr/sessions/:sessionId/stop",
    });
    expect(C.operations.deletePersonalTranscription).toMatchObject({
      method: "DELETE",
      path: "/recording/realtime-asr/sessions/:sessionId",
    });
    expect(C.operations.updatePersonalTranscriptionMetadata.in.safeParse({
      sessionId: "session-1",
      name: "新名称",
      tags: ["客户", "复盘"],
    }).success).toBe(true);
    expect(C.operations.updatePersonalTranscriptionMetadata.in.safeParse({
      sessionId: "session-1",
      name: "新名称",
      tags: ["客户", "客户"],
    }).success).toBe(false);
    expect(C.operations.deletePersonalTranscription.out.safeParse({ deleted: true }).success).toBe(true);
    expect(C.operations.listPersonalTranscriptionTags.out.parse({
      tags: ["客户", "内部", "高优先级", "已归档", "市场研究", "合规"],
    }).tags).toHaveLength(6);
  });

  it("returns one editable body instead of captures and timestamped segments", () => {
    const detail = {
      sessionId: "session-1",
      name: "客户访谈",
      tags: ["客户"],
      status: "idle",
      durationMs: 1200,
      createdAt: "2026-08-12T00:00:00.000Z",
      updatedAt: "2026-08-12T00:00:01.000Z",
      content: "第一句 第二句",
    };
    expect(C.PersonalTranscriptionDetail.safeParse(detail).success).toBe(true);
    expect(C.PersonalTranscriptionDetail.safeParse({ ...detail, captures: [] }).success).toBe(false);
    expect(C.PersonalTranscriptionStatus.safeParse("completed").success).toBe(false);
    expect(C.operations.updatePersonalTranscriptionContent.in.safeParse({
      sessionId: "session-1",
      content: "人工修改后的完整正文",
    }).success).toBe(true);
  });

  it("requires capture identity on final and completed events", () => {
    expect(
      C.RealtimeAsrServerEvent.safeParse({
        type: "final",
        segmentId: "segment-1",
        captureId: "capture-1",
        text: "已落库文本",
        ordinal: 1,
        startMs: 0,
        endMs: 900,
      }).success,
    ).toBe(true);
    expect(
      C.RealtimeAsrServerEvent.safeParse({
        type: "final",
        segmentId: "segment-1",
        text: "缺少 captureId",
        ordinal: 1,
        startMs: 0,
        endMs: 900,
      }).success,
    ).toBe(false);
    expect(
      C.RealtimeAsrServerEvent.safeParse({ type: "completed", captureId: "capture-1" }).success,
    ).toBe(true);
    expect(C.RealtimeAsrServerEvent.safeParse({ type: "completed" }).success).toBe(false);
  });

  it("accepts only strict upstream flow advisory events", () => {
    const flow = { type: "flow", captureId: "capture-1", state: "slow", source: "upstream", queuedMs: 400 };
    expect(C.RealtimeAsrServerEvent.safeParse(flow).success).toBe(true);
    expect(C.RealtimeAsrServerEvent.safeParse({ ...flow, detail: "must not leak" }).success).toBe(false);
    expect(C.RealtimeAsrServerEvent.safeParse({ ...flow, state: "stalled" }).success).toBe(false);
    expect(C.RealtimeAsrServerEvent.safeParse({ ...flow, source: "browser" }).success).toBe(false);
  });

  it("keeps interim distinct from the persisted body", () => {
    expect(
      C.RealtimeAsrServerEvent.safeParse({
        type: "interim",
        captureId: "capture-1",
        text: "正在识别",
      }).success,
    ).toBe(true);
    expect(C.PersonalTranscriptionDetail.keyof().options).toContain("content");
    expect(C.PersonalTranscriptionDetail.keyof().options).not.toContain("captures");
  });
});
