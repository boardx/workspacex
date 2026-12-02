"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import { previewAidtPdf } from "../lib/aidt-print-preview";
import { snapshotAidtSheetForPrint } from "../lib/aidt-sheet-print-snapshot";
import { isAidtProblemControlText } from "@repo/contracts/aidt-stages";
import { WorkspaceXWordmark } from "@/components/shell/workspacex-logo";
import { FileText, Printer } from "lucide-react";
import { readAidtProblemDirections } from "../lib/aidt-problem-directions";
import { PROBLEM_SOURCE_OPTIONS, readProblemSources } from "../lib/aidt-problem-reflection";
import type { AidtUiStageDraft } from "../lib/aidt-ui-drafts";

/** Display only the persisted, scoped stage fields. Teaching and confirmation live in Chat. */
export function AidtProblemWorkspace({ draft, revision, confirmed, projectId }: {
  draft: AidtUiStageDraft; revision?: number; confirmed: boolean; projectId?: string;
}) {
  const { fields } = draft;
  const session = useOptionalSession()?.session;
  const sources = readProblemSources(fields.problemSources).selected;
  const directions = readAidtProblemDirections(fields.problemDirections);
  const original = fields.initial && !isAidtProblemControlText(fields.initial) ? fields.initial : undefined;
  const rows = [
    ["问题来源", PROBLEM_SOURCE_OPTIONS.filter(source => sources.includes(source.value)).map(source => source.label).join("、")],
    ["来源依据", fields.sourceDetails],
    ["已知情况", fields.known],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]?.trim()));
  const selected = directions.find(direction => direction.id === fields.problemDirectionId);
  const theme = fields.rewrittenTheme?.trim() || original;
  const cardFields = [
    ["目标用户", fields.people], ["具体场景", fields.scene], ["遇到的问题", original],
    ["为什么值得研究", fields.whyWorthStudying], ["仍需了解什么", fields.sourceUncertainty],
  ];
  const populated = Boolean(theme || rows.length || directions.length || cardFields.some(([, value]) => value?.trim()));
  const printable = confirmed && populated && Boolean(revision && revision > 0 && projectId && session?.userId);
  const scope = JSON.stringify([session?.currentOrgId, session?.userId, projectId, revision, printable, theme, cardFields]);
  const card = React.useRef<HTMLElement>(null);
  const [failedScope, setFailedScope] = React.useState<string | null>(null);
  const current = React.useRef(scope); current.current = scope;
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function printCard() {
    const element = card.current;
    if (!printable || !element) return;
    const isCurrent = () => mounted.current && current.current === scope && card.current === element;
    setFailedScope(null);
    try {
      await previewAidtPdf(snapshotAidtSheetForPrint(element), `问题方向卡 · V${revision}`, { isCurrent, defaultPaper: "A4" });
    } catch {
      if (isCurrent()) setFailedScope(scope);
    }
  }
  return <section aria-label="工作坊问题产物" data-testid="aidt-stage-output" className="space-y-4">
    <div className="flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-16 font-semibold tracking-tight"><FileText aria-hidden className="size-4" />产物</h2>
      {printable && <Button type="button" size="sm" variant="ghost" onClick={printCard}><Printer aria-hidden className="mr-1 size-3.5" />打印</Button>}
    </div>
    {failedScope === scope && <p role="alert">未能打开打印预览，请重试。</p>}
    {populated ? <>
      {confirmed ? <article ref={card} className="[container-type:inline-size] space-y-4 rounded-container border border-border bg-card p-4 shadow-sm">
        <header className="flex flex-wrap items-center gap-4 border-b-2 border-primary pb-3">
          <WorkspaceXWordmark className="h-5 w-auto" />
          <div><h3 className="font-serif text-20 font-semibold">问题方向卡</h3><p className="text-12 text-muted-foreground">Problem Direction</p></div>
        </header>
        {theme && theme !== original && <p className="whitespace-pre-wrap break-words text-16 font-semibold">{theme}</p>}
        <dl className="grid gap-2 [@container(min-width:25rem)]:grid-cols-3">
          {cardFields.map(([label, value], index) => <div key={label} className={`min-w-0 space-y-2 rounded-control border border-border bg-muted/40 p-3 ${index < 3 ? "border-t-2 border-t-foreground/70" : index === 4 ? "[@container(min-width:25rem)]:col-span-2" : ""}`}>
            <dt className="text-12 font-semibold">{label}</dt>
            <dd className="whitespace-pre-wrap break-words text-14">{value?.trim() || "待补充"}</dd>
          </div>)}
        </dl>
        <footer className="flex justify-between gap-3 text-12 text-muted-foreground">
          <span>WorkspaceX · AIDT · 1-1</span>
          <span>方向已确认{revision && ` · V${revision}`}</span>
        </footer>
      </article> : <div className="space-y-3">
        <p className="font-semibold">待确认草稿{revision && ` · V${revision}`}</p>
        {theme && theme !== original && <p className="whitespace-pre-wrap break-words">{theme}</p>}
        <dl className="space-y-2">{cardFields.filter(([, value]) => value?.trim()).map(([label, value]) => <div key={label}>
          <dt className="text-12 text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-words text-14">{value}</dd>
        </div>)}</dl>
      </div>}
      {selected && <p className="text-13">本轮方向 · {selected.title}</p>}
      {rows.length > 0 && <details className="text-13">
        <summary className="cursor-pointer font-medium">选题反思</summary>
        <dl className="mt-2 space-y-2">
          {rows.map(([label, value]) => <div key={label}><dt className="text-12 text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-words">{value}</dd></div>)}
        </dl>
      </details>}
      {directions.length > 0 && <details className="text-12"><summary>候选研究方向</summary>
        <ul className="mt-2 space-y-1">{directions.map(direction => <li key={direction.id}>
          {direction.title} · {direction.source === "ai" ? "AI 建议" : "小组讨论"}{direction.id === fields.problemDirectionId && " · 已选"}
        </li>)}</ul></details>}
    </> : <p role="status" className="text-13 text-muted-foreground">尚无工作坊问题草稿。</p>}
  </section>;
}
