import {expect,test} from "vitest";
import { baseChoices,blueprint,defaultBrief,invalid,roster,route,titleFor } from "@/components/preview/ai-transformation/delivery-pack";
import { after,change,demo,exportLog,nextStep,outside,serial,start,type Command,type Delivery } from "@/components/preview/ai-transformation/delivery-model";

function cmd(d:Delivery,kind:Command["kind"],message="有依据"):Command{
 const id=nextStep(d)!.id;
 return {id,kind,seq:serial(d,id),message,proof:"T1",checked:true};
}
test("通用及十二个行业均保留三十步、独立验收与项目边界",()=>{
 for(let sector=0;sector<=12;sector++){
   const b={...defaultBrief(),sector};
   expect(invalid(b)).toEqual([]);
   expect(new Set(roster.map(m=>titleFor(b,m))).size).toBe(12);
   const rows=route(b);
   expect(rows).toHaveLength(30);
   expect(rows.filter(w=>w.custom)).toHaveLength([2,10].includes(sector)?3:sector?30:0);
   expect(rows.every(w=>w.owner!==w.reviewer&&w.owner!==w.witness&&w.reviewer!==w.witness&&w.check&&w.output&&w.input&&w.limit)).toBe(true);
 }
});
test("四种组合、缺依赖、越权建项、重名与空白方法模板",()=>{
 for(const p of baseChoices)expect(invalid({...defaultBrief(),ids:p.ids})).toEqual([]);
 const b={...defaultBrief(),name:"新客房",manual:[5],extra:{5:"保留测试标记"}};
 expect(start(b,"ops")).toBeUndefined();
 expect(start(b,"fde",[b.name])).toBeUndefined();
 expect(start({...b,ids:[1,5]},"fde")).toBeUndefined();
 expect(start({...b,sector:8,ids:[1,2,4]},"fde")?.trail).toEqual([]);
 expect(start({...b,sector:10,ids:[1,2,4]},"fde")).toBeUndefined();
 const plan=JSON.stringify(blueprint(b));
 for(const v of [b.site,b.name,b.extra[5],"沈知远","回执代码"])expect(plan).not.toContain(v);
 expect(route(b).filter(w=>w.mod===5||w.id==="09.2"||w.id==="09.3").every(w=>w.manual)).toBe(true);
});
test("现场补充、修订和过期请求均不能变成签认",()=>{
 let d=demo(12);
 const w=nextStep(d)!;
 expect(w.id).toBe("05.1");
 expect(change(d,w.owner,cmd(d,"consult"))).toBe(d);
 d=change(d,w.witness,cmd(d,"consult"));
 const first=cmd(d,"offer");
 expect(change(d,w.witness,first)).toBe(d);
 expect(change(d,w.owner,{...first,proof:" "})).toBe(d);
 d=change(d,w.owner,first);
 const stale=cmd(d,"receive");
 expect(change(d,w.owner,stale)).toBe(d);
 expect(change(d,w.reviewer,{...stale,checked:false})).toBe(d);
 d=change(d,w.reviewer,cmd(d,"return","失去替补"));
 d=change(d,w.owner,cmd(d,"offer","已完成修订"));
 expect(change(d,w.reviewer,stale)).toBe(d);
 d=change(d,w.reviewer,cmd(d,"receive"));
 expect(nextStep(d)?.id).toBe("05.2");
 expect(exportLog(d,"ops")).toContain("失去替补");
 expect(d.data.accepted.at(-1)?.receipt).toContain("r2");
});
test("项目加严条件需单独核对，不得只核对通用条件",()=>{
 let d=start({...defaultBrief(),extra:{1:"复演夜班"}},"fde")!;
 d=change(d,"advisor",cmd(d,"offer"));
 expect(change(d,"business",cmd(d,"receive"))).toBe(d);
 const next=change(d,"business",{...cmd(d,"receive"),local:true});
 expect(next.trail.at(-1)?.body).toContain("复演夜班");
});
test("试点决定可以停止，后续放行保持不可达",()=>{
 let d=demo(20);
 d=change(d,"advisor",cmd(d,"offer"));
 const stop=cmd(d,"stop");
 expect(change(d,"it",stop)).toBe(d);
 d=change(d,"business",stop);
 expect(nextStep(d)).toBeUndefined();
 expect(after(d)).toContain("停止");
 expect(d.data.accepted.some(a=>a.task.mod===8)).toBe(false);
});
test("酒店全程交接与隔离，撤权后只有酒店可以演练和接管",()=>{
 const blind=demo(25);
 expect(nextStep(blind)?.id).toBe("09.2");
 expect(outside(blind,"fde")).toBe(true);
 expect(exportLog(blind,"advisor")).toBe("");
 expect(change(blind,"fde",cmd(blind,"offer"))).toBe(blind);
 const done=demo(30);
 expect(after(done)).toContain("复盘完成");
 expect(done.trail.filter(t=>t.kind==="退回")).toHaveLength(4);
 expect(done.data.accepted).toHaveLength(30);
 const final=exportLog(done,"business");
 for(const expected of ["REL-r3","顾问点头","提示 0 次","净容量 4 小时"])expect(final).toContain(expected);
 expect(start(defaultBrief(),"fde")?.trail).toHaveLength(0);
});
