import React, { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Book, defaults, impact, metrics, sampleValues, toc } from "@/components/itv/studio/deep-book";
import { localAnalysis } from "@/components/itv/studio/deep-local";
import { studyFor, type Material } from "@/components/itv/studio/deep-model";

afterEach(cleanup);

function fixture() {
  const m: Material = {
    kind: "group",
    name: "首次入职",
    brief: "首日登记体验",
    version: 2,
    clips: [
      {
        key: "x",
        person: "P01",
        actor: "新员工",
        num: 1,
        scope: "common",
        questionId: "q",
        q: "第一次登记是什么时候？",
        txt: "我上周就提交了。",
        time: "00:13",
      },
      {
        key: "y",
        person: "P02",
        actor: "新人",
        num: 1,
        scope: "common",
        questionId: "q",
        q: "第一次登记是什么时候？",
        txt: "银行卡带错了，次日才登记。",
        time: "01:30",
      },
      {
        key: "z",
        person: "P02",
        actor: "新人",
        num: 2,
        scope: "personal",
        q: "后来怎么解决的？",
        txt: "我改用了手机银行。",
        time: "03:12",
        probe: "在哪找到的入口？",
        follow: "同事发我链接。",
        note: "下轮核实链接权限。",
      },
    ],
  };
  const a = localAnalysis(m.kind, m.clips, m.name, m.brief);
  a.summaryRefs = [3, 1];
  a.audit = [
    { n: 3, quote: "我改用了手机银行。", reading: "找到了另一种途径。", limit: "尚不清楚入口如何触达。" },
  ];
  return studyFor(m, a, false);
}
describe("深度访谈报告", () => {
  it("关联的编号来自原始回答，不受分析摘选次序影响", () => {
    const s = fixture();
    const view = render(
      <Book
        s={s}
        values={defaults}
        refs={({ title, refs }) => <span>{title + "[" + refs.join(",") + "]"}</span>}
      />,
    );
    expect(toc(s)[1]).toBe("跨访谈发现");
    expect(view.container.querySelectorAll(".part")).toHaveLength(9);
    expect(view.container.querySelector("#a3")?.textContent).toContain("P02");
    expect(view.container.querySelector("#a3")?.textContent).toContain("原句3[3]");
    expect(view.container.querySelector("#a1")).toBeNull();
    expect(view.container.querySelector("#source-1")?.textContent).toContain("共有题");
    const transcript = view.container.querySelector("#source-3")!;
    for (const value of [
      "专属题",
      "03:12",
      "后来怎么解决的？",
      "在哪找到的入口？",
      "同事发我链接。",
      "研究员备注",
      "下轮核实链接权限。",
    ]) {
      expect(transcript.textContent).toContain(value);
    }
    expect(toc({ ...s, sources: s.sources.slice(0, 1) })[1]).toBe("证据与判断");
  });
  it("情境可单选或对照，完整印刷版保留全部情境与长原文", () => {
    const s = fixture();
    const long = "第一行\n" + "第二行".repeat(2000) + "全文结束";
    s.sources[1]!.a = long;
    const view = render(<Book s={s} values={defaults} />);
    const scenarios = () => view.container.querySelectorAll(".scene");
    expect(scenarios()).toHaveLength(1);
    fireEvent.click(screen.getByTestId("scenario-1"));
    expect(scenarios()[0]?.textContent).toContain(s.analysis.scenes[1]!.observation);
    fireEvent.click(screen.getByTestId("scenario-all"));
    expect(scenarios()).toHaveLength(s.analysis.scenes.length);
    fireEvent.click(screen.getByTestId("scenario-0"));
    view.rerender(<Book s={s} values={sampleValues} print />);
    expect(view.container.querySelectorAll(".sheet")).toHaveLength(9);
    expect(scenarios()).toHaveLength(s.analysis.scenes.length);
    expect(view.container.textContent).toContain(long);
    expect(view.container.querySelector(".pg0 .footnote")?.textContent).toContain(
      "[3]　P02　“我改用了手机银行。”",
    );
    expect(view.container.querySelector(".pg0 .footnote")?.textContent).toContain(
      "[1]　P01　“我上周就提交了。”",
    );
    expect(view.container.querySelector("input,button,[id^=chapter]")).toBeNull();
    view.rerender(<Book s={s} values={sampleValues} print brief />);
    expect(view.container.querySelectorAll(".sheet")).toHaveLength(1);
    expect(view.container.textContent).not.toContain(long);
    expect(view.container.textContent).toContain("决策简报");
  });
});
describe("独立试算", () => {
  it("初次显示不填入演示数据，试算可恢复、校验和清空", () => {
    const s = fixture();
    function Page() {
      const [values, setValues] = useState(defaults);
      return <Book s={s} values={values} onValues={setValues} />;
    }
    const { container } = render(<Page />);
    const calc = within(container.querySelector<HTMLElement>("#chapter5")!);
    const input = calc.getByRole<HTMLInputElement>("textbox", { name: "仅新版通过" });
    expect(input.value).toBe("");
    expect(calc.queryByRole("alert")).toBeNull();
    fireEvent.click(calc.getByText("填入示例"));
    expect(input.value).toBe(sampleValues[1]);
    expect(calc.getByText(/示例数据/)).toBeTruthy();
    fireEvent.change(input, { target: { value: "-1" } });
    expect(calc.getByRole("alert")).toBeTruthy();
    expect(calc.queryByText(/个百分点/)).toBeNull();
    fireEvent.click(calc.getByText("清空"));
    expect(input.value).toBe("");
    expect(calc.queryByRole("alert")).toBeNull();
    expect(defaults).toEqual(["", "", "", ""]);
  });
  it("分母、净变化和损益临界点使用同一批任务", () => {
    const m = metrics(["1", "3", "1", "5"])!;
    expect(m).toMatchObject({ n: 10, before: "20.0%", after: "40.0%", diff: 2, delta: "+20.0" });
    expect(impact(m)).toContain("3 倍");
    expect(impact(metrics(["1", "0", "0", "0"])!)).toContain("重合");
    expect(impact(metrics(["1", "0", "1", "0"])!)).toContain("没有任务被挽回");
    expect(impact(metrics(["1", "1", "0", "0"])!)).toContain("没有观测到回退");
    expect(metrics(["0", "0", "1", "999999"])?.delta).toBe("-0.000100");
  });
  it("缺项、负值、非法字符和零样本不生成结果", () => {
    for (const invalid of [
      ["1", "2", "3"],
      ["0", "0", "0", "0"],
      ...["", "-1", "1.1", "1e3", "1000000"].map((x) => ["2", "0", "0", x]),
    ])
      expect(metrics(invalid)).toBeNull();
  });
});
