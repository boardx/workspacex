"use client";

import { useContext, useEffect, useState } from "react";
import { AIDT_DEMO_TURN_MARKER, type AidtIntakeFieldId, type AidtIntakeStageId, type AidtIntakeState } from "@repo/contracts/aidt-stages";
import { ChatHostTextActionContext } from "@/components/chat/chat-host-panel";
import { Button } from "@/components/ui/button";
import type { ComposerOfferResult } from "@/lib/chat-workbench/use-composer-draft";
import { readAidtEntityIntake } from "../lib/live-aidt-stages";

const ENTITY_DEMO_VALUES: Record<AidtIntakeFieldId, string> = {
  people: "宁波算力园区的电网值班员和算力运营员",
  scene: "晚高峰时，一批可延期的模型训练与实时推理同时占用算力",
  initial: "两边无法及时确认供电余量和可改期时间",
  whyWorthStudying: "想知道双方怎样共同确认排期，保护需要持续运行的任务",
  sourceDetails: "团队演示假设，待实地调研",
  participant: "算力园区值班主管",
  goal: "如何判断哪些训练任务可以改期",
  original: "可以说说上一次需要调整任务排期时，你先做了什么吗？",
  quote: "我敢挪训练任务，但得先知道能挪多久。",
  context: "训练排期与园区晚高峰重叠。",
  priorBelief: "看到供电余量就能决定训练排期",
  observation: "在演示情境中，值班员还要逐项确认训练任务的截止时间",
  personaName: "算力园区值班主管",
  personaSituation: "晚高峰前，需要与电网值班员核对训练任务可改期的时段",
  personaBehavior: "先看供电余量，再逐项询问任务负责人最晚可启动的时间",
  personaNeed: "同时看清可用窗口和任务期限，并与电网值班员确认同一份排期",
  hmwText: "我们如何帮助算力值班主管在晚高峰与电网值班员确认可改期的训练任务，同时让关键推理持续运行？",
  sketchIdea: "共享供电窗口时间轴｜在同一张时间轴显示供电余量和训练任务可改期的窗口。",
  scamperIdea: "共享时间轴与双岗确认｜让电网与算力值班员对照同一排期，各自确认后再保存。",
  verificationQuestion: "两个岗位能否从同一个原型看出哪些训练可以改期，并各自找到同一可用窗口？",
  beforeTestBelief: "我们猜测，把供电余量和训练时限放在一起能减少来回沟通。",
  verificationBasis: "这来自小组演示讨论，尚无现场测试证据。",
  verificationLimits: "静态图只验证两位值班员能否理解排期与确认状态，无法验证实际供电或任务运行成效。",
  type: "九宫格动画插图故事板，展示双岗确认排期的过程。",
  situation: "园区晚高峰前，电网值班员和算力运营员同时核对晚间训练排期。",
  task: "各自从原型中找到可改期任务及其可用窗口，并指出双方在何处确认。",
};
const DEMO_INPUTS: Record<number, readonly (readonly [string, string])[]> = {
  4: [
    ["速写点子", "用一条共享时间轴显示供电窗口"],
    ["改造点子", "组合时间轴与双岗确认，把决定交给看到同一排期的两位值班员"],
    ["使用过程", "先查看可用窗口，再选择可延后的任务，最后由双方确认"],
    ["最想验证什么", "双方能否各自找到并确认同一个可用窗口，而不影响关键推理"],
  ],
  6: [
    ["测试目标", "观察两位值班员能否独立找到同一可用窗口"],
    ["测试任务", "在原型上选择可改期的训练任务，并说明哪些任务应继续执行"],
    ["当前要改进的列表", "演示假设：让可用窗口和等待确认状态更易区分，待真实测试验证"],
  ],
};

type DemoControls = { busy: boolean; offer: (text: string) => ComposerOfferResult };

export function AidtDemoInput({ stageId, messages, busy, offer }: DemoControls & {
  stageId: number;
  messages: readonly { role: string; content?: unknown }[];
}) {
  const inputs = DEMO_INPUTS[stageId] ?? [];
  const sentLabels = new Set(messages.flatMap(message => {
    if (message.role !== "user" || typeof message.content !== "string") return [];
    return message.content.split("\n").map(line => line.split(/[:：]/, 1)[0]?.trim());
  }));
  const next = inputs.find(([label]) => !sentLabels.has(label));
  return next ? <DemoField key={next[0]} label={next[0]} value={next[1]} busy={busy} offer={offer} /> : null;
}

type IntakeScope = DemoControls & { projectId: string; stageId: AidtIntakeStageId; entityId: string; sessionToken: string; destination?: "activity"; activityField?: AidtIntakeFieldId };

export function AidtEntityDemoInput({ revision, refreshKey, ...props }: IntakeScope & { revision?: number; refreshKey: number }) {
  // A new entity, save or completed turn starts a fresh request and discards the previous field.
  const key = JSON.stringify([props.projectId, props.stageId, props.entityId, props.sessionToken, revision, refreshKey]);
  return <AidtEntityDemoRequest key={key} {...props} />;
}

function AidtEntityDemoRequest({ projectId, stageId, entityId, sessionToken, busy, offer, destination, activityField }: IntakeScope) {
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
  if (result.phase !== "collecting" || !result.nextField || (activityField && result.nextField.id !== activityField)) return null;
  return <DemoField label={result.nextField.label} value={ENTITY_DEMO_VALUES[result.nextField.id]} busy={busy || host?.running === true} offer={offer} destination={destination} />;
}

function DemoField({ label, value, busy, offer, destination }: DemoControls & { label: string; value: string; destination?: "activity" }) {
  const [status, setStatus] = useState("");
  return <div className="flex flex-wrap items-center gap-2 py-2 text-12">
    <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => {
      const result = offer(destination === "activity" ? value : `${label}：${value}\n${AIDT_DEMO_TURN_MARKER}`);
      const accepted = destination === "activity" ? "已填入当前一项，请核对后记录。" : "已填入当前一项，发送后可填下一项。";
      setStatus(result === "accepted" ? accepted : result === "occupied" ? "输入框中已有内容。" : "输入框正在准备，请稍后再试。");
    }}>填入演示资料</Button>
    <span className="text-muted-foreground">当前示例 · {label}</span>
    {status && <span role="status" className="text-muted-foreground">{status}</span>}
  </div>;
}
