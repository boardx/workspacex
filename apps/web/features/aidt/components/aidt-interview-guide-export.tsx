"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { previewAidtPdf } from "../lib/aidt-print-preview";

function guideLabels(observation:boolean) {
  return observation ? { title:"观察计划 · 学生采纳稿", note:"用于准备实地观察，不代表观察已开展或证据已核实。" }
    : { title:"访谈问题清单 · 学生采纳稿", note:"用于准备访谈，不代表采访已开展或证据已核实。" };
}
export function interviewQuestionColumns(adopted: string) {
  const primary: string[] = [];
  const followups: string[] = [];
  let current = primary;
  for (const raw of adopted.split(/\r?\n/u)) {
    const line = raw.trim().replace(/^(?:[-*•]\s+|\d+[.、)）]\s*)/u, "");
    if (!line) continue;
    const heading = line.replace(/^#{1,6}\s+/u, "").replace(/^(?:\*\*|__)(.*)(?:\*\*|__)$/u, "$1");
    const match = /^(?:【|\[)?(主要问题|扩展问题|次要问题|可选追问|追问)(?:】|\])?(?:[：:]\s*(.*))?$/u.exec(heading);
    if (match) current = match[1] === "主要问题" ? primary : followups;
    const question = (match ? match[2] ?? "" : line).replace(/^\d+[.、)）]\s*/u, "");
    if (question) current.push(question);
  }
  return [{ label: "主要问题", items: primary }, { label: "扩展问题", items: followups }];
}

export function AidtInterviewQuestionList({ adopted, observation }: { adopted: string; observation?: boolean }) {
  if (!adopted.trim()) return <p className="text-13 text-muted-foreground">{observation ? "尚无已采纳的观察计划。" : "尚无问题清单。"}</p>;
  const list = (items: string[]) => <ol className="list-decimal space-y-2 pl-5 text-13">{items.map((item, index) => <li className="break-words" key={index}>{item}</li>)}</ol>;
  if (observation) return list(adopted.split(/\r?\n/u).map(line => line.trim()).filter(Boolean));
  return <div className="grid gap-3 sm:grid-cols-2">
    {interviewQuestionColumns(adopted).map(({ label, items }) => <section key={label} aria-label={label} className="min-w-0 space-y-2 rounded-lg border border-border p-3">
      <h5 className="text-13 font-semibold">{label}</h5>{list(items)}
    </section>)}
  </div>;
}

function guideDocument(adoptedGuide: string, labels: ReturnType<typeof guideLabels>, metadata: string, observation: boolean) {
  const article=document.createElement("article"),title=document.createElement("h2"),text=document.createElement("pre"),note=document.createElement("p");
  title.textContent=labels.title; text.textContent=observation ? [metadata, adoptedGuide].filter(Boolean).join("\n\n") : metadata;
  text.style.whiteSpace="pre-wrap";text.style.overflowWrap="anywhere";text.style.fontFamily="inherit";
  article.append(title);
  if (text.textContent) article.append(text);
  if (!observation) {
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12pt";
    for (const { label, items } of interviewQuestionColumns(adoptedGuide)) {
      const column = document.createElement("section");
      column.style.cssText = "border:1px solid #ddd;padding:10pt;overflow-wrap:anywhere";
      const heading = document.createElement("h3");
      heading.textContent = label;
      const list = document.createElement("ol");
      for (const item of items) {
        const row = document.createElement("li");
        row.textContent = item;
        list.append(row);
      }
      column.append(heading, list);
      grid.append(column);
    }
    article.append(grid);
  }
  note.textContent=labels.note;article.append(note);return article;
}
type Props={scopeKey:string;guide:string;adoptedGuide:string;kind?:"interview"|"observation";metadata?:string};
/** Read-only export of the student's adopted field; never replaces or saves their original guide. */
export function AidtInterviewGuideExport(props:Props) {
  return <GuideExport key={props.scopeKey} {...props}/>;
}
function GuideExport({guide,adoptedGuide,kind="interview",metadata=""}:Props) {
  const observation=kind==="observation",labels=guideLabels(observation);
  const [preview,setPreview]=React.useState(false),[printing,setPrinting]=React.useState(false);
  const [status,setStatus]=React.useState<{key:string;text:string}|null>(null);
  const key=JSON.stringify([guide,adoptedGuide,kind,metadata]);
  const life=React.useRef({key,generation:0,active:true});
  if(life.current.key!==key){life.current.key=key;life.current.generation++;}
  React.useEffect(()=>{const owner=life.current;owner.active=true;return()=>{owner.active=false;};},[]);
  const busy=React.useRef(false),ready=Boolean(adoptedGuide.trim());
  async function print() {
    if(!ready || busy.current)return;
    busy.current=true;setPrinting(true);setPreview(true);setStatus(null);
    const generation=life.current.generation,isCurrent=()=>life.current.active && life.current.generation===generation;
    try {
      const result=await previewAidtPdf(guideDocument(adoptedGuide,labels,metadata,observation),labels.title,{isCurrent});
      if(isCurrent())setStatus({key,text:result==="cancelled"?"已关闭打印预览，清单未改变。":"已请求系统打印。是否另存成功请核对实际 PDF 文件。"});
    }catch{
      if(life.current.active)setStatus({key:life.current.key,text:isCurrent()?"打印预览未能打开，采纳稿和原稿仍保留。可重试。":"内容已变化，未打印旧稿。请重新预览后重试。"});
    }finally{busy.current=false;if(life.current.active)setPrinting(false);}
  }
  return <section className="space-y-3 border-t border-border pt-4 text-12" data-testid="aidt-interview-guide-export">
    <h4 className="text-14 font-semibold">{observation?"观察计划预览与导出":"访谈清单预览与导出"}</h4>
    <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={!ready || printing} data-testid="aidt-interview-guide-preview-toggle" onClick={()=>setPreview(value=>!value)}>{preview?"收起采纳清单":"预览采纳清单"}</Button><Button type="button" size="sm" variant="outline" disabled={!ready || printing} data-testid="aidt-interview-guide-print" onClick={()=>void print()}>{printing?"正在准备打印…":"PDF 打印预览"}</Button></div>
    <p className="text-muted-foreground">{ready?"只导出本页采纳稿；是否已保存到小组，以上方回执为准。":observation?"先确认小组采纳的观察计划，原稿不会自动代替。":"先填写‘采纳建议后的问题清单’，原稿不会自动代替。"}</p>
    {preview && ready && <article className="space-y-3 rounded-lg border border-border bg-card p-4" aria-label={observation?"已采纳观察计划预览":"已采纳访谈问题清单预览"} data-testid="aidt-interview-guide-preview"><h5 className="text-14 font-semibold">{labels.title}</h5>{metadata && <p className="whitespace-pre-wrap break-words">{metadata}</p>}
      <AidtInterviewQuestionList adopted={adoptedGuide} observation={observation} /><p className="text-11 text-muted-foreground">{labels.note}</p></article>}
    <details className="text-muted-foreground" data-testid="aidt-interview-guide-original"><summary className="cursor-pointer">{observation?"对照观察计划原稿（不打印）":"对照提纲原稿（不打印）"}</summary><p className="mt-2 whitespace-pre-wrap break-words">{guide.trim()?guide:"尚未填写原稿，未自动补写。"}</p></details>
    {status?.key===key && <p role="status" aria-live="polite" data-testid="aidt-interview-guide-status">{status.text}</p>}
  </section>;
}
