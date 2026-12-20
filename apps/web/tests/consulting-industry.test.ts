import {expect,test} from "vitest";
import { deliverables,functions,industries } from "@/components/preview/ai-transformation/industry-catalog";
import { catalog,spec,stepID } from "@/components/preview/ai-transformation/sop-catalog";
import { advance,current,exportPlan,industryCase,list,planFor,problems,reorder,tune } from "@/components/preview/ai-transformation/sop-model";
import { exportRound,initialJournal,judge,observation,revise,scenario,tasksFor } from "@/components/preview/ai-transformation/industry-model";

test("100 independent job questions and verification actions resolve to the 30 handoffs",()=>{
  expect(new Set(industries.map(c=>c.sector)).size).toBe(10);
  expect(new Set(industries.map(c=>c.stage)).size).toBe(10);
  expect(functions).toHaveLength(10);
  expect(deliverables).toHaveLength(10);
  for(const row of deliverables)expect(row).toHaveLength(catalog.length);
  expect(new Set(deliverables.flat()).size).toBe(100);
  const questions=industries.flatMap(c=>c.qs);
  expect(questions).toHaveLength(100);
  for(const field of ["ask","fix","test"] as const)expect(new Set(questions.map(q=>q[field])).size).toBe(100);
  const touched=new Set<string>();
  industries.forEach((c,i)=>{
    expect(c.qs).toHaveLength(10);
    expect(new Set(c.qs.map(q=>q.role)).size).toBe(10);
    expect(c.steps).toHaveLength(3);
    expect(list(planFor(0)).some(t=>t.id===c.revisit)).toBe(true);
    for(const q of c.qs){
      expect(q.ask.endsWith("？")).toBe(true);
      expect(c.steps[q.slot-1]).toBeDefined();
      touched.add(stepID(i+1,q.slot-1));
    }
  });
  expect(touched.size).toBe(30);
});

test("all industry templates are valid, fresh and preserve mandatory fields and authorities",()=>{
  const original=list(planFor(0));
  industries.forEach((c,i)=>{
    const n=i+1;
    const project=industryCase(n,c.company);
    expect(problems(project.plan)).toEqual([]);
    expect(current(project)?.id).toBe("01.1");
    expect(project.accepted).toEqual([]);
    expect(project.prior).toBeUndefined();
    expect(tasksFor(n)).toHaveLength(3);
    for(const t of list(project.plan)){
      const base=original.find(b=>b.id===t.id)!;
      if(t.mod!==n){expect(t).toEqual(base);continue;}
      expect(t.owner).toBe(base.owner);expect(t.reviewer).toBe(base.reviewer);
      expect(t.owner).not.toBe(t.reviewer);
      expect(t.limit).toContain(base.limit);
      expect(t.fields).toContain(base.fields);
      expect(t.fields).toContain(c.steps[t.index]!.add);
      expect(t.gate).toContain(spec(n).steps[t.index]!.gate);
      expect(t.consult).toBeTruthy();
      expect(exportPlan(project)).toContain(t.title);
    }
    expect(reorder(project.plan,project.plan.ids).industry).toBe(n);
  });
  expect(list(planFor(0))).toEqual(original);
  expect(()=>industryCase(0,"invalid")).toThrow();
  expect(catalog).toHaveLength(10);
});

test("tuning cannot change sector, self-accept or copy historical evidence",()=>{
  const p=industryCase(3,"夜班测试");
  const t=tasksFor(3)[1]!;
  const plan=tune(p.plan,t,{hours:t.hours+2});
  expect(list(plan).find(v=>v.id===t.id)?.title).toBe(t.title);
  expect(advance(p,"fde",{kind:"propose",message:"换行业",plan:{...plan,industry:2}},1)).toBe(p);
  const candidate=advance(p,"fde",{kind:"propose",message:"复查班次",plan},1);
  expect(advance(candidate,"fde",{kind:"adopt",message:"自己决定"},1)).toBe(candidate);
  expect(advance(candidate,"business",{kind:"adopt",message:"客户确认"},1).plan.industry).toBe(3);
});

test("a passing number with missing evidence never reaches review or approves a live step",()=>{
  for(const c of industries){
    expect(judge(c,scenario(c,"反例")).kind).toBe("return");
    expect(judge(c,scenario(c,"缺证")).kind).toBe("missing");
    expect(judge(c,scenario(c,"达标")).kind).toBe("review");
    expect(judge(c,{value:c.trial.threshold,evidence:true}).kind).toBe("review");
    expect(judge(c,{value:c.trial.threshold,evidence:false}).kind).toBe("missing");
  }
});

test("changing evidence resets the finding, exports stay scoped to one industry",()=>{
  let s=initialJournal();
  s=revise(s,{status:"已核对"});
  expect(observation(s,1,0).status).toBe("未核验");
  s=revise(revise(s,{remark:"独立案例 R11"}),{status:"已核对"});
  expect(exportRound(s,1)).toContain("独立案例 R11");
  expect(exportRound(s,2)).not.toContain("独立案例 R11");
  expect(observation(s,1,1).status).toBe("未核验");
  expect(observation(revise(s,{remark:"更换依据"}),1,0).status).toBe("未核验");
});
