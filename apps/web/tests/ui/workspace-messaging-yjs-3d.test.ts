import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { parseSlashCommand } from "@/components/workspace-messaging/message-composer";
import { computeSpatialAudioGain } from "@/lib/workspace-messaging/audio-cues";

describe("Workspace messaging slash commands, spatial audio, and Yjs CRDT convergence", () => {
  it("handles Slack/Zoom slash commands cleanly", () => {
    const handlers = {
      onStartHuddle: vi.fn(),
      onSetStatus: vi.fn(),
      onToggleDnd: vi.fn(),
      onMuteRoom: vi.fn(),
      onAskAi: vi.fn(),
      onSummarize: vi.fn(),
      onExtractActions: vi.fn(),
      onCreatePoll: vi.fn(),
      onRemind: vi.fn(),
    };

    expect(parseSlashCommand("/3d", handlers)).toEqual({ handled: true });
    expect(handlers.onStartHuddle).toHaveBeenCalledWith("3d");

    expect(parseSlashCommand("/huddle", handlers)).toEqual({ handled: true });
    expect(handlers.onStartHuddle).toHaveBeenCalledWith("audio");

    expect(parseSlashCommand("/status 评审中", handlers)).toEqual({ handled: true });
    expect(handlers.onSetStatus).toHaveBeenCalledWith("评审中");

    expect(parseSlashCommand("/dnd", handlers)).toEqual({ handled: true });
    expect(handlers.onToggleDnd).toHaveBeenCalledTimes(1);

    expect(parseSlashCommand("/mute", handlers)).toEqual({ handled: true });
    expect(handlers.onMuteRoom).toHaveBeenCalledTimes(1);

    expect(parseSlashCommand("/ai 总结风险", handlers)).toEqual({ handled: true });
    expect(handlers.onAskAi).toHaveBeenCalledWith("总结风险");

    expect(parseSlashCommand("/summary", handlers)).toEqual({ handled: true });
    expect(handlers.onSummarize).toHaveBeenCalledTimes(1);

    expect(parseSlashCommand("/actions", handlers)).toEqual({ handled: true });
    expect(handlers.onExtractActions).toHaveBeenCalledTimes(1);

    expect(parseSlashCommand("/poll 评审时间 | 周三 | 周四", handlers)).toEqual({ handled: true });
    expect(handlers.onCreatePoll).toHaveBeenCalledWith("评审时间", ["周三", "周四"]);

    expect(parseSlashCommand("/remind 提交验收报告", handlers)).toEqual({ handled: true });
    expect(handlers.onRemind).toHaveBeenCalledWith("提交验收报告");

    expect(parseSlashCommand("/shrug 好的", handlers)).toEqual({
      handled: false,
      transformedText: "好的 ¯\\_(ツ)_/¯",
    });
  });

  it("computes realistic distance attenuation and stereo pan for 3D seats", () => {
    const same = computeSpatialAudioGain(0, 0);
    expect(same.gain).toBe(1);
    expect(same.pan).toBe(0);

    const across = computeSpatialAudioGain(0, 1);
    expect(across.gain).toBeLessThan(1);
    expect(across.gain).toBeGreaterThanOrEqual(0.25);
    expect(across.pan).toBeGreaterThan(0);
  });

  it("converges Yjs shared meeting notes and presence maps across peers", () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();

    docA.getText("notes").insert(0, "议程 1: 评审消息系统\n");
    docB.getText("notes").insert(0, "议程 2: 整合 3D 会议室\n");

    const updateA = Y.encodeStateAsUpdate(docA);
    const updateB = Y.encodeStateAsUpdate(docB);
    Y.applyUpdate(docA, updateB);
    Y.applyUpdate(docB, updateA);

    expect(docA.getText("notes").toString()).toBe(docB.getText("notes").toString());
    expect(docA.getText("notes").toString()).toContain("议程 1");
    expect(docA.getText("notes").toString()).toContain("议程 2");
  });
});
