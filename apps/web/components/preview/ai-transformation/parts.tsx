import type { ReactNode } from "react";
import { ArrowUpRight, Check, ChevronRight, CirclePause, FileCheck2, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Face } from "./pair-graph";
import { steps, type Role, type Scene } from "./model";

export function Modal({ title, description, children, close }: {
  title: string; description: string; children: ReactNode; close: () => void;
}) {
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="wx-modal max-w-lg overflow-y-auto text-14" data-testid="dialog">
      <DialogTitle className="break-words pr-8 text-20">{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
      {children}
    </DialogContent>
  </Dialog>;
}
export function Person({ who }: { who: Role }) {
  return <Face role={who}/>;
}
export function Block({ title, aside, children, testId }: {
  title: string; aside?: ReactNode; children: ReactNode; testId: string;
}) {
  return <section className="wx-block min-w-0" data-testid={testId}>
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
  return <div className="wx-paths" data-testid="roadmap">
    {scenes.map(scene=><button type="button" key={scene.id} data-testid={"scene-"+scene.id} onClick={()=>onScene(scene)}
      className={"wx-path"+(scene.hold?" stop":scene.step===steps.length-1?" live":"")}>
      <span>{scene.hold?<CirclePause/>:scene.step===steps.length-1?<Check/>:null}{steps[scene.step]} · {scene.owner}<ArrowUpRight/></span>
      <strong>{scene.name}</strong>
      <span className="wx-bars" aria-hidden="true">{steps.map((s,i)=><i key={s} className={i<=scene.step?"on":""}/>)}</span>
      <span>{scene.next}</span>
    </button>)}
  </div>;
}
