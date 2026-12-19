import { expect, test, type Page } from "@playwright/test";

const home="/preview/ai-transformation?view=cases";
const examples=[
 [7,"education","迁移","教学"],[4,"manufacturing","目录","资料"],[11,"retail","自提","手持机"],
 [12,"trade","装箱","原文"],[1,"dining","备餐","餐"],[3,"warehouse","错分","班"],
 [6,"software","帮助","版本"],[8,"venue","展","平板"],[9,"property","自营","园"],
] as const;
async function shot(p:Page,key:string){
 if(!process.env.WSX_PREVIEW_SHOTS)return;
 await p.evaluate(()=>document.fonts.ready);
 await p.screenshot({path:process.env.WSX_PREVIEW_SHOTS+"/sector-"+key+".png",animations:"disabled"});
}
async function layout(p:Page){
 const colors=await p.locator(".sx-hero").evaluate(el=>{
   function luminance(rgb:string){
     const xs=rgb.match(/[\d.]+/g)!.slice(0,3).map(Number);
     const values=xs.map(v=>{const s=v/255;return s<=0.04045?s/12.92:((s+.055)/1.055)**2.4});
     return values[0]!*.2126+values[1]!*.7152+values[2]!*.0722;
   }
   const ctx=document.createElement("canvas").getContext("2d")!;
   const toRgb=(color:string)=>{
      ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
      return Array.from(ctx.getImageData(0,0,1,1).data).join(",");
   };
   const bg=getComputedStyle(el).backgroundColor;
   const a=luminance(toRgb(bg)),b=luminance(toRgb(getComputedStyle(el.querySelector("h2")!).color));
   return [bg!=="rgba(0, 0, 0, 0)",(Math.max(a,b)+.05)/(Math.min(a,b)+.05)>4.5,document.documentElement.scrollWidth<=innerWidth];
 });
 expect(colors).toEqual([true,true,true]);
}
test("九个行业选择、岗位质疑、证据失效与屏幕可读性",async({page:p})=>{
 test.setTimeout(100000);
 const at=(s:string)=>p.getByTestId(s),click=(s:string)=>at(s).click();
 await p.goto(home);
 await at("sx-studio").waitFor();
 for(const width of [1440,1280,1024,768,375]){
  await p.setViewportSize({width,height:width===1440?1050:900});
  await layout(p);
  if(width===1440||width===375)await shot(p,String(width));
 }
 for(const [id,,label] of examples){
  await click("sx-tab-"+id);await expect(at("sx-story")).toContainText(label);
  await layout(p);
  await expect(at("sx-result")).toContainText("未达标");
  await click("sx-value-1");await expect(at("sx-result")).toContainText("缺少");
  await click("sx-proof");await expect(at("sx-result")).toContainText("人工复核");
  await at("sx-value").fill("");await expect(at("sx-result")).toContainText("取值范围");
  await expect(at("sx-proof")).toHaveAttribute("aria-pressed","false");
  await click("sx-role-9");await expect(at("sx-ask")).toContainText("复验");
 }
});
for(const [id,slug,title,key] of examples){
 test(title+" · 全新开案、对照、接管与完整交付",async({page:p})=>{
  test.setTimeout(60000);
  const at=(s:string)=>p.getByTestId(s),click=(s:string)=>at(s).click();
  await p.setViewportSize({width:1280,height:960});
  await p.goto(home+"&sector="+slug);
  await expect(at("sx-tab-"+id)).toHaveAttribute("aria-pressed","true");
  if(id===7){await click("hx-nav-map");await expect(at("hx-sheet-view")).toContainText("东校区");await click("hx-nav-cases")}
  await click("sx-prepare");await expect(at("hx-name")).toHaveValue(new RegExp(title));
  await click("hx-create");await click("hx-commit");await expect(at("hx-phases")).toContainText("0 / 30");
  await click("hx-nav-cases");await click("sx-try");await expect(at("hx-phases")).toContainText("12 / 30");
  if(id===12||id===11)await shot(p,slug);
  await click("hx-swap");await expect(at("hx-evidence")).toContainText("普通情境");
  await click("hx-nav-cases");await click("sx-at-25");await expect(at("hx-scene")).toContainText("09.2");
  await expect(at("hx-ai")).toContainText("本步由人完成");
  await click("hx-actor");await expect(at("hx-person-fde")).toBeDisabled();await p.keyboard.press("Escape");
  await click("hx-nav-cases");await click("sx-at-30");await expect(at("hx-sheet-view")).toContainText("客户已确认接管");
  await expect(at("hx-sheet-view")).toContainText(key);await expect(at("hx-sheet-view")).toContainText("30 / 30");
  if(id===4)await shot(p,"ledger");
  await click("hx-projects");await click("hx-project-"+(id===7?2:1));await expect(at("hx-phases")).toContainText("0 / 30");
  await click("hx-nav-cases");await click("sx-role-9");await click("sx-jump");await expect(at("hx-phases")).toBeVisible();
 });
}
