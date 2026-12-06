"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";

import { aidtOutputNames } from "../lib/aidt-output-names";
import { InterviewOutputContext, type InterviewOutputHandlers } from "../lib/aidt-interview-output-command";

export const DirectOutputContext = React.createContext<((output: React.ReactNode) => void) | null>(null);

export function AidtCardLayout({ stage, title, expectedOutput, artifact, children }: {
  stage: AidtGuideStage; title: string; expectedOutput?: string; artifact: React.ReactNode; children: React.ReactNode;
}) {
  const [showArtifact, setShowArtifact] = React.useState(false);
  const handlers = React.useMemo<InterviewOutputHandlers>(() => new Map(), [stage]);
  const panelId = React.useId();
  const [directOutput, setDirectOutput] = React.useState<React.ReactNode>(null);
  const content = artifact || directOutput;
  const mobileOutput = Boolean(content) && showArtifact;
  return <DirectOutputContext.Provider value={setDirectOutput}><InterviewOutputContext.Provider value={stage === 2 ? handlers : null}><div className="flex h-full min-h-0 min-w-0 flex-col md:flex-row">
    {content && <div className="flex shrink-0 justify-end border-b border-border-subtle px-3 md:hidden">
      <Button className="min-h-11" size="sm" variant="outline" aria-expanded={showArtifact} aria-controls={panelId}
        onClick={() => setShowArtifact(open => !open)}>{showArtifact ? "返回对话" : "查看" + title}</Button>
    </div>}
    <div className={`min-h-0 min-w-0 flex-1 flex-col ${mobileOutput ? "hidden md:flex" : "flex"}`}>{children}</div>
    {!content && <aside aria-label={title} className="hidden border-l border-border-subtle bg-muted/30 p-4 lg:block lg:w-64 lg:shrink-0"><h2 className="border-b border-border pb-3 font-semibold">{title}</h2><p className="mt-6 text-14 text-muted-foreground">完成讨论并确认后，可在这里查看{expectedOutput ?? aidtOutputNames[stage]}。</p></aside>}
    {content && <aside id={panelId} aria-label={title} data-aidt-artifact-stage={artifact ? stage : undefined} data-testid={stage === 2 ? "aidt-interview-artifacts" : "aidt-card-artifacts"}
      className={`min-h-0 min-w-0 overflow-auto break-words bg-card md:block md:w-2/5 md:max-w-lg md:shrink-0 md:border-l md:border-border-subtle ${showArtifact ? "flex-1 md:flex-none" : "hidden"}`}>
      <div className="p-4">{content}</div>
    </aside>}
  </div></InterviewOutputContext.Provider></DirectOutputContext.Provider>;
}
