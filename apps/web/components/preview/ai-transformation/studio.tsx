import { useState } from "react";
import { ArrowDownToLine, ArrowRight, BookOpen, Check, ChevronLeft, ClipboardPenLine, Play, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { boards, prompts } from "./fieldbook";
import { FieldTool } from "./tools";
import { Modal } from "./parts";
import { sessions } from "./sessions";

export type Worksheets = Record<string,string>;
type Mode = "guide" | "sample" | "draft";
const modes = { guide:"如何主持",sample:"交付示例",draft:"填写工作表" };
const fieldId = (index:number,n:number) => index + "-" + n;
export function worksheetText(index: number, data: Worksheets) {
  const s = sessions[index];
  if (!s) return "";
  return ["# " + s.output, "顾问工作草稿 · 未签认", s.ask, ...s.fields.flatMap(([label],n) =>
    ["## " + label,data[fieldId(index,n)]?.trim() || "待补充"]), "## 验收标准",s.check,"## 未通过时",s.retry].join("\n\n");
}
function exportDraft(index:number,data:Worksheets) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([worksheetText(index,data)],{type:"text/markdown;charset=utf-8"}));
  anchor.download = (sessions[index]?.output ?? "工作表") + "-草稿.md";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href),1500);
}

export function Studio({ data, update, advance, advisor, index, setIndex, openBoard }: {
  index:number; setIndex:(index:number)=>void; openBoard:(index:number)=>void;
  data: Worksheets; update: (d: Worksheets) => void; advance: () => void; advisor: boolean;
}) {
  const prompt = prompts[index]!;
  const board = boards[prompt.board]!;
  const [mode,setMode] = useState<Mode>("guide");
  const [exporting,setExporting] = useState(false);
  const session = sessions[index]!;
  const count = session.fields.filter((_,n) => data[fieldId(index,n)]?.trim()).length;
  function step(i: number) { setIndex(i);setMode("guide"); }
  return <div className="space-y-6" data-testid="studio">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-24 font-semibold sm:text-30">主持一次咨询活动</h1>
        <p className="mt-2 text-13 text-muted-foreground">选择当前要解决的问题。会前准备工具，会中共创，会后带走双方确认的记录。</p>
      </div>
      <Button data-testid="studio-back" variant="outline" onClick={advance}>返回项目<ArrowRight className="size-4" /></Button>
    </div>
    <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
      <nav aria-label="咨询活动" className="grid gap-1 rounded-container border border-border p-2 sm:grid-cols-2 xl:w-56 xl:shrink-0 xl:grid-cols-1">
        {sessions.map((s,i) => <Button key={s.title} data-testid={"session-" + i}
          className={cn("h-auto justify-start gap-2 whitespace-normal px-3 py-2.5 text-left",
            index === i && "bg-accent text-accent-foreground hover:bg-accent")} variant="ghost"
          onClick={() => step(i)} aria-current={i === index ? "step" : undefined}>
          <span className="text-12 tabular-nums">{String(i+1).padStart(2,"0")}</span>
          <span>{s.title}</span>
          {advisor && s.fields.every((_,n) => data[fieldId(i,n)]?.trim()) && <Check aria-label="字段已填" className="ml-auto size-4 text-success" />}
        </Button>)}
      </nav>
      <div className="min-w-0 flex-1 space-y-5">
        <section className="space-y-3 rounded-container bg-panel p-5">
          <p className="flex flex-wrap items-center gap-2 text-13 font-medium text-brand-ink"><BookOpen className="size-4" />{session.when}　{session.output}</p>
          <h2 className="text-20 font-semibold" data-testid="workshop-question">{session.ask}</h2>
          <p className="flex gap-2 text-13 text-muted-foreground"><UsersRound className="mt-0.5 size-4 shrink-0" />{session.team}</p>
        </section>
        <div className="flex flex-wrap gap-1 border-b border-border pb-2">
          {(["guide","sample","draft"] as const).filter(m => advisor || m !== "draft").map(m =>
            <Button key={m} data-testid={"mode-" + m} variant={m === mode ? "primary" : "ghost"} onClick={() => setMode(m)} aria-pressed={mode === m}>{modes[m]}</Button>)}
        </div>
        {mode === "guide" ? <div className="space-y-4 leading-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border p-4" data-testid="optional-board">
            <div><h3 className="font-semibold">可选共创 · {board.method}</h3>
              <p className="mt-1 text-13 text-muted-foreground">{prompt.cue}</p></div>
            <Button data-testid="open-field" variant="outline" onClick={()=>openBoard(prompt.board)}>打开{board.name}<ArrowRight className="size-4"/></Button>
          </div>
          <FieldTool key={index} number={index} />
          <div><h3 className="font-semibold">提前准备</h3><p className="mt-1 text-muted-foreground">{session.inputs}</p></div>
          <div><h3 className="font-semibold">用到的工具</h3><p className="mt-1 text-muted-foreground">{session.tool}</p></div>
          <h3 className="flex items-center gap-2 font-semibold"><Play className="size-4 text-brand-ink" />现场怎么做</h3>
          <ol className="space-y-4">{session.agenda.map(a => {
            const [time,action] = a.split("｜");
            return <li key={a} className="flex flex-col gap-1 sm:flex-row sm:gap-4">
              <span className="shrink-0 text-13 font-semibold text-brand-ink sm:w-20">{time}</span><span>{action}</span>
            </li>;
          })}</ol>
        </div> : mode === "sample" ? <div data-testid="sample" className="space-y-4">
          <p className="text-13 text-muted-foreground">海岚精工案例 · 虚构样例，供主持人示范</p>
          {session.fields.map(([field,content]) => <div key={field}><h3 className="font-semibold">{field}</h3>
            <p className="mt-1 leading-6 text-muted-foreground">{content}</p></div>)}</div> :
          <div className="space-y-4">
            <p className="flex items-start gap-2 text-13 text-muted-foreground"><ClipboardPenLine className="mt-0.5 size-4 shrink-0" />
              顾问个人草稿，已填 {count}/{session.fields.length} 项。刷新会清除输入，请先导出。勿填写真实客户敏感信息。</p>
            {session.fields.map(([field,placeholder],n) => {
              const id = fieldId(index,n);
              return <label key={id} className="block space-y-2">{field}
                <Textarea maxLength={2000} value={data[id] ?? ""} data-testid={"worksheet-" + n} placeholder={"示例 · " + placeholder}
                  onChange={e => update({...data,[id]:e.target.value})} className="min-h-24" /></label>;
            })}
            <Button variant="primary" data-testid="export-draft" onClick={() => setExporting(true)}><ArrowDownToLine className="size-4" />导出工作表</Button>
          </div>}
        <div className="space-y-3 rounded-card border border-border p-4 text-13 leading-6">
          <p><strong className="mr-3 text-success">通过条件</strong>{session.check}</p>
          <p><strong className="mr-3 text-warning-tint-foreground">未通过时</strong>{session.retry}</p>
        </div>
        <div className="flex justify-between gap-2">
          <Button variant="outline" data-testid="previous" disabled={index === 0} onClick={() => step(index-1)}><ChevronLeft className="size-4" />上一项</Button>
          <Button variant="outline" data-testid="next" onClick={() => index === sessions.length-1 ? advance() : step(index+1)}>
            {index === sessions.length-1 ? "返回项目" : "下一项"}<ArrowRight className="size-4" /></Button>
        </div>
      </div>
    </div>
    {exporting && <Modal title="导出当前工作表" description="仅下载到本机，不发送给客户，不包含其他工作表。" close={() => setExporting(false)}>
      <p>{session.output} · 已填写 {count} 项。未填写的部分保留为待补充。</p>
      <Button data-testid="download-draft" variant="primary" onClick={() => {exportDraft(index,data);setExporting(false);}}>下载 Markdown 草稿</Button>
    </Modal>}
  </div>;
}
