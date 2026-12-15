import type { ReportDocument } from "@/lib/research-report-document";
import { research as C } from "@repo/contracts";

export function reportSlides(report: ReportDocument) {
  const h = report.headings ?? C.guidedResearchReportFraming({topic:report.title, goal:report.summary, focus:report.introduction ?? ""}).headings;
  const slides: { title: string; body: string }[] = [];
  function append(title: string, body?: string) {
    if (!body?.trim()) return;
    const lines: string[] = [];
    // Keep Latin words and URLs intact. PowerPoint wraps long tokens itself.
    let used = 0;
    function flush() {
      if (lines.length) slides.push({title, body: lines.join("\n")});
      lines.length = 0;
      used = 0;
    }
    for (const line of body.replace(/\[(\d+)\]\(#research-reference-\1\)/g, "[$1]").split(/\r?\n/)) {
      const text = line.replace(/^#{1,6}\s+/, "").replace(/\*\*([^*]+)\*\*/g, "$1").trim();
      let row = "";
      let width = 0;
      for (const token of text.match(/[!-~]+|./gu) ?? []) {
        const size = /^[!-~]+$/.test(token) ? token.length : 2;
        if (row && width + size > 70) {
          lines.push(row);
          used++;
          if (used >= 8) flush();
          row = "";
          width = 0;
        }
        if (size > 70 && used + Math.ceil(size / 70) > 8) flush();
        row += token;
        width += size;
      }
      if (row) {
        lines.push(row);
        used += Math.ceil(width / 70);
        if (used >= 8) flush();
      }
    }
    flush();
  }
  append(h.summary, report.summary);
  append(h.introduction, report.introduction);
  report.sections.forEach((section, i) => append([i + 1, section.title].join(". "), section.body));
  append(h.conclusion, report.conclusion);
  append(h.references, report.references.map(r => "[" + r.number + "] " + r.title + "\n" + r.url).join("\n"));
  return slides;
}

export async function buildResearchDeck(report: ReportDocument) {
  const {default: PowerPoint} = await import("pptxgenjs");
  const deck = new PowerPoint();
  deck.layout = "LAYOUT_WIDE";
  deck.title = report.title;
  deck.author = "WorkSpaceX";
  const cover = deck.addSlide();
  cover.background = {color:"163C38"};
  cover.addText("WorkSpaceX    /    RESEARCH", {x:0.9,y:0.8,w:11,h:0.5,fontSize:16,color:"A7E7D8"});
  cover.addText(report.title, {x:0.9,y:2,w:11.5,h:3.5,fontSize:40,bold:true,color:"FFFFFF",fit:"shrink"});
  const pages = reportSlides(report);
  pages.forEach(({title,body}, i) => {
    const page = deck.addSlide();
    page.addText("WorkSpaceX     /     " + (i + 1) + "   —   " + pages.length, {x:0.8,y:0.4,w:11,h:0.35,fontSize:13,color:"07796B"});
    page.addText(title,{x:0.8,y:0.95,w:11.6,h:1,fontSize:29,color:"163C38",bold:true,fit:"shrink"});
    page.addText(body,{x:0.8,y:2.2,w:11.6,h:4.7,fontSize:19,color:"243B39",valign:"top",paraSpaceAfter:7,fit:"shrink"});
  });
  return deck;
}
