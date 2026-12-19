import {
  ImageRun,
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  LineRuleType,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Tab,
  TabStopType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlignTable,
  WidthType,
} from "docx";
import { pngForGraphic } from "./graphics";
import type { Block, Paper, Graphic } from "./types";

const pageWidth = 11906,
  pageHeight = 16838,
  margin = 1134;
const width = pageWidth - 2 * margin;
const ink = "212828",
  muted = "586365";
const font = { ascii: "Arial", hAnsi: "Arial", eastAsia: "Microsoft YaHei", hint: "eastAsia" };
const spacing = (line: number, before = 0, after = 0) => ({
  line,
  lineRule: LineRuleType.EXACT,
  before,
  after,
});
const line = (color: string, size = 5, space = 0) => ({ style: BorderStyle.SINGLE, size, color, space });
const none = { style: BorderStyle.NONE, size: 0 };
const shade = (fill: string) => ({ type: ShadingType.CLEAR, color: "auto", fill });
const runs = (value: string, size = 24, color = ink, bold = false) =>
  value.split(/\r\n?|\n/).map((text, i) =>
    new TextRun({ text, break: i ? 1 : 0, size, color, bold, font, snapToGrid: false }),
  );
const dxa = (size: number) => ({ size, type: WidthType.DXA });

/** Native Word objects keep the complete report editable after download. */
export async function wordBlob(p: Paper): Promise<Blob> {
  const survey = p.kind === "survey";
  const accent = survey ? "843D53" : "22665F";
  const tint = survey ? "F9F1F4" : "EBF5F2";
  const kind = p.subtitle;
  const tabs = [{ type: TabStopType.RIGHT, position: width - 20 }];
  const header = new Header({
    children: [
      new Paragraph({
        spacing: spacing(290),
        tabStops: tabs,
        border: { bottom: line("D6DEDC", 6, 6) },
        children: [
          ...runs("WorkSpaceX", 20, accent, true),
          ...runs("    /    " + kind, 19, ink, true),
          new TextRun({ children: [new Tab()] }),
          ...runs(p.english ? "Internal" : "内部研究", 18, muted),
        ],
      }),
    ],
  });
  const footer = new Footer({
    children: [
      new Paragraph({
        spacing: spacing(290),
        tabStops: tabs,
        border: { top: line("D6DEDC", 6, 6) },
        children: [
          ...runs(kind + "    /    " + p.date, 18, muted),
          new TextRun({ children: [new Tab()] }),
          new TextRun({
            children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES],
            font,
            size: 18,
            color: accent,
          }),
        ],
      }),
    ],
  });
  const children: (Paragraph | Table)[] = [];
  const images = new Map<Graphic, Uint8Array>();
  for (const g of [p.cover, ...p.chapters.flatMap((c) => c.blocks)])
    if (g.kind === "graphic") images.set(g, await pngForGraphic(g));
  function art(g: Graphic) {
    if (g.title)
      children.push(
        new Paragraph({
          spacing: spacing(340, 100, 55),
          keepNext: true,
          children: runs(g.title, 22, ink, true),
        }),
      );
    children.push(
      new Paragraph({
        spacing: { before: 55, after: g.source ? 40 : 100, line: 240, lineRule: LineRuleType.AUTO },
        alignment: AlignmentType.CENTER,
        keepNext: !!g.source,
        children: [
          new ImageRun({
            type: "png",
            data: images.get(g)!,
            transformation: { width: 630, height: Math.round(g.height * 0.7) },
            altText: { name: g.title || kind, title: g.title || p.title, description: g.alt },
          }),
        ],
      }),
    );
    if (g.source)
      children.push(
        new Paragraph({ spacing: spacing(275, 40, 140), children: runs(g.source, 18, muted) }),
      );
  }
  function figure(block: Extract<Block, { kind: "table" }>) {
    const data = block;
    const weights = data.headers.map((_, i) => data.widths[i] || 100 / data.headers.length);
    const total = weights.reduce((a, b) => a + b, 0);
    const sizes = weights.map((w) => Math.round((width * w) / total));
    sizes[0]! += width - sizes.reduce((a, b) => a + b, 0);
    const numeric = data.headers.map((_, i) =>
      data.rows.every((r) => /^[\s\d,，.％%/+~—−–-]+(?:人|份|个百分点)?$/.test(r[i] || "")),
    );
    children.push(
      new Paragraph({
        spacing: spacing(345, 110, 105),
        keepNext: true,
        children: runs(block.title, 22, ink, true),
      }),
    );
    children.push(
      new Table({
        layout: TableLayoutType.FIXED,
        columnWidths: sizes,
        width: dxa(width),
        margins: { top: 78, bottom: 78, left: 115, right: 115 },
        borders: {
          top: none,
          bottom: line("CCD6D3"),
          left: none,
          right: none,
          insideHorizontal: line("DCE4E1", 4),
          insideVertical: none,
        },
        rows: [data.headers, ...data.rows].map(
          (row, i) =>
            new TableRow({
              tableHeader: i === 0,
              cantSplit: true,
              children: data.headers.map(
                (_, j) =>
                  new TableCell({
                    verticalAlign: VerticalAlignTable.CENTER,
                    width: dxa(sizes[j]!),
                    shading: shade(!i ? accent : i % 2 ? "F4F6F5" : "FFFFFF"),
                    children: [
                      new Paragraph({
                        spacing: spacing(295),
                        alignment: numeric[j] ? AlignmentType.RIGHT : AlignmentType.LEFT,
                        children: runs(row[j] || "", 20, i ? ink : "FFFFFF", i === 0),
                      }),
                    ],
                  }),
              ),
            }),
        ),
      }),
    );
    if (block.source)
      children.push(
        new Paragraph({
          spacing: spacing(275, 95, 155),
          children: runs(block.source, 18, muted),
        }),
      );
  }

  p.chapters.forEach((chapter, i) => {
    if (!i) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.TITLE,
          spacing: spacing(655, 0, 105),
          border: { bottom: none },
          children: runs(p.title, p.title.length > 21 ? 39 : 46, ink, true),
        }),
        new Paragraph({ spacing: spacing(350, 0, 95), children: runs(p.subtitle, 24, accent, true) }),
        new Paragraph({
          spacing: spacing(315, 0, 175),
          children: runs([p.audience, p.scope, p.date].filter(Boolean).join("    /    "), 20, muted),
        }),
      );
      art(p.cover);
      if (p.summary)
        children.push(
          new Paragraph({
            spacing: spacing(405, 65, 230),
            indent: { left: 220, right: 130 },
            border: { left: line(accent, 19, 9) },
            children: runs(p.summary, 24, ink, true),
          }),
        );
    }
    children.push(
      new Paragraph({
        pageBreakBefore: i > 0,
        keepNext: true,
        spacing: spacing(320, i === 0 ? 175 : 0, 55),
        children: runs(String(i + 1).padStart(2, "0") + "    /    " + chapter.label, 20, accent, true),
      }),
    );
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: spacing(505, 0, 205),
        keepNext: true,
        children: runs(chapter.title, chapter.title.length > 25 ? 30 : 34, ink, true),
      }),
    );
    for (const block of chapter.blocks) {
      if (block.kind === "graphic") {
        art(block);
        continue;
      }
      if (block.kind === "table") {
        figure(block);
        continue;
      }
      if (block.kind === "callout") {
        children.push(
          new Paragraph({
            shading: shade(tint),
            spacing: spacing(385, 130, 180),
            indent: { left: 145, right: 145 },
            children: runs(block.text, 23, accent, true),
          }),
        );
      } else if (block.kind === "h") {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            keepNext: true,
            spacing: spacing(375, 145, 90),
            children: runs(block.text, 26, accent, true),
          }),
        );
      } else {
        const note = block.kind === "note";
        children.push(
          new Paragraph({
            widowControl: true,
            spacing: spacing(note ? 310 : 380, 0, 145),
            children: runs(block.text, note ? 20 : 24, note ? muted : ink),
          }),
        );
      }
    }
  });
  const doc = new Document({
    creator: "WorkSpaceX",
    title: p.title,
    subject: kind,
    styles: {
      default: {
        document: {
          run: {
            font,
            color: ink,
            size: 24,
            language: { value: "zh-CN", eastAsia: "zh-CN" },
            snapToGrid: false,
          },
        },
        title: { run: { font, size: 46, bold: true, color: ink }, paragraph: { border: { bottom: none } } },
        heading1: { run: { font, size: 34, bold: true, color: ink } },
        heading2: { run: { font, size: 26, bold: true, color: accent } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: pageWidth, height: pageHeight },
            margin: { top: margin, bottom: margin, left: margin, right: margin, header: 535, footer: 535 },
          },
        },
        headers: { default: header },
        footers: { default: footer },
        children,
      },
    ],
  });
  return Packer.toBlob(doc);
}
