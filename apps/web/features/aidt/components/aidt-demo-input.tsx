"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ComposerOfferResult } from "@/lib/chat-workbench/use-composer-draft";

const DEMO_INPUTS: Record<number, readonly (readonly [string, string])[]> = {
  1: [
    ["目标用户", "宁波算力园区的电网值班员和算力运营员"],
    ["具体场景", "晚高峰时，一批可延期的模型训练与实时推理同时占用算力"],
    ["遇到的问题", "两边无法及时确认供电余量和可改期时间"],
    ["选题理由", "想知道双方怎样共同确认排期，保护需要持续运行的任务"],
    ["问题来源", "团队演示假设，待实地调研"],
  ],
  2: [
    ["访谈对象", "算力园区值班主管"],
    ["想了解什么", "如何判断哪些训练任务可以改期"],
    ["访谈问题初稿", "可以说说上一次需要调整任务排期时，你先做了什么吗？"],
  ],
  3: [
    ["原先想法", "看到供电余量就能决定训练排期"],
    ["画像初稿", "算力园区值班主管，需要同时核对可用窗口与任务期限"],
    ["HMW", "我们如何帮助值班主管在晚高峰与电网值班员一起确认可改期任务？"],
  ],
  4: [
    ["速写点子", "用一条共享时间轴显示供电窗口"],
    ["改造点子", "组合时间轴与双岗确认，把决定交给看到同一排期的两位值班员"],
    ["使用过程", "先查看可用窗口，再选择可延后的任务，最后由双方确认"],
    ["最想验证什么", "双方能否各自找到并确认同一个可用窗口，而不影响关键推理"],
  ],
  5: [
    ["最想验证什么", "值班员能否从同一张图迅速辨认可改期任务和需持续运行的推理"],
    ["原型形式", "九宫格动画插图故事板"],
    ["使用情境", "园区晚高峰，两个岗位一起核对新排期"],
    ["展示图说明", "表现从发现供电余量收紧、核对任务到双方确认排期的全过程"],
  ],
  6: [
    ["测试目标", "观察两位值班员能否独立找到同一可用窗口"],
    ["测试任务", "在原型上选择可改期的训练任务，并说明哪些任务应继续执行"],
    ["当前要改进的列表", "演示假设：让可用窗口和等待确认状态更易区分，待真实测试验证"],
  ],
};

export function AidtDemoInput({ stageId, messages, busy, offer }: {
  stageId: number;
  messages: readonly { role: string; content?: unknown }[];
  busy: boolean;
  offer: (text: string) => ComposerOfferResult;
}) {
  const [status, setStatus] = useState("");
  const inputs = DEMO_INPUTS[stageId] ?? [];
  const sentLabels = new Set(messages.flatMap(message => {
    if (message.role !== "user" || typeof message.content !== "string") return [];
    return message.content.split("\n").map(line => line.split(/[:：]/, 1)[0]?.trim());
  }));
  const next = inputs.find(([label]) => !sentLabels.has(label));
  if (!next) return null;

  return <div className="flex flex-wrap items-center gap-2 py-2 text-12">
    <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => {
      const [label, value] = next;
      const result = offer(`${label}：${value}\n（演示资料）`);
      setStatus(result === "accepted" ? "已填入当前一项，发送后可填下一项。" : result === "occupied" ? "输入框中已有内容。" : "输入框正在准备，请稍后再试。");
    }}>填入演示资料</Button>
    <span className="text-muted-foreground">当前示例 · {next[0]}</span>
    {status && <span role="status" className="text-muted-foreground">{status}</span>}
  </div>;
}
