import { expect, test } from "vitest";
import { dossiers } from "@/components/preview/ai-transformation/sector-material";
import { judge, measurement, questionsFor } from "@/components/preview/ai-transformation/sector-catalog";
import { baseChoices, blueprint, briefFor, invalid, roster, route, titleFor } from "@/components/preview/ai-transformation/delivery-pack";
import { change, demo, exportLog, nextStep, outside, start } from "@/components/preview/ai-transformation/delivery-model";

test("九个项目的场景、输入、成果、组织和四种组合可追溯",()=>{
 expect(dossiers.map(f=>f.id)).toEqual([7,4,11,12,1,3,6,8,9]);
 expect(new Set(dossiers.map(f=>f.slug)).size).toBe(9);
 for(const f of dossiers){
  const b=briefFor(f.id),all=route(b);
  expect(f.rows).toHaveLength(30);
  expect(new Set(all.map(w=>w.source)).size).toBe(30);
  expect(new Set(roster.map(m=>titleFor(b,m))).size).toBe(12);
  expect(new Set(questionsFor(f).map(q=>q.role)).size).toBe(10);
  for(const q of questionsFor(f))expect(q.ask&&q.fix&&q.test&&all[q.index]).toBeTruthy();
  for(const p of baseChoices){
    const draft={...b,ids:p.ids,extra:{1:"只在本机构"}};
    expect(invalid(draft)).toEqual([]);
    expect(start(draft,"fde")?.trail).toEqual([]);
    expect(route(draft).map(w=>w.title)).toEqual(all.filter(w=>p.ids.includes(w.mod)).map(w=>w.title));
    const portable=JSON.stringify(blueprint(draft));
    for(const text of [b.site,"只在本机构",f.rows[0]![2],"模拟回执"])expect(portable).not.toContain(text);
  }
  for(const w of all){
    expect(w.custom&&w.source&&w.sample&&w.check&&w.failure&&w.limit).toBeTruthy();
    expect(w.method+w.gate+w.limit).not.toMatch(/坐席|FDE 旁观/);
    expect(w.manual).toBe(["09.2","09.3"].includes(w.id));
  }
 }
});
test.each(dossiers)("$label 从委托、退回、撤权到复盘，试点可叫停",f=>{
 const d=demo(30,f.id),blind=demo(25,f.id);
 expect(d.data.accepted).toHaveLength(30);
 expect(d.trail.filter(x=>x.kind==="退回").map(x=>x.id)).toEqual(["05.1","06.2","08.2","09.2"]);
 expect(nextStep(blind)?.manual).toBe(true);
 expect(outside(blind,"advisor")).toBe(true);
 expect(exportLog(d,"fde")).toBe("");
 const read=exportLog(d,"business");
 for(const row of f.rows)expect(read).toContain(row[2]);
 expect(read).not.toContain("房态");
 const pilot=demo(20,f.id);
 const a=change(pilot,"advisor",{kind:"offer",proof:"P",message:"复验后停止",seq:1,id:"07.3"});
 const stop=change(a,"business",{kind:"stop",message:"保留人工",seq:1,id:"07.3"});
 expect(nextStep(stop)).toBeUndefined();
 expect(stop.data.accepted.some(x=>x.task.mod>7)).toBe(false);
});
test("行业指标的正反方向、范围和缺证分开判断",()=>{
 for(const f of dossiers){
  const m=measurement(f);
  expect(judge(f,String(m.adverse),true)).toContain("未达标");
  expect(judge(f,String(m.good),false)).toContain("缺少");
  expect(judge(f,String(m.threshold),true)).toContain("人工复核");
  expect(judge(f,String(m.good),true)).toContain("人工复核");
  for(const v of ["","1.2","1e3","-101",String(m.max+1)])expect(judge(f,v,true)).toContain("取值范围");
 }
});
