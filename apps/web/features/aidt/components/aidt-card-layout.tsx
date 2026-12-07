"use client";

import * as React from "react";
import mac from "./aidt-mac-workspace.module.css";
import { Button } from "@/components/ui/button";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";

import { aidtOutputNames } from "../lib/aidt-output-names";
import { InterviewOutputContext, type InterviewOutputHandlers } from "../lib/aidt-interview-output-command";

export const WorkshopMaterialsContext = React.createContext<HTMLDivElement | null>(null);
export const WorkshopOptionsContext = React.createContext<HTMLDivElement | null>(null);
const OptionsMountContext = React.createContext<React.RefCallback<HTMLDivElement> | null>(null);
const MaterialsMountContext = React.createContext<React.RefCallback<HTMLDivElement> | null>(null);

export function WorkshopMaterialsSlot() {
  const mount = React.useContext(MaterialsMountContext);
  const optionsMount = React.useContext(OptionsMountContext);
  return <div className="flex shrink-0 items-start justify-between gap-2">
    <div ref={mount} className="min-w-0 max-h-[20vh] overflow-auto" />
    <div ref={optionsMount} className="shrink-0" />
  </div>;
}

export const DirectOutputContext = React.createContext<((output: React.ReactNode) => void) | null>(null);

export function AidtCardLayout({ stage, title, expectedOutput, artifact, children }: {
  stage: AidtGuideStage; title: string; expectedOutput?: string; artifact: React.ReactNode; children: React.ReactNode;
}) {
  const [optionsSlot, setOptionsSlot] = React.useState<HTMLDivElement | null>(null);
  const [materialSlot, setMaterialSlot] = React.useState<HTMLDivElement | null>(null);
  const [showArtifact, setShowArtifact] = React.useState(false);
  const handlers = React.useMemo<InterviewOutputHandlers>(() => new Map(), [stage]);
  const panelId = React.useId();
  const [directOutput, setDirectOutput] = React.useState<React.ReactNode>(null);
  const content = artifact || directOutput;
  const mobileOutput = Boolean(content) && showArtifact;
  return <DirectOutputContext.Provider value={setDirectOutput}><InterviewOutputContext.Provider value={stage === 2 ? handlers : null}><div className="wx-light flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground md:flex-row">
    {content && <div className="flex shrink-0 justify-end border-b border-border-subtle px-3 md:hidden">
      <Button className="min-h-11" size="sm" variant="outline" aria-expanded={showArtifact} aria-controls={panelId}
        onClick={() => setShowArtifact(open => !open)}>{showArtifact ? "返回对话" : "查看" + title}</Button>
    </div>}
    <div className={`${mac["chat-panel"]} min-h-0 min-w-0 flex-1 flex-col ${mobileOutput ? "hidden md:flex" : "flex"}`}><WorkshopMaterialsContext.Provider value={materialSlot}><MaterialsMountContext.Provider value={setMaterialSlot}><OptionsMountContext.Provider value={setOptionsSlot}><WorkshopOptionsContext.Provider value={optionsSlot}>{children}</WorkshopOptionsContext.Provider></OptionsMountContext.Provider></MaterialsMountContext.Provider></WorkshopMaterialsContext.Provider></div>
    {!content && <aside aria-label={title} className={`${mac["artifact-panel"]} hidden border-l border-border-subtle bg-card lg:block lg:w-[44%] lg:shrink-0`}><h2 className={mac.artifactbar}>◇ 产物模板</h2><p className="mt-6 text-14 text-muted-foreground">完成讨论并确认后，可在这里查看{expectedOutput ?? aidtOutputNames[stage]}。</p></aside>}
    {content && <aside id={panelId} aria-label={title} data-aidt-artifact-stage={artifact ? stage : undefined} data-testid={stage === 2 ? "aidt-interview-artifacts" : "aidt-card-artifacts"}
      className={`${mac["artifact-panel"]} min-h-0 min-w-0 overflow-auto break-words bg-card md:block md:w-[44%] md:shrink-0 md:border-l md:border-border-subtle ${showArtifact ? "flex-1 md:flex-none" : "hidden"}`}>
      <h2 className={mac.artifactbar}>◇ 产物模板</h2>{content}
    </aside>}
  </div></InterviewOutputContext.Provider></DirectOutputContext.Provider>;
}
