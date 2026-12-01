import type { ReactNode } from "react";
import { WorkspaceXWordmark } from "@/components/shell/workspacex-logo";

const sheets = {
  "2-1": ["访谈提纲", "Interview Guide"],
  "2-2": ["人物发现卡", "Participant Discovery"],
  "3-1": ["用户画像卡", "Persona"],
  "3-2": ["HMW 卡", "How Might We"],
  "4-1": ["点子描述单", "Idea Concept Card"],
  "5-1": ["原型展示板", "Prototype Board"],
  "6-1": ["测试问题清单", "Test Checklist"],
  "6-2": ["四格反馈表", "Feedback Capture Grid"],
  "6-3": ["迭代记录卡", "Iteration Record"],
} as const;

export function AidtWorkshopSheet({ code, children, note, confirmed = true }: {
  code: keyof typeof sheets; children: ReactNode; note?: string; confirmed?: boolean;
}) {
  const [title, subtitle] = sheets[code];
  return <article aria-label={confirmed ? title : undefined} data-aidt-sheet={confirmed ? code : undefined} className={confirmed ? "[container-type:inline-size] min-w-0 space-y-4 rounded-container border border-border bg-card p-4 shadow-sm" : "min-w-0"}>
    {confirmed && <header className="flex flex-wrap items-center gap-4 border-b-2 border-primary pb-3">
      <span data-aidt-sheet-wordmark aria-hidden="true"><WorkspaceXWordmark className="h-5 w-auto" /></span>
      <div><h3 className="font-serif text-20 font-semibold">{title}</h3><p className="text-12 text-muted-foreground">{subtitle}</p></div>
    </header>}
    <div className="space-y-3">{children}</div>
    {confirmed && <footer className="flex flex-wrap justify-between gap-2 border-t border-border pt-2 text-12 text-muted-foreground">
      <span>WorkspaceX · AIDT · {code}</span>{note && <span>{note}</span>}
    </footer>}
  </article>;
}

export function AidtSheetFields({ rows }: { rows: ReadonlyArray<readonly [string, string | undefined | null]> }) {
  return <dl className="grid gap-2 [@container(min-width:24rem)]:grid-cols-2">{rows.map(([label, value]) =>
    <div key={label} className="min-w-0 space-y-2 rounded-control border border-border bg-muted/30 p-3">
      <dt className="text-12 font-semibold">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-14">{value?.trim() || "未记录"}</dd>
    </div>)}</dl>;
}
