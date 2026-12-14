import { useState } from "react";
import { ArrowDownToLine, ArrowRight, BookOpen, ChevronDown, ChevronUp, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { boards, boardText, destinations, noteKey, type FieldNotes } from "./fieldbook";
import { replay, replayCases, type Revision } from "./field-replay";
import { AgentMark } from "./pair-graph";
import { Modal } from "./parts";
import { sessions } from "./sessions";

function ReplayLab({ close }: { close:()=>void }) {
  const [selected,select] = useState(1);
  const [version,change] = useState<Revision>("v1");
  const test = replayCases[selected]!;
  const run = replay(selected,version);
  return <section className="space-y-5" data-testid="field-lab">
    <div className="space-y-2">
      <h2 className="text-20 font-semibold">固定同一张工单，比较两版处理结果</h2>
      <p className="text-13 leading-6 text-muted-foreground">FDE 和客户工程师结对。先请一线说出预期，再比较两版。仅在本机运行合成规则，无模型、写回或外发。</p>
    </div>
    <div className="flex flex-wrap gap-2">
      {replayCases.map((item,i)=><Button variant={selected===i?"primary":"outline"} key={item.ticket}
        data-testid={"case-" + i} aria-pressed={selected===i} onClick={()=>select(i)}>{item.label}</Button>)}
    </div>
    <div className="space-y-4 rounded-container border border-border p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-brand-ink">{test.ticket}　预期{test.expected}</span>
        <span className="text-13 text-muted-foreground">{test.why}</span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {(["v1","v2"] as const).map(ver=><Button key={ver} variant={ver===version?"primary":"outline"}
          data-testid={"replay-" + ver} aria-pressed={ver===version} onClick={()=>change(ver)}>
          <Play className="size-4" />{ver==="v1"?"v1　直接取第一版":"v2　先检查版本冲突"}</Button>)}
      </div>
      <ol data-testid="field-trace" className="grid gap-1.5 sm:grid-cols-5">
        {run.trace.map(([name,value],i)=><li key={name} className="flex items-center justify-between rounded-control bg-panel p-3 sm:block">
          <span className="text-12 text-muted-foreground">0{i+1}　{name}</span>
          <p className="text-14 font-medium sm:mt-1">{value}</p></li>)}
      </ol>
      <div className="flex flex-wrap items-center gap-3" aria-live="polite" data-testid="field-verdict">
        <strong className={run.status==="符合预期"?"text-success":"text-warning-tint-foreground"}>{run.status} · 实际{run.result}</strong>
        <p className="text-13 leading-6">{run.next}</p>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1"><h3 className="font-semibold">把操作交给客户</h3>
        <p className="text-13 leading-6 text-muted-foreground">让客户工程师重跑冲突、退款、缺依据和缺日志，再请坐席指出谁来接手。结果不会写入画布或签认。</p></div>
      <Button variant="outline" data-testid="close-replay" onClick={close}><RotateCcw className="size-4" />回到画布</Button>
    </div>
  </section>;
}

function downloadBoard(index:number,notes:FieldNotes,scope:string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([boardText(index,notes).replace("# ","# "+scope+" · ")],{type:"text/markdown;charset=utf-8"}));
  link.download = scope+"-"+boards[index]!.name + "-联合草稿.md";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1500);
}

type Mode = "sample" | "edit" | "replay";
export function FieldCanvas({index,choose,notes,update,goToSession,scope}:{
  scope:string;
  index:number; choose:(n:number)=>void; notes:FieldNotes; update:(notes:FieldNotes)=>void; goToSession:(n:number)=>void;
}) {
  const [mode,setMode] = useState<Mode>("sample");
  const [proposal,suggest] = useState<{board:number;cell:number}|null>(null);
  const [help,setHelp] = useState(false);
  const [exporting,setExporting] = useState(false);
  const current = boards[index]!;
  const editing = mode === "edit";
  const read = (cell:number) => notes[noteKey(index,cell)] ?? "";
  const editCell = (cell:number,value:string) => update({...notes,[noteKey(index,cell)]:value});
  const filled = current.cells.filter((_,i)=>read(i).trim()).length;
  return <div className="min-w-0 space-y-5" data-testid="field-canvas">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-24 font-semibold sm:text-30">共创工作台</h1>
        <p className="mt-1 text-13 leading-6 text-muted-foreground"><span data-testid="field-scope" className="font-semibold text-brand-ink">{scope}画布</span>　·　从一线经历开始，或直接选分工、试验和接管。</p>
      </div>
      <Button variant={mode==="replay"?"primary":"outline"} data-testid="open-replay" aria-pressed={mode==="replay"}
        onClick={()=>setMode(mode==="replay"?"sample":"replay")}><Play className="size-4" />FDE 现场复演</Button>
    </div>
    <nav aria-label="可选画布" className="flex flex-wrap gap-1 border-b border-border pb-3">
      {boards.map((board,i)=><Button key={board.code} data-testid={"canvas-" + i}
        aria-pressed={index===i && mode!=="replay"} variant="ghost" className={cn("gap-2 px-2.5 text-13",i===index && mode!=="replay" && "bg-accent text-accent-foreground")}
        onClick={()=>{choose(i); suggest(null);setHelp(false); if(mode==="replay")setMode("sample");}}>
        <span className="text-12 font-semibold text-brand-ink">{board.code}</span>{board.name}</Button>)}
    </nav>
    {mode==="replay" ? <ReplayLab close={()=>setMode("sample")} /> : <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <p className="text-13 font-medium text-brand-ink">{current.code}　{current.method}</p>
          <h2 data-testid="canvas-question" className="text-18 font-semibold leading-7">{current.question}</h2>
        </div>
        <div className="flex gap-1 rounded-card bg-panel p-1">
          <Button data-testid="field-sample" variant={editing?"ghost":"primary"} aria-pressed={!editing} onClick={()=>setMode("sample")}>看案例</Button>
          <Button data-testid="field-edit" variant={editing?"primary":"ghost"} aria-pressed={editing} onClick={()=>setMode("edit")}>共同填写</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p data-testid="canvas-scope" className="text-13 leading-5 text-muted-foreground">
          {editing ? "本页各演示身份共用 · 已填 " + filled + "/6 格 · 刷新清空，请先导出。仅填模拟资料。" : "海岚精工　/　售后政策核对　/　虚构示例，独立于填写内容"}
        </p>
        <Button data-testid="canvas-help" aria-expanded={help} variant="ghost" onClick={()=>setHelp(!help)}>
          <BookOpen className="size-4" />主持提示{help?<ChevronUp className="size-4"/>:<ChevronDown className="size-4"/>}</Button>
      </div>
      {help && <div className="space-y-2 rounded-card bg-panel p-4 text-13 leading-6" data-testid="facilitation">
        {[["何时使用",current.when],["谁来做",current.team],["怎么主持",current.steps],["何时停下",current.stop]].map(([name,value])=>
          <p key={name} className="flex gap-3"><strong className="shrink-0">{name}</strong>{value}</p>)}
      </div>}
      {editing && <div className="wx-board-coach">
        <AgentMark/><div>
          <strong>AI 主持助手 · 模拟</strong>
          {proposal?.board===index?<p data-testid="board-suggestion">把这条示例当作待证假设，放进「{current.cells[proposal.cell]![0]}」？<br/>{current.cells[proposal.cell]![2]}</p>:
            <p>{filled===6?"请双方核对事实，写下仍有分歧的地方，再约定复核日。":"可以针对下一处空白给出讨论起点。只引用示例，采纳后才写入共享区。"}</p>}</div>
        {proposal?.board===index?<div className="flex flex-wrap gap-2">
          <Button disabled={!!read(proposal.cell).trim()} data-testid="board-adopt" variant="primary" onClick={()=>{
            if(!read(proposal.cell).trim())editCell(proposal.cell,"[AI 示例 · 待验证] "+current.cells[proposal.cell]![2]);
            suggest(null);
          }}>采纳为假设</Button>
          <Button data-testid="board-dismiss" variant="outline" onClick={()=>suggest(null)}>略过</Button></div>:
          filled<6 && <Button variant="outline" data-testid="board-propose" onClick={()=>suggest({board:index,cell:current.cells.findIndex((_,n)=>!read(n).trim())})}>请 AI 提议</Button>}
      </div>}
      <div className="wx-board" data-testid="canvas-grid">
        {current.rows.map((label,r)=><section key={label} className={cn("sm:flex",r>0 && "border-t border-border")}>
          <h3 className={cn("flex shrink-0 items-center justify-center p-3 text-13 font-semibold sm:w-24 sm:p-4 sm:text-center",r===0?"bg-accent text-accent-foreground":"bg-ai-tint text-ai-tint-foreground")}>{label}</h3>
          <div className="grid min-w-0 flex-1 grid-cols-1 divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {current.cells.slice(r*3,r*3+3).map(([title,prompt,sample],n)=>{
              const cell = 3*r+n;
              return <div key={title} className="min-w-0 space-y-2 p-4 xl:p-5" data-testid={"field-cell-" + cell}>
                <h4 className="flex items-center gap-2 font-semibold"><span className="text-12 font-medium tabular-nums text-muted-foreground">0{cell+1}</span>{title}</h4>
                <p className="text-13 leading-5 text-muted-foreground">{prompt}</p>
                {editing?<Textarea aria-label={title} data-testid={"field-input-" + cell} value={read(cell)} maxLength={2000}
                  className="min-h-24" onChange={e=>editCell(cell,e.target.value)} /> :
                  <p className="pt-1 leading-6">{sample}</p>}
              </div>;
            })}
          </div>
        </section>)}
      </div>
      {editing && <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block min-w-0 flex-1 space-y-2 font-medium">共同结论、责任人、复核日
          <Textarea data-testid="field-conclusion" className="font-normal" value={read(6)} maxLength={2000} onChange={e=>editCell(6,e.target.value)} />
        </label>
        <Button variant="outline" data-testid="field-export" onClick={()=>setExporting(true)}><ArrowDownToLine className="size-4"/>导出本张</Button>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div><h3 className="font-semibold">收束条件</h3>
          <p className="mt-1 text-13 leading-6 text-muted-foreground">{current.outcome}</p></div>
        <div className="space-y-1 text-12 text-muted-foreground">
          <span>讨论后对照交付物 · 不自动签认</span>
          {destinations(index).map(i=><Button key={i} variant="ghost" className="flex h-auto justify-start whitespace-normal p-1 text-left text-13 text-foreground"
            data-testid={"canvas-session-" + i} onClick={()=>goToSession(i)}>{String(i+1).padStart(2,"0")}　{sessions[i]!.output}<ArrowRight className="size-4 shrink-0"/></Button>)}
        </div>
      </div>
    </>}
    {exporting && <Modal title={"导出「"+current.name+"」"} description="仅下载本张的共同填写内容到本机。不含案例、其他画布、演练或顾问个人草稿。" close={()=>setExporting(false)}>
      <p>已填 {filled} 格。空白项保留为待补充，导出不会改变评审结果。</p>
      <Button data-testid="field-download" variant="primary" onClick={()=>{downloadBoard(index,notes,scope);setExporting(false);}}>下载 Markdown</Button>
    </Modal>}
  </div>;
}
