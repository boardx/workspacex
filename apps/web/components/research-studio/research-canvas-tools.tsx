"use client";
import * as React from "react";
import { ChevronDown, Copy, Link2, PanelsTopLeft, ChartColumn, Layers, Podcast, FileQuestion, Presentation, Download } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import type { ReportDocument } from "@/lib/research-report-document";
import type { PaperView } from "./research-paper";

const formats = { page: PanelsTopLeft, chart: ChartColumn, quiz: FileQuestion, cards: Layers, audio: Podcast, slides: Presentation };
type Format = keyof typeof formats;
type Props = {
  report: ReportDocument | null;
  files: React.ReactNode;
  view: PaperView;
  views: [PaperView, string][];
  select: (view: PaperView) => void;
  prompt: (value: string) => void;
};

function downloadPage(report: ReportDocument) {
  const page = document.implementation.createHTMLDocument(report.title);
  page.head.insertAdjacentHTML("afterbegin", '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">');
  page.body.style.cssText = "margin:3rem auto;padding:0 5%;max-width:800px;font:17px/1.8 system-ui;white-space:pre-wrap;overflow-wrap:anywhere";
  function add(tag: string, text?: string) {
    if (!text) return;
    const el = page.createElement(tag);
    el.textContent = text;
    page.body.append(el);
  }
  add("h1", report.title);
  add("p", report.summary);
  add("p", report.introduction);
  report.sections.forEach(section => { add("h2", section.title); add("p", section.body); });
  add("p", report.conclusion);
  report.references.forEach(ref => add("p", `[${ref.number}] ${ref.title} ${ref.url}`));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["<!doctype html>", page.documentElement.outerHTML], { type: "text/html" }));
  link.download = report.title + ".html";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Material({ report, format }: { report: ReportDocument; format: Format }) {
  const { t, locale } = useI18n();
  const [index, setIndex] = React.useState(0);
  const [answer, setAnswer] = React.useState("");
  const [reading, setReading] = React.useState(false);
  const current = report.sections[index];
  const speaking = React.useRef(false);
  React.useEffect(() => () => { if (speaking.current) window.speechSynthesis.cancel(); }, []);
  if (format === "page") return <><h3>{report.title}</h3><p>{report.summary}</p><button onClick={() => downloadPage(report)}><Download/>{t("research.canvas.download")}</button></>;
  if (format === "audio") return <><p>{report.summary}</p>
    <button disabled={!report.summary} onClick={() => {
      if (reading) { window.speechSynthesis.cancel(); speaking.current = false; setReading(false); return; }
      const speech = new SpeechSynthesisUtterance(report.summary);
      speech.lang = locale;
      speech.onend = speech.onerror = () => { speaking.current = false; setReading(false); };
      speaking.current = true; setReading(true); window.speechSynthesis.speak(speech);
    }}>{t(reading ? "research.canvas.stop" : "research.canvas.play")}</button></>;
  if (format === "chart") {
    const max = Math.max(1, ...report.sections.map(s => s.body.length));
    return <><p>{t("research.canvas.length")}</p>{report.sections.map(s => <div key={s.sectionId}>{s.title} · {s.body.length}<meter className="block w-full" aria-label={s.title} value={s.body.length} max={max}/></div>)}</>;
  }
  if (!current) return null;
  return <>
    {format === "quiz" ? <>
      <p>{t("research.canvas.match")}</p><blockquote>{current.body.slice(0, 150)}</blockquote>
      {[...report.sections].sort((a,b) => a.title.localeCompare(b.title)).map(s => <button key={s.sectionId} onClick={() => setAnswer(s.sectionId)}>{s.title}</button>)}
      {answer && <p role="status">{t(answer === current.sectionId ? "research.canvas.correct" : "research.canvas.again")}</p>}
    </> : <><h3>{current.title}</h3>
      {format === "cards" ? <details key={index}><summary>{t("research.canvas.flip")}</summary>{current.body}</details> : <p className="whitespace-pre-wrap">{current.body}</p>}</>}
    <div className="flex items-center justify-between"><button disabled={!index} onClick={() => {setIndex(index-1);setAnswer("");}}>←</button>
      {index+1} / {report.sections.length}
      <button disabled={index+1===report.sections.length} onClick={() => {setIndex(index+1);setAnswer("");}}>→</button></div>
  </>;
}

export function ResearchCanvasTools({report, files, view, views, select, prompt}:Props) {
  const { t } = useI18n();
  const [menu, setMenu] = React.useState("");
  const [format, setFormat] = React.useState<Format>();
  const [notice, setNotice] = React.useState("");
  const root = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!menu) return;
    function close(e: Event) { if (!root.current?.contains(e.target as Node)) setMenu(""); }
    document.addEventListener("pointerdown",close);
    document.addEventListener("focusin",close);
    return () => {document.removeEventListener("pointerdown",close);document.removeEventListener("focusin",close);};
  },[menu]);
  React.useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(()=>setNotice(""),2500);
    return () => window.clearTimeout(id);
  },[notice]);
  function dropdown(key:"contents"|"share"|"create", children:React.ReactNode) {
    return <div className={'canvas-'+key} onKeyDown={event=>{
      if(event.key==="Escape"){setMenu("");event.currentTarget.querySelector("button")?.focus();}
    }}>
      <button type="button" data-testid={'canvas-'+key} aria-expanded={menu===key} onClick={()=>setMenu(menu===key?"":key)}>{t(`research.canvas.${key}`)}<ChevronDown/></button>
      <div hidden={menu!==key} className="canvas-pop">{children}</div>
    </div>;
  }
  function jump(view:PaperView,id?:string){
    setMenu("");select(view);
    requestAnimationFrame(()=>{
      const paper = root.current?.closest(".research-paper") as HTMLElement | null;
      paper?.focus({preventScroll:true});
      if(id)paper?.querySelector<HTMLElement>("#research-report-"+id)?.scrollIntoView({block:"start"});
    });
  }
  async function copy(value:string){
    setMenu("");
    try {await navigator.clipboard.writeText(value); setNotice(t("research.canvas.copied"));}
    catch {setNotice(t("research.canvas.failed"));}
  }
  return <div className="canvas-tools" ref={root}>
    {dropdown("contents",<>
      <div role="group" aria-label={t("research.canvas.view")}>
        {views.map(([v,label]) => <button key={v} aria-pressed={v === view} onClick={() => jump(v)}>{label}</button>)}
      </div>
      {report && <><hr/><button onClick={()=>jump("output","summary")}>{report.title}</button>
        {report.sections.map((s,i)=><button className="canvas-chapter" key={s.sectionId} onClick={()=>jump("output","section-"+i)}>{s.title}</button>)}</>}
    </>)}
    {report && dropdown("share",<>
      <button onClick={()=>copy(location.origin+location.pathname)}><Link2/>{t("research.canvas.link")}</button>
      <button onClick={()=>copy([report.title,report.summary,report.introduction,...report.sections.flatMap(s=>[s.title,s.body]),report.conclusion,...report.references.map(r=>r.title+" "+r.url)].filter(Boolean).join("\n\n"))}><Copy/>{t("research.canvas.copy")}</button>
      <div data-formats>{files}</div>
    </>)}
    {report && dropdown("create",<>
      {(Object.keys(formats) as Format[]).map(key=>{
        const Icon=formats[key];
        return <button key={key} disabled={key==="audio"?typeof window==="undefined"||!("speechSynthesis" in window):key!=="page"&&!report.sections.length} onClick={()=>{setMenu("");setFormat(key);}}><Icon/>{t(`research.canvas.${key}`)}</button>;
      })}
      <form onSubmit={e=>{e.preventDefault();const value=String(new FormData(e.currentTarget).get("request")).trim();if(value){setMenu("");prompt(value);}}}>
        <fieldset><legend>{t("research.canvas.custom")}</legend><input name="request" aria-label={t("research.canvas.custom")}/></fieldset>
      </form>
    </>)}
    {notice && <output>{notice}</output>}
    {format && report && <Dialog open onOpenChange={open=>{if(!open)setFormat(undefined);}}>
      <DialogContent className="canvas-material max-h-[80dvh] overflow-auto break-words">
        <DialogTitle>{t(`research.canvas.${format}`)}</DialogTitle>
        <Material report={report} format={format}/>
      </DialogContent></Dialog>}
  </div>;
}
