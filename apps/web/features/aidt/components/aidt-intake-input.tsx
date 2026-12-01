"use client";

import { useContext, useEffect, useState } from "react";
import { AIDT_DEMO_TURN_MARKER, type AidtIntakeStageId, type AidtIntakeState } from "@repo/contracts/aidt-stages";
import { ChatHostTextActionContext } from "@/components/chat/chat-host-panel";
import { Button } from "@/components/ui/button";
import type { ComposerOfferResult } from "@/lib/chat-workbench/use-composer-draft";
import { readAidtEntityIntake } from "../lib/live-aidt-stages";

const stageFields: Partial<Record<number, readonly string[]>> = {
  4: ["速写点子", "改造点子", "使用过程", "最想验证什么"],
  5: ["最想验证什么", "原型形式", "使用情境", "展示图说明"],
  6: ["测试目标", "测试任务", "当前要改进的列表"],
};

type InputControls = { busy: boolean; offer: (text: string) => ComposerOfferResult };

export function AidtStageInput({ stageId, messages, busy, offer }: InputControls & {
  stageId: number;
  messages: readonly { role: string; content?: unknown }[];
}) {
  const inputs = stageFields[stageId] ?? [];
  const sentLabels = new Set(messages.flatMap(message => {
    if (message.role !== "user" || typeof message.content !== "string") return [];
    if (message.content.trimEnd().endsWith(AIDT_DEMO_TURN_MARKER)) return [];
    return message.content.split("\n").flatMap(line => {
      const match = /^([^：:]+)[：:]\s*(\S.*)$/u.exec(line);
      return match ? [match[1]!.trim()] : [];
    });
  }));
  const next = inputs.find((label) => !sentLabels.has(label));
  return next ? <IntakeField key={next} label={next} busy={busy} offer={offer} /> : null;
}

type IntakeScope = InputControls & { projectId: string; stageId: AidtIntakeStageId; entityId: string; sessionToken: string };

export function AidtEntityIntakeInput({ revision, refreshKey, ...props }: IntakeScope & { revision?: number; refreshKey: number }) {
  // A new entity, save or completed turn starts a fresh request and discards the previous field.
  const key = JSON.stringify([props.projectId, props.stageId, props.entityId, props.sessionToken, revision, refreshKey]);
  return <AidtEntityIntakeRequest key={key} {...props} />;
}

function AidtEntityIntakeRequest({ projectId, stageId, entityId, sessionToken, busy, offer }: IntakeScope) {
  const host = useContext(ChatHostTextActionContext);
  const [result, setResult] = useState<AidtIntakeState | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void readAidtEntityIntake(projectId, stageId, entityId, sessionToken, controller.signal).then(value => {
      if (!controller.signal.aborted) setResult(value);
    }).catch(() => {
      if (!controller.signal.aborted) setResult("error");
    });
    return () => controller.abort();
  }, [projectId, stageId, entityId, sessionToken, attempt]);
  if (result === null) return <p role="status" className="py-2 text-12 text-muted-foreground">正在读取当前要补充的信息…</p>;
  if (result === "error") return <div role="alert" className="flex items-center gap-2 py-2 text-12">
    <p>暂时无法读取当前要补充的信息。</p>
    <Button type="button" size="sm" variant="ghost" onClick={() => { setResult(null); setAttempt(value => value + 1); }}>重试</Button>
  </div>;
  if (result.phase !== "collecting" || !result.nextField) return null;
  return <IntakeField key={result.nextField.id} label={result.nextField.label} busy={busy || host?.running === true} offer={offer} />;
}

function IntakeField({ label, busy, offer }: InputControls & { label: string }) {
  const [status, setStatus] = useState("");
  return <div className="flex flex-wrap items-center gap-2 py-2 text-12">
    <span className="font-medium">当前输入 · {label}</span>
    <Button size="sm" type="button" variant="outline" disabled={busy} onClick={event => {
      const result = offer(`${label}：`);
      if (result === "accepted") {
        const workspace = event.currentTarget.closest('[data-testid="aidt-chat-host"]');
        workspace?.querySelector<HTMLTextAreaElement>('[data-testid="copilotkit-v2-input"]')?.focus();
      }
      setStatus(result === "accepted" ? "请在输入框填写小组的实际情况，然后发送。" : result === "occupied" ? "输入框中已有内容。" : "输入框正在准备，请稍后再试。");
    }}>填写当前项</Button>
    {status && <span role="status" className="text-muted-foreground">{status}</span>}
  </div>;
}
