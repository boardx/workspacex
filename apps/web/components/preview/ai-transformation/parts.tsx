import type { ReactNode } from "react";
import { ArrowUpRight, Check, ChevronRight, CirclePause, FileCheck2, LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { people, steps, type Role, type Scene } from "./model";

export function Modal({ title, description, children, close }: {
  title: string; description: string; children: ReactNode; close: () => void;
}) {
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-w-lg overflow-y-auto text-14" data-testid="dialog">
      <DialogTitle className="break-words pr-8 text-20">{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
      {children}
    </DialogContent>
  </Dialog>;
}
export function Person({ who }: { who: Role }) {
  return <span className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full text-13 font-semibold",
    who === "business" ? "bg-accent text-accent-foreground" : who === "it" ? "bg-ai-tint text-ai-tint-foreground" :
    who === "advisor" ? "bg-inverse text-inverse-foreground" : "bg-warning-tint text-warning-tint-foreground")}>
    {people[who].name.slice(0, 1)}
  </span>;
}
export function Block({ title, aside, children, testId }: {
  title: string; aside?: ReactNode; children: ReactNode; testId: string;
}) {
  return <section className="min-w-0" data-testid={testId}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-16 font-semibold">{title}</h2>{aside}
    </div>
    {children}
  </section>;
}
export function Row({ title, detail, onClick, testId, privateRow = false }: {
  title: string; detail: string; onClick: () => void; testId: string; privateRow?: boolean;
}) {
  const Icon = privateRow ? LockKeyhole : FileCheck2;
  return <Button data-testid={testId} variant="ghost" onClick={onClick}
    className="h-auto w-full justify-start gap-3 whitespace-normal rounded-control px-2 py-3 text-left text-card-foreground">
    <Icon className="size-4 shrink-0 text-muted-foreground" />
    <span className="min-w-0 flex-1 break-words text-14">{title}<span className="mt-1 block text-12 font-normal text-muted-foreground">{detail}</span></span>
    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
  </Button>;
}

export function Roadmap({ scenes, onScene }: { scenes: Scene[]; onScene: (scene: Scene) => void }) {
  return <div className="overflow-hidden rounded-container border border-border bg-card" data-testid="roadmap">
    <div className="hidden items-center gap-3 border-b border-border-subtle bg-panel px-4 py-3 text-12 text-muted-foreground md:flex">
      <span className="w-32">场景 / 负责人</span>
      <span className="grid flex-1 grid-cols-6 text-center">{steps.map(s => <span key={s}>{s}</span>)}</span>
      <span className="w-32 pl-2">当前事项</span><span className="w-4" />
    </div>
    {scenes.map(scene => <Button key={scene.id} variant="ghost" data-testid={"scene-" + scene.id} onClick={() => onScene(scene)}
      className="group flex h-auto w-full justify-between gap-3 whitespace-normal rounded-none border-b border-border-subtle px-4 py-4 text-left text-card-foreground last:border-b-0">
      <span className="min-w-0 flex-1 break-words text-14 font-semibold md:w-32 md:flex-none">{scene.name}
        <span className="mt-1 block text-12 font-normal text-muted-foreground">{scene.owner}<span className="md:hidden"> · {steps[scene.step]}</span></span>
      </span>
      <span className="hidden flex-1 grid-cols-6 md:grid">
        {steps.map((s,i) => <span key={s} className="relative flex h-6 items-center justify-center">
          {i > 0 && <span className={cn("absolute right-1/2 h-0.5 w-full", i <= scene.step ? "bg-success" : "bg-border")} />}
          {i < scene.step ? <span className="z-10 size-2 rounded-full bg-success" /> :
            i === scene.step ? <span className={cn("z-10 flex size-5 items-center justify-center rounded-full ring-4 ring-card",
              scene.hold ? "bg-warning-tint text-warning-tint-foreground" : scene.step === 5 ? "bg-success text-success-foreground" : "bg-brand-ink text-brand-ink-foreground")}>
              {scene.hold ? <CirclePause className="size-4" /> : scene.step === 5 ? <Check className="size-3.5" /> : <span className="size-1.5 rounded-full bg-card" />}
              <span className="sr-only">{s}</span>
            </span> : <span className="z-10 size-2 rounded-full border border-border bg-card" />}
        </span>)}
      </span>
      <span className={cn("w-32 text-12 md:pl-2", scene.hold ? "text-warning-tint-foreground" : "text-muted-foreground")}>{scene.next}</span>
      <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 motion-reduce:transform-none" />
    </Button>)}
  </div>;
}
