import { describe, expect, it } from "vitest";
import { boards, boardText, destinations, noteKey, prompts } from "@/components/preview/ai-transformation/fieldbook";
import { replay, replayCases } from "@/components/preview/ai-transformation/field-replay";
import { sessions } from "@/components/preview/ai-transformation/sessions";

describe("selective workshop tools",()=>{
  it("links each activity and board in both directions",()=>{
    expect(prompts).toHaveLength(sessions.length);
    expect(new Set(boards.map(b=>b.code))).toHaveLength(boards.length);
    for (const [n] of boards.entries()) expect(destinations(n).length).toBeGreaterThan(0);
    for (const [i,p] of prompts.entries()) {
      expect(boards[p.board]).toBeDefined();
      expect(destinations(p.board)).toContain(i);
    }
  });
  it("exports one joint draft without fixtures, adjacent panels or other notes",()=>{
    const text=boardText(3,{[noteKey(3,0)]:"我的输入",[noteKey(3,6)]:"周四复核",[noteKey(4,0)]:"其他画布","0-0":"内部底稿"});
    expect(text).toContain("我的输入");
    expect(text).toContain("周四复核");
    expect(text).toContain("待补充");
    expect(text).not.toMatch(/其他画布|内部底稿|坐席看到政策版本/);
  });
  it("replays a held incident, preserving missing evidence and normal behaviour",()=>{
    expect(replay(1,"v1").status).toBe("失败");
    expect(replay(1,"v2").result).toBe("转人工");
    expect(replay(2,"v2").trace[1][1]).toBe("已跳过");
    expect(replay(3,"v2").result).toBe("转人工");
    for(const [i,t] of replayCases.entries()) {
      expect(replay(i,"v2").result).toEqual(t.expected);
      expect(replay(i,"v2").status).toEqual(t.label==="日志缺失"?"缺证":"符合预期");
    }
  });
});
