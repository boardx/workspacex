import { surveyRuntimeMessages, surveyReportImageMissingMessage } from "@/lib/survey/runtime-error-copy";
import type { survey } from "@repo/contracts";
import { surveyReportShareBlockedReason } from "@repo/contracts/survey-report";
import { reportChartSvg } from "./report-chart";
import { reportFileTitle, reportNumber } from "./report-format";
import { surveyInsightAction, surveySampleNotice } from "./report-sample-qualification";

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timeout = setTimeout(
      () => reject(new Error(surveyRuntimeMessages.reportImageTimeout)),
      8000,
    );
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.onload = () => {
      clearTimeout(timeout);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timeout);
      reject(new Error(surveyRuntimeMessages.reportImageLoad));
    };
    image.src = url;
  });
}
async function rasterImage(url: string) {
  const image = await loadImage(url);
  const scale = Math.min(
    1,
    600 / image.naturalWidth,
    740 / image.naturalHeight,
  );
  const width = Math.max(1, Math.round(image.naturalWidth * scale)),
    height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(surveyRuntimeMessages.reportCanvasUnavailable);
  try {
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = Uint8Array.from(
      atob(canvas.toDataURL("image/png").split(",")[1]!),
      (c) => c.charCodeAt(0),
    );
    return { data, width, height };
  } catch {
    throw new Error(surveyRuntimeMessages.reportImageConversion);
  }
}

/** Build the entire document before triggering download, so failures never create partial files. */
export async function buildSurveyReportWord(
  report: survey.CompiledSurveyReport,
): Promise<Blob> {
  const shareBlockedReason = surveyReportShareBlockedReason(report);
  if (shareBlockedReason) throw new Error(shareBlockedReason);
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    TableLayoutType,
    WidthType,
    HeadingLevel,
    ImageRun,
    PageBreak,
  } = await import("docx");
  const wordPage = { width: 11906, height: 16838, margin: 1134 };
  const bodyWidth = wordPage.width - wordPage.margin * 2;
  const children: (
    | InstanceType<typeof Paragraph>
    | InstanceType<typeof Table>
  )[] = [];
  const paragraph = (
    text: string,
    heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel],
  ) =>
    children.push(
      new Paragraph({
        children: text
          .split("\n")
          .map(
            (line, i) =>
              new TextRun({ text: line, ...(i ? { break: 1 } : {}) }),
          ),
        heading,
        spacing: { after: 160 },
        ...(heading ? { keepNext: true } : {}),
      }),
    );
  paragraph(report.title, HeadingLevel.TITLE);
  if (report.sampleSummary) {
    const { total, pendingReview, excluded, included } = report.sampleSummary;
    paragraph(`样本口径：总答卷 ${total} · 待复核 ${pendingReview} · 已排除 ${excluded} · 纳入分析 ${included}`);
  }
  const notice = surveySampleNotice(report.sampleSummary?.included);
  if (notice) {
    paragraph(notice.label, HeadingLevel.HEADING_2);
    paragraph(notice.text);
  }
  for (const section of report.sections) {
    paragraph(section.title, HeadingLevel.HEADING_1);
    for (const insight of section.analysis ?? []) {
      const action = surveyInsightAction(report, section, insight);
      paragraph(insight.title, HeadingLevel.HEADING_2);
      paragraph(insight.evidence);
      if (action) paragraph(`${action.label}${action.text}`);
    }
    if (!section.blocks.length) paragraph("本章尚无内容");
    for (const block of section.blocks) {
      if (block.type === "page-break") {
        children.push(new Paragraph({ children: [new PageBreak()] }));
        continue;
      }
      paragraph(block.title, HeadingLevel.HEADING_2);
      if (!["text", "image"].includes(block.type))
        paragraph(`样本策略：${block.samplePolicy === "all" ? "全部已纳入答卷" : "仅正常质量答卷"} · 实际样本量 ${block.sampleSize ?? "未记录"}`);
      if (block.text) paragraph(block.text);
      let image: Awaited<ReturnType<typeof rasterImage>> | undefined;
      if (block.type === "image") {
        if (!block.imageUrl)
          throw new Error(surveyReportImageMissingMessage(block.title));
        image = await rasterImage(block.imageUrl);
      } else if (
        ["bar", "radar", "line"].includes(block.type) &&
        block.rows.length
      ) {
        const svg = reportChartSvg(block);
        const url = URL.createObjectURL(
          new Blob([svg], { type: "image/svg+xml" }),
        );
        try {
          image = await rasterImage(url);
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      if (image)
        children.push(
          new Paragraph({
            children: [
              new ImageRun({
                type: "png",
                data: image.data,
                altText: { name: block.title, description: block.caption || block.title },
                transformation: { width: image.width, height: image.height },
              }),
            ],
          }),
        );
      if (block.caption) paragraph(block.caption);
      if (!["text", "image"].includes(block.type)) {
        if (block.answerTexts?.length) {
          for (const answer of block.answerTexts) {
            paragraph(answer.label);
            paragraph(answer.value);
          }
        } else if (!block.rows.length) paragraph("暂无可展示数据");
        else if (block.type === "metric") {
          for (const row of block.rows) paragraph(`${[row.label, row.group].filter(Boolean).join(" · ")}：${reportNumber(row.value)}（有效样本 ${row.count}）`);
        } else if (["table", "gap", "bar", "line", "radar"].includes(block.type)) {
          const values = [
            [
              "指标",
              "数值",
              "有效样本",
              ...(block.type === "gap" ? ["目标", "差距"] : []),
            ],
            ...block.rows.map((row) => [
              [row.label, row.group].filter(Boolean).join(" · "),
              reportNumber(row.value),
              String(row.count),
              ...(block.type === "gap"
                ? [
                    row.target === undefined
                      ? "未设置"
                      : reportNumber(row.target),
                    row.gap === undefined ? "无法计算" : reportNumber(row.gap),
                  ]
                : []),
            ]),
          ];
          const numericColumns = values[0]!.length - 1;
          const labelWidth = Math.round(bodyWidth * (block.type === "gap" ? 0.4 : 0.6));
          const numericWidth = Math.floor((bodyWidth - labelWidth) / numericColumns);
          const columnWidths = [labelWidth, ...Array.from({ length: numericColumns }, (_, index) =>
            index === numericColumns - 1
              ? bodyWidth - labelWidth - numericWidth * (numericColumns - 1)
              : numericWidth,
          )];
          children.push(
            new Table({
              width: { size: bodyWidth, type: WidthType.DXA },
              layout: TableLayoutType.FIXED,
              columnWidths,
              rows: values.map(
                (cells, i) =>
                  new TableRow({
                    tableHeader: i === 0,
                    children: cells.map(
                      (text, column) =>
                        new TableCell({
                          width: { size: columnWidths[column]!, type: WidthType.DXA },
                          children: [new Paragraph(text)],
                        }),
                    ),
                  }),
              ),
            }),
          );
        }
      }
      [...block.issues, ...(block.warnings ?? [])].forEach((paragraphText) =>
        paragraph(paragraphText),
      );
    }
  }
  return Packer.toBlob(
    new Document({
      title: report.title,
      styles: {
        default: { document: { run: { font: "Noto Sans SC", size: 22 } } },
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: wordPage.width, height: wordPage.height },
              margin: { top: wordPage.margin, bottom: wordPage.margin, left: wordPage.margin, right: wordPage.margin },
            },
          },
          children,
        },
      ],
    }),
  );
}
export async function exportSurveyReportWord(
  report: survey.CompiledSurveyReport,
) {
  const blob = await buildSurveyReportWord(report),
    url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${reportFileTitle(report.title)}.docx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Isolated native print uses the whole report, not a screenshot of the scroll viewport. */
export async function printSurveyReport(
  reportRoot: HTMLElement,
  report?: survey.CompiledSurveyReport,
  isCurrent?: () => boolean,
): Promise<void> {
  const shareBlockedReason = report && surveyReportShareBlockedReason(report);
  if (shareBlockedReason) throw new Error(shareBlockedReason);
  if (reportRoot.querySelector("[data-report-image-error]"))
    throw new Error(surveyRuntimeMessages.reportPrintIncomplete);
  const frame = document.createElement("iframe");
  frame.title = "调研报告 PDF";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  document.body.append(frame);
  const imageUrls: string[] = [];
  const cleanup = () => {
    imageUrls.forEach((url) => URL.revokeObjectURL(url));
    frame.remove();
  };
  try {
    const target = frame.contentDocument,
      view = frame.contentWindow;
    if (!target || !view) throw new Error(surveyRuntimeMessages.reportPrintUnavailable);
    const report = target.importNode(reportRoot, true);
    report
      .querySelectorAll("[data-report-ui],button,input,textarea,script")
      .forEach((node) => node.remove());
    const style = target.createElement("style");
    style.textContent =
      '@page{size:A4;margin:20mm}body{font:11pt/1.8 "Noto Sans SC",sans-serif;color:#111}article{padding:0!important}h1{font-size:22pt}h2{font-size:17pt;margin-top:22pt}h3{font-size:13pt}h1,h2,h3{break-after:avoid}p{white-space:pre-wrap;orphans:3;widows:3}table{width:100%;border-collapse:collapse;font-size:10pt}th,td{padding:6pt;border-bottom:1px solid #bbb;text-align:left}tr,figure,svg{break-inside:avoid}thead{display:table-header-group}svg,img{max-width:100%;height:auto}svg{width:100%;color:#222}figcaption,ul{font-size:10pt}[data-page-break]{break-after:page}[data-report-block]{margin-bottom:20pt}';
    target.head.append(style);
    target.body.append(report);
    target.title = reportRoot.querySelector("h1")?.textContent ?? "调研报告";
    // Replace external sources with self-contained pixels before opening the print dialog.
    for (const image of Array.from(report.querySelectorAll("img"))) {
      const pixels = await rasterImage(image.src);
      const blob = new Blob([pixels.data], { type: "image/png" });
      const url = URL.createObjectURL(blob);
      imageUrls.push(url);
      image.src = url;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error(surveyRuntimeMessages.reportPrintImageLoad));
        if (image.complete && image.naturalWidth) resolve();
      });
    }
    await target.fonts?.ready;
    view.addEventListener("afterprint", cleanup, { once: true });
    // Hidden frames can suspend animation callbacks indefinitely. Yield a bounded
    // task after fonts and images are ready; native print performs final layout.
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    if (isCurrent && !isCurrent()) {
      cleanup();
      return;
    }
    view.focus();
    view.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}
