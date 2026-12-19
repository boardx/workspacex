import {expect,test} from "vitest";
import { catalog } from "@/components/preview/ai-transformation/sop-catalog";
import { rounds,voices,mandates } from "@/components/preview/ai-transformation/sop-reviews";
import { advance, current, exportPlan, impact, inputsFor, list, pilotCase, planFor, problems, reorder, startingCases, tune } from "@/components/preview/ai-transformation/sop-model";

test("ten SOPs share workshop definitions and thirty independently reviewable handoffs",()=>{
  const tasks=list(planFor(0));
  expect(tasks).toHaveLength(30);
  expect(new Set(tasks.map(t=>t.id)).size).toBe(30);
  for(const t of tasks){
    expect(t.owner).not.toBe(t.reviewer);
    for(const key of ["consult","input","method","ai","limit","output","fields","gate","rework"] as const)expect(t[key].trim().length).toBeGreaterThan(2);
  }
  for(const item of catalog){expect(item.board.name).toBeTruthy();expect(item.activity.output).toBeTruthy();}
});
test("ten distinct rounds ask twelve stakeholders and point to valid step definitions",()=>{
  expect(rounds).toHaveLength(10);
  expect(mandates.map(m=>m.role)).toEqual(voices);
  expect(new Set(voices).size).toBe(12);
  expect(new Set(rounds.flatMap(r=>r.qs.map(q=>q.ask))).size).toBe(120);
  for(const [i,r] of rounds.entries()){
    expect(r.qs.length).toBe(voices.length);
    expect([r.before,r.change,r.verify,r.links].every(Boolean)).toBe(true);
    for(const q of r.qs){expect(catalog[i]?.steps[q.step-1]).toBeDefined();expect(q.answer).toBeTruthy();}
  }
});
test("each recipe terminates at its own output and transfers only approved predecessors",()=>{
  for(let c of startingCases()){
    expect(problems(c.plan,c.prior)).toEqual([]);
    const all=list(c.plan);
    for(let i=c.accepted.length;i<all.length;i++){
      const t=current(c)!;
      expect(inputsFor(c,t).join()).not.toContain("待接收");
      c=advance(c,t.owner,{kind:"offer",message:"REF "+t.id},1,t.id);
      c=advance(c,t.reviewer,{kind:"receive",message:"核对完成"},1,t.id);
    }
    expect(current(c)).toBeUndefined();
    expect(c.accepted.length).toEqual(all.length);
  }
});
test("a handover cannot borrow another project's approval, and risky composition fails closed",()=>{
  const p=planFor(0);
  expect(problems(planFor(3)).join()).toContain("08");
  expect(problems(reorder(p,[1,3,2,4,5]))).toEqual([]);
  expect(problems(reorder(p,[1,2,5,4,3])).length).toBe(2);
  expect(problems(reorder(p,[1,2,2]))).not.toEqual([]);
  expect(problems(reorder(p,[]))).not.toEqual([]);
  expect(problems(tune(p,list(p)[1]!,{owner:"it",hours:0}))).toHaveLength(2);
});
test("a version is a proposal until accepted and only identical prefixes can be carried",()=>{
  const initial=startingCases()[0]!;
  const plan=tune(initial.plan,list(initial.plan)[4]!,{manual:true,note:"增加夜班"});
  expect(impact(initial,plan).keep).toBe(4);
  const edit={kind:"propose",plan,message:"复查"} as const;
  const yes={kind:"adopt",message:"同意"} as const;
  expect(advance(initial,"ops",edit,1)).toBe(initial);
  const pending=advance(initial,"fde",edit,1);
  expect(advance(pending,"fde",yes,1)).toBe(pending);
  expect(advance(pending,"business",yes,0)).toBe(pending);
  expect(advance(pending,"business",{kind:"reject",message:"证据不足"},1).plan).toBe(initial.plan);
  const adopted=advance(pending,"business",yes,1);
  expect(adopted.version).toBe(2);expect(adopted.accepted).toHaveLength(4);
  expect(adopted.archive[0]?.accepted).toHaveLength(12);
  expect(current(adopted)?.manual).toBe(true);
  expect(exportPlan(pending)).not.toContain("增加夜班");
  expect(exportPlan(adopted)).toContain("增加夜班");
});
test("the sender cannot self-accept, clear a hold, or pass on a returned deliverable",()=>{
  const c=startingCases()[0]!;
  const submit={kind:"offer",message:"D-14"} as const;
  const approve={kind:"receive",message:"复核"} as const;
  const id="05.1";
  const sent=advance(c,"fde",submit,1,id);
  expect(advance(sent,"fde",approve,1,id)).toBe(sent);
  expect(advance(sent,"ops",approve,1,"05.2")).toBe(sent);
  const frozen=advance(sent,"it",{kind:"pause",message:"需补日志"},1,id);
  expect(advance(frozen,"ops",approve,1,id)).toBe(frozen);
  expect(advance(frozen,"fde",{kind:"resume",message:"尝试"},1,id)).toBe(frozen);
  const resumed=advance(frozen,"business",{kind:"resume",message:"补齐记录"},1,id);
  const returned=advance(resumed,"ops",{kind:"return",message:"补夜班"},1,id);
  expect(advance(returned,"ops",approve,1,id)).toBe(returned);
  expect(advance(returned,"fde",{...submit,message:" "},1,id)).toBe(returned);
  expect(exportPlan(returned)).not.toContain("D-14");
  expect(returned.log[0]?.action).toContain("补夜班");
});
test("all 30 tasks protect both sides and must be in the current version",()=>{
  let c=pilotCase("full",0);
  for(const t of list(c.plan)){
    const submit={kind:"offer",message:t.output} as const;
    expect(advance(c,t.reviewer,submit,1,t.id)).toBe(c);
    expect(advance(c,t.owner,submit,0,t.id)).toBe(c);
    const sent=advance(c,t.owner,submit,1,t.id);
    expect(advance(sent,t.owner,{kind:"receive",message:"自批"},1,t.id)).toBe(sent);
    c=advance(sent,t.reviewer,{kind:"receive",message:t.gate},1,t.id);
  }
  expect(c.accepted).toHaveLength(30);
});

test("the client can stop at evidence review without initiating release",()=>{
  const start=pilotCase("test",0,20);
  const offered=advance(start,"advisor",{kind:"offer",message:"结论"},1,"07.3");
  const stop={kind:"stop",message:"价值不足，保留现状"} as const;
  expect(advance(offered,"advisor",stop,1,"07.3")).toBe(offered);
  const final=advance(offered,"business",stop,1,"07.3");
  expect(current(final)).toBeUndefined();
  expect(final.stopped).toContain("价值不足");
  expect(advance(final,"advisor",{kind:"offer",message:"启动"},1,"08.1")).toBe(final);
  expect(exportPlan(final)).toContain("已终止");
});
