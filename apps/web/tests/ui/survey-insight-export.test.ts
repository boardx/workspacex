import JSZip from "jszip";
import { expect, it, vi } from "vitest";
import { manuscript } from "@/components/survey/insight/manuscript";
import type { Paper } from "@/components/survey/insight/types";
import { wordBlob } from "@/components/survey/insight/word";

// Only substitute the browser canvas rasterizer. The DOCX is packed and read back.
vi.mock("@/components/survey/insight/graphics", () => ({
  pngForGraphic: async () => Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  ),
}));

const paper: Paper = {
  kind: "survey", english: false, title: "服务体验", subtitle: "调查报告",
  audience: "客服部", scope: "全部渠道", date: "12 月",
  cover: { kind: "graphic", title: "", alt: "封面", height: 80, svg: "", source: "" },
  summary: "摘要一\r\n摘要二",
  chapters: [{
    label: "结论", title: "下一步",
    blocks: [
      { kind: "p", text: "正文一\n# 正文二\n\n下一段" },
      { kind: "callout", text: "提示一\r<提示二>" },
      { kind: "note", text: "备注\n===" },
      { kind: "table", title: "样本", headers: ["渠道", "人数"], rows: [["电话|短信\n回访", "12"]], widths: [70, 30], source: "" },
    ],
  }],
};

it("preserves Markdown hard breaks and quoted lines without creating headings, HTML or new table rows", () => {
  const text = manuscript(paper);
  expect(text).toContain("摘要一  \n摘要二");
  expect(text).toContain("正文一  \n\\# 正文二\n\n下一段");
  expect(text).toContain("> 提示一  \n> &lt;提示二&gt;");
  expect(text).toContain("备注  \n\\===");
  expect(text).toContain("| 电话\\|短信 回访 | 12 |");
});

it("writes native Word line breaks, including blank lines, instead of literal newlines in text runs", async () => {
  const blob = await wordBlob(paper);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
  const xml = await zip.file("word/document.xml")!.async("string");
  expect(xml).not.toMatch(/<w:t\b[^>]*>[^<]*[\r\n]/);
  const text = xml.replace(/<w:br\s*\/>/g, "\n").replace(/<[^>]+>/g, "");
  expect(text).toContain("摘要一\n摘要二");
  expect(text).toContain("正文一\n# 正文二\n\n下一段");
  expect(text).toContain("提示一\n&lt;提示二&gt;");
});
