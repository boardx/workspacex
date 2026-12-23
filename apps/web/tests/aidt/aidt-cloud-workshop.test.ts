import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/aidt-cloud/[[...path]]/route";
import { getCloudAidtStore } from "@/lib/aidt/cloud-aidt-store";

const store = getCloudAidtStore();
function post(path: string[], body: Record<string, unknown>) {
  return POST(new NextRequest("http://localhost/_aidt/api/" + path.join("/"), {
    method: "POST", body: JSON.stringify(body),
  }), { params: { path } });
}

describe("browser workshop payloads", () => {
  it("asks for the actual scene and problem instead of reusing the title and audience", () => {
    const { id, steps } = store.create({title: "云端示例"}).workshop;
    const audience = store.addStepMessage(id, 0, "果农")!;
    expect(steps[0]!.fields).toEqual({ 目标用户: "果农" });
    expect(audience.reply).toContain("场景");
    expect(audience.aiPowered).toBe(false);
    store.addStepMessage(id, 0, "凌晨在收购站排队");
    expect(steps[0]!.candidates).toBeNull();
    store.addStepMessage(id, 0, "不知道还要等多久");
    expect(steps[0]!.fields).toMatchObject({具体场景:"凌晨在收购站排队",遇到的问题:"不知道还要等多久"});
    expect(steps[0]!.candidates).toHaveLength(3);
    expect(steps[0]!.candidates?.join("")).not.toContain("云端示例");
    expect(steps[0]!.candidates?.[0]).toContain("不知道还要等多久");
    store.addStepMessage(id, 0, "自拟命题：怎样知道等候时间？");
    expect(steps[0]!.chosen).toBe("怎样知道等候时间？");
    expect(steps[0]!.canConfirm).toBe(true);
  });
  it("keeps labelled inputs separate and suggests a verbatim excerpt only", async () => {
    const {id,steps}=store.create({}).workshop;
    store.addStepMessage(id,0,"目标用户：学生，具体场景：午休，遇到的问题：排队太久");
    expect(steps[0]!.fields).toMatchObject({目标用户:"学生",具体场景:"午休",遇到的问题:"排队太久"});
    const transcript="问：午饭呢？\n答：等了十分钟，只好买面包。";
    const res=await post(["workshops",id,"steps","1","action"],{action:"suggest_quote_hint",transcript});
    const hint=await res.json();
    expect(hint.quote).toContain("十分钟");
    expect(transcript).toContain(hint.quote);
    expect(hint.aiPowered).toBe(false);
  });
  it("persists all flat feedback fields, iteration and sheets 6-2, 6-3",async()=>{
    const {id,steps,artifacts}=store.create({}).workshop;
    const path=["workshops",id,"steps","5","action"];
    store.addStepMessage(id,5,"判断出发时间");
    const empty=await post(path,{action:"save_feedback_grid",positive:" ",negative:""});
    expect(empty.status).toBe(422);
    expect(steps[5]!.canConfirm).toBe(false);
    const grid={positive:"字大",negative:"看不清时间",question:"更新了吗",newIdea:"加提醒"};
    const saved=await post(path,{action:"save_feedback_grid",...grid,improvements:"补上更新时间"});
    expect(saved.ok).toBe(true);
    expect(steps[5]!.feedbackGrid).toEqual(grid);
    expect(steps[5]!.fields["本轮改进"]).toBe("补上更新时间");
    expect(steps[5]!.canConfirm).toBe(true);
    const cards=[{index:8,html:"四象限"},{index:9,html:"迭代"}];
    await post(path,{action:"sync_artifacts",artifacts:cards});
    expect(artifacts.saved.slice(8)).toEqual(["四象限","迭代"]);
    await post(path,{action:"confirm_step",artifacts:cards});
    expect(store.get(id)?.artifacts.saved.slice(8)).toEqual(["四象限","迭代"]);
  });
  it("never falls back to another workshop for a missing project", async () => {
    const { workshop } = store.create({ title: "active workspace" });
    for (const suffix of [["report","generate"], ["report","fact"], ["steps","0","message"], ["steps","0","enter"]]) {
      const res = await post(["workshops","missing",...suffix], {message:"hello", value:"test"});
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain(workshop.id);
    }
    expect(workshop.report.markdown).toBeNull();
  });
  it("keeps all fact ids and identifies fast assembly accurately",async()=>{
    const {id,report}=store.create({}).workshop;
    for(const key of ["2.1","4.6","5.2"])
      await post(["workshops",id,"report","fact"],{id:key,value:"事实 "+key});
    expect(Object.keys(report.facts)).toEqual(["2.1","4.6","5.2"]);
    await post(["workshops",id,"report","generate"],{useLocalModel:false});
    expect(report.markdown).toContain("事实 4.6");
    expect(report.source).toBe("template-fast");
    expect((await post(["export","pdf"],{})).ok).toBe(false);
  });
});
