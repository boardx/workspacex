"use client";

import { useRef, useState, type FormEvent } from "react";
import { AIDT_CRAZY_EIGHTS_DURATION_MS, AIDT_SCAMPER_DIMENSIONS, type AidtBrainstorm, type AidtGuidedBrainstorm, type AidtScamperDimension } from "@repo/contracts/aidt-brainstorm";
import { Button } from "@/components/ui/button";
import type { AidtGuidedBrainstormAction } from "../lib/aidt-brainstorm";
import { useAidtCardTimer } from "./aidt-card-timer";
import { AidtEntityDemoInput } from "./aidt-demo-input";

type Idea = { id: string; title: string; description: string };
type Props = {
  projectId: string;
  sessionToken: string;
  session: AidtBrainstorm & { guided: AidtGuidedBrainstorm };
  revision?: number;
  ideas: readonly Idea[];
  disabled: boolean;
  onAction: (action: AidtGuidedBrainstormAction) => Promise<boolean>;
};

function CrazyEightTimer({ projectId, entityId, sessionToken, disabled, onShare }: {
  projectId: string;
  entityId: string;
  sessionToken: string;
  disabled: boolean;
  onShare: () => void;
}) {
  const { timer, seconds, time, ready, canControl, busy, error, readFailed, send } = useAidtCardTimer({ projectId, stageId: 4, entityId, sessionToken });
  const currentFrame = Math.max(1, Math.min(8, 9 - Math.ceil(seconds / 60)));
  return <>
    <p className="text-muted-foreground">每人独立画八格，每分钟换一格，每格表达一个点子。</p>
    {timer && <p role="timer" className="tabular-nums">第 {currentFrame} / 8 格 · {time}</p>}
    {ready && canControl && <Button type="button" size="sm" variant="outline" disabled={disabled || busy}
      onClick={timer ? onShare : () => void send({ action: "start", durationMs: AIDT_CRAZY_EIGHTS_DURATION_MS })}>{timer ? "进入分享" : "开始 Crazy 8s"}</Button>}
    {!ready && !readFailed && <p role="status" className="text-muted-foreground">正在同步计时器…</p>}
    {readFailed && <p role="alert">暂时无法同步计时器，稍后会自动重试。</p>}
    {error && <p role="alert">{error}</p>}
  </>;
}

export function AidtGuidedIdeation({ projectId, sessionToken, session, revision, ideas, disabled, onAction }: Props) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);
  const { guided } = session;
  const seed = ideas.find(idea => idea.id === guided.seedIdeaId);
  const sketches = ideas.filter(idea => !guided.variants.some(variant => variant.ideaId === idea.id));
  const field = guided.phase === "sharing" && session.candidates.length < session.count - 1 ? "速写点子"
    : guided.phase === "scamper" && guided.dimension && session.candidates.length < session.count ? "改造点子" : null;
  const busy = disabled || saving;

  async function apply(action: AidtGuidedBrainstormAction) {
    if (disabled || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFailed(false);
    try {
      if (await onAction(action)) setText("");
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const [title = "", description = "", ...extra] = text.split(/[｜|]/u).map(value => value.trim());
  const canRecord = title.length >= 2 && title.length <= 120 && description.length >= 5 && description.length <= 1000 && !extra.length;
  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!field || !canRecord) return;
    void apply({ kind: guided.phase === "sharing" ? "record-sketch" : "record-variant", idea: { id: `${session.id}-${crypto.randomUUID()}`, title, description } });
  }

  return <section className="space-y-2 rounded-container border border-border p-3" aria-label="发散活动" data-testid="aidt-guided-ideation" data-phase={guided.phase}>
    <p className="break-words font-medium">本轮 HMW · {session.source.text}</p>
    <h3 className="font-medium">{guided.phase === "scamper" ? "第二轮 · SCAMPER" : guided.phase === "selecting" ? "比较并选择一个点子" : "第一轮 · Crazy 8s"}</h3>
    {guided.phase === "sketching" && <CrazyEightTimer projectId={projectId} entityId={session.id} sessionToken={sessionToken} disabled={busy} onShare={() => void apply({ kind: "share" })} />}
    {guided.phase === "sharing" && <>
      <p>逐人分享速写，每次记录一个点子。分享结束后，选择一个作为改造起点。</p>
      {sketches.length > 0 && <label className="block">改造起点
        <select className="ml-2 max-w-full rounded-control border border-border bg-background p-1" value="" disabled={busy}
          onChange={event => void apply({ kind: "choose-seed", ideaId: event.target.value })}>
          <option value="" disabled>选择已分享的点子</option>
          {sketches.map(idea => <option key={idea.id} value={idea.id}>{idea.title}</option>)}
        </select>
      </label>}
    </>}
    {guided.phase === "scamper" && <>
      {seed && <p>改造起点 · {seed.title}</p>}
      <label className="block">改造维度
        <select className="ml-2 max-w-full rounded-control border border-border bg-background p-1" value={guided.dimension ?? ""} disabled={busy || session.candidates.length >= session.count}
          onChange={event => void apply({ kind: "choose-dimension", dimension: event.target.value as AidtScamperDimension })}>
          <option value="" disabled>选择一种改造方式</option>
          {Object.entries(AIDT_SCAMPER_DIMENSIONS).map(([id, dimension]) => <option key={id} value={id}>{id} · {dimension.label}</option>)}
        </select>
      </label>
      {guided.dimension && <p>{AIDT_SCAMPER_DIMENSIONS[guided.dimension].prompt}</p>}
      {guided.variants.length > 0 && <ul className="list-disc space-y-1 pl-5">{guided.variants.map(variant => {
        const idea = ideas.find(item => item.id === variant.ideaId);
        return idea && <li key={variant.ideaId}>{idea.title} · {variant.dimension} {AIDT_SCAMPER_DIMENSIONS[variant.dimension].label}</li>;
      })}</ul>}
    </>}
    {field && <form className="space-y-2" onSubmit={record}>
      <label className="block">{field}
        <textarea className="mt-1 block w-full rounded-control border border-border bg-background p-2" value={text} disabled={busy}
          onChange={event => setText(event.target.value)} maxLength={1121} rows={2} placeholder="名称｜帮助谁、怎么帮" />
      </label>
      <AidtEntityDemoInput key={field} projectId={projectId} stageId={4} entityId={session.id} sessionToken={sessionToken}
        revision={revision} refreshKey={0} busy={busy} destination="activity" activityField={guided.phase === "sharing" ? "sketchIdea" : "scamperIdea"} offer={value => {
          if (text.trim()) return "occupied";
          setText(value);
          return "accepted";
        }} />
      <Button type="submit" size="sm" variant="outline" disabled={busy || !canRecord}>记录为候选</Button>
    </form>}
    {guided.phase === "scamper" && guided.variants.length > 0 && <Button type="button" size="sm" variant="outline" disabled={busy}
      onClick={() => void apply({ kind: "finish-variants" })}>结束改造，进入筛选</Button>}
    {saving && <p role="status" className="text-muted-foreground">正在保存活动进度…</p>}
    {failed && <p role="alert">未能保存。请核对当前活动进度，或修改重复点子后重试。</p>}
  </section>;
}
