import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { situationDiagramNodes } from "@repo/contracts/aidt-workshop/aidt-situation-diagram";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function AidtSituationDiagram({ nodes }: { nodes: string[] }) {
  return <figure aria-label="情境示意图" className="rounded-md border border-border p-3">
    <figcaption className="mb-2 text-12 text-muted-foreground">情境示意图 · 根据访谈或观察材料整理</figcaption>
    <ol className="flex flex-wrap items-center gap-2 text-13">{nodes.map((label, index) =>
      <li key={index} className="flex max-w-full items-center gap-2">
        {index > 0 && <ArrowRight aria-hidden size={14} className="shrink-0" />}
        <span className="break-words rounded-md border border-border px-2 py-1">{label}</span>
      </li>)}</ol>
  </figure>;
}

export function AidtSituationDiagramEditor({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const [text, setText] = useState(value);
  const nodes = situationDiagramNodes(text);
  return <details className="space-y-2 text-13">
    <summary className="cursor-pointer font-medium">{value ? "编辑情境示意图" : "绘制情境示意图"}</summary>
    <label className="block">按顺序填写现场地点或动作，每行一项，共 2 至 6 项
      <Textarea aria-label="情境示意图节点" value={text} rows={3} maxLength={400} onChange={event => setText(event.currentTarget.value)} />
    </label>
    {nodes && <AidtSituationDiagram nodes={nodes} />}
    <Button type="button" size="sm" variant="outline" disabled={!nodes || nodes.join("\n") === value}
      onClick={() => { if (nodes) onChange(nodes.join("\n")); }}>将示意图用于发现卡</Button>
    {value && <Button type="button" size="sm" variant="ghost" onClick={() => onChange("")}>移除示意图</Button>}
  </details>;
}
