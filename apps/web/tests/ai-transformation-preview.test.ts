import { describe, expect, it } from "vitest";
import { estimate, initialPilot, permitted, transition } from "@/components/preview/ai-transformation/model";
import { analyze } from "@/components/preview/ai-transformation/tools";
import { sessions } from "@/components/preview/ai-transformation/sessions";
import { worksheetText } from "@/components/preview/ai-transformation/studio";

describe("AI transformation rehearsal", () => {
  const submit = transition(initialPilot,"advisor","submit","",50);
  const signed = transition(submit,"business","approve","",50);
  const approved = transition(signed,"it","approve","",50);
  it("uses separate roles, invalidates earlier approval on resubmission", () => {
    expect(permitted(signed,"business")).toEqual([]);
    expect(transition(submit,"advisor","approve","",50)).toBe(submit);
    expect(transition(signed,"it","return"," ",50)).toBe(signed);
    const back = transition(signed,"it","return","减量",50);
    expect(transition(back,"advisor","submit","",20)).toBe(back);
    expect(transition(back,"advisor","submit","已调低",51)).toBe(back);
    const next = transition(back,"advisor","submit","已调低",20);
    expect(next.history[1]?.votes).toEqual({});
    expect(next.history[0]?.votes).toEqual({business:"approved", it:"returned"});
    expect(next.history[1]?.limit).toBe(20);
    expect(signed.history[0]?.votes).toEqual({business:"approved"});
  });
  it("separates signoff, execution, recovery, takeover and acceptance", () => {
    expect(approved.phase).toBe("authorized");
    expect(transition(approved,"it","start","",50)).toBe(approved);
    const run = transition(approved,"it","start","S1",50);
    expect(permitted(run,"business")).toEqual([]);
    const paused = transition(run,"it","pause","P1",50);
    expect(permitted(paused,"ops")).toEqual([]);
    expect(transition(paused,"it","rollback","R1",50).phase).toBe("reverted");
    const taken = transition(run,"ops","takeover","O1",50);
    expect(transition(taken,"business","accept","A1",50).phase).toBe("accepted");
  });
  it("keeps missing, unsafe, unresolved and passing evidence distinct", () => {
    const good = ["20","16","4","12","8","0","0"];
    expect(analyze("pilot",good)).toContain("可提交限定评审");
    expect(analyze("pilot",[...good.slice(0,6),""])).toContain("未知");
    expect(analyze("pilot",[...good.slice(0,6),"1"])).toContain("停止");
    expect(analyze("pilot",[...good.slice(0,5),"","1"])).toContain("停止");
    expect(analyze("pilot",["20","16","2","12","8","0","0"])).toContain("2 件未结清");
    expect(analyze("pilot",["20","16","4","12","9.001","0","0"])).toContain("改善不足");
    expect(analyze("capacity",["50","1","10","4","60"])).toContain("缺 30 分钟");
    expect(estimate(900,3).net).toBe(1800);
  });
  it("exports only one activity, without fixture content or other notes", () => {
    expect(sessions.length).toBe(10);
    for (const session of sessions) expect(session.fields.length).toBe(5);
    const draft = worksheetText(0,{"0-1":"本人填写","1-1":"另一个工作表"});
    expect(draft).toContain("本人填写");
    expect(draft).not.toContain("另一个工作表");
    expect(draft).not.toContain("华东普通售后");
  });
});
