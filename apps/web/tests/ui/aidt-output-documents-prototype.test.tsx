import { expect, it } from "vitest";
import { parseResearchPrintHtml } from "@/lib/research-print-preview";
import { aidtPrototypeSheetPages, type AidtPrintablePrototypeSnapshot } from "@/features/aidt/lib/aidt-prototype-print-preview";

it("exports every saved Design frame inside the edited sheet, including sandboxed HTML", async () => {
  const snapshot: AidtPrintablePrototypeSnapshot = { id: "v1", frames: ["首页", "详情"], prototype: [
    { id: "start", type: "button", props: { label: "原型首页入口" } },
    { id: "detail", type: "html", props: { html: "<main>原型详情内容</main>" } },
  ] };
  const paper = document.createElement("article");
  paper.innerHTML = '<header>小组最终展示板</header><main><p>已编辑的图稿说明</p><div data-aidt-native-prototype>屏幕中所选的帧</div></main><footer>小组甲 · V4</footer>';
  const pages = await aidtPrototypeSheetPages(snapshot,"展示板",paper,new AbortController().signal);
  expect(pages).toHaveLength(2);
  const [first, second] = pages.map(parseResearchPrintHtml);
  for (const page of [first!,second!]) {
    expect(page.querySelectorAll("[data-aidt-native-prototype] .wx-page")).toHaveLength(1);
    expect(page.querySelector("header")?.textContent).toBe("小组最终展示板");
    expect(page.body.textContent).toContain("已编辑的图稿说明");
    expect(page.body.textContent).not.toContain("屏幕中所选的帧");
    expect(page.querySelector("footer")?.textContent).toBe("小组甲 · V4");
  }
  expect(first!.querySelector(".wx-page h2")?.textContent).toContain("首页");
  expect(first!.querySelector(".wx-stage")?.textContent).toContain("原型首页入口");
  expect(second!.querySelector(".wx-page h2")?.textContent).toContain("详情");
  expect(second!.querySelector<HTMLIFrameElement>(".wx-stage iframe")?.srcdoc).toContain("原型详情内容");
  expect(paper.querySelector("[data-aidt-native-prototype]")?.textContent).toBe("屏幕中所选的帧");
  const cancelled = AbortSignal.abort();
  await expect(aidtPrototypeSheetPages(snapshot,"展示板",paper,cancelled)).rejects.toThrow("变化");
});
