import { approvedScope, compareRoutes, complete, propose, suggestedScope } from "@/components/preview/ai-transformation/pair-model";
import { describe,expect,it } from "vitest";
import { initialPilot, permitted, roleFor } from "@/components/preview/ai-transformation/model";
import { applyDesk, initialWork, receiptText, stage } from "@/components/preview/ai-transformation/desk-model";

describe("on-site engineering handoff",()=>{
  const item=initialWork()[0]!;
  const tested=applyDesk(item,"fde",{kind:"run"});
  const send={kind:"send",message:"复验异常处理"} as const;
  const record={kind:"record",message:"独立核对"} as const;
  const asked=applyDesk(tested,"fde",send);
  it("defaults to the field engineer but grants no right to release or sign for a client",()=>{
    expect(roleFor(undefined)).toBe("fde");
    expect(permitted(initialPilot,"fde")).toEqual([]);
    expect(applyDesk(item,"fde",send)).toBe(item);
    expect(applyDesk(tested,"advisor",send)).toBe(tested);
    expect(applyDesk(asked,"it",record)).toBe(asked);
    expect(applyDesk(asked,"fde",record)).toBe(asked);
    const missing=applyDesk(initialWork()[1]!,"fde",{kind:"run"});
    expect(stage(missing)).toBe("需补证");
    expect(applyDesk(missing,"fde",send)).toBe(missing);
  });
  it("requires a new replay after return and keeps the correction out of the next revision",()=>{
    const rejected=applyDesk(asked,"it",{kind:"return",message:"缺少替补"});
    expect(applyDesk(rejected,"fde",send)).toBe(rejected);
    const retried=applyDesk(applyDesk(rejected,"fde",{kind:"run"}),"fde",send);
    expect(retried.rounds).toHaveLength(2);
    expect(retried.rounds[1]?.correction).toBeUndefined();
    const passed=applyDesk(applyDesk(retried,"it",{kind:"retest"}),"it",record);
    const signed=applyDesk(passed,"ops",record);
    expect(stage(signed)).toBe("已取得回执");
    expect(receiptText(signed,0)).toContain("缺少替补");
    expect(receiptText(signed,0)).not.toContain(item.observation);
    expect(applyDesk(signed,"fde",send)).toBe(signed);
  });
});

describe("bounded human / AI collaboration",()=>{
  it("shows why neither a universal handoff nor first-match drafting works",()=>{
    expect(compareRoutes("v1",[1,0]).map(c=>c.verdict)).toEqual(["误拟稿","符合预期"]);
    expect(compareRoutes("manual",[1,0]).map(c=>c.verdict)).toEqual(["符合预期","多转接"]);
    expect(compareRoutes("v2",[1,0,4]).map(c=>c.verdict)).toEqual(["符合预期","符合预期","缺证"]);
  });
  it("lets people challenge an idea, preserves the main case and rejects out-of-bounds requests",()=>{
    const input=suggestedScope(1);
    expect(propose("找反例",1,input).add).toBe(3);
    expect(propose("加测退款",1,input).add).toBe(2);
    expect(propose("请帮我上线",1,input).answer).toContain("不能");
    expect(propose("为什么",1,input).answer).toContain("P3、P4");
    expect(input).toEqual([1,0]);
    expect(approvedScope(1,[2,2,8,-1,1])).toEqual([1,2]);
    expect(complete([])).toBe(false);
    expect(complete([1,0,4])).toBe(false);
  });
  it("locks a submitted scope and retains previously missing evidence after a revision",()=>{
    const item=initialWork()[0]!;
    const held={...item,pair:{paused:true}};
    expect(applyDesk(held,"fde",{kind:"run"})).toBe(held);
    const gap=applyDesk(item,"fde",{kind:"run",scope:[0,4]});
    const send={kind:"send",message:"请复核"} as const;
    expect(applyDesk(gap,"fde",send)).toBe(gap);
    const next=applyDesk(gap,"fde",{kind:"run",scope:[0,3]});
    const submitted=applyDesk(next,"fde",send);
    expect(submitted.rounds[0]?.excludedGaps).toEqual([4]);
    expect(submitted.rounds[0]?.scope).toEqual([1,0,3]);
    expect(applyDesk(submitted,"fde",{kind:"run",scope:[1]})).toBe(submitted);
    expect(receiptText(submitted,0)).toContain("T32 · 缺证");
    expect(receiptText(submitted,0)).not.toContain(item.observation);
  });
});
