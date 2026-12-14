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
