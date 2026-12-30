"use client";

import { ClipboardList, Lightbulb, Search } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Each example includes all the source material needed for a useful first reply.
const samples = [
  {
    id: "meeting",
    icon: ClipboardList,
    zh: "整理会议",
    en: "Meeting notes",
    task: "请把这段会议记录整理成任务表，列出负责人、截止时间和验收标准。没有提到的信息请标为待确认。\n\n周一例会：小林周三前完成注册页原型，Alex 周五约 3 位新用户试用。下周一复盘，会议主持人还没定。",
    prompt:
      "Turn these notes into a task table with owners, deadlines and acceptance criteria. Flag any missing details.\n\nMonday meeting: Lin will prototype signup by Wednesday. Alex will invite 3 new users to test it on Friday. Our retrospective is next Monday. We haven't chosen a facilitator yet.",
  },
  {
    id: "prototype",
    icon: Lightbulb,
    zh: "拆解原型",
    en: "Prototype",
    task: "我们是一个 3 人开发团队，要在一周内做出一个把会议结论转成任务的原型。\n\n请给出最小功能范围、首屏草图说明和今天就能验证的一个假设。",
    prompt:
      "Our team of three has a week to prototype a tool that turns meeting decisions into tasks. Propose a minimal scope, a first-screen sketch in words and one hypothesis we can test today.",
  },
  {
    id: "feedback",
    icon: Search,
    zh: "分析反馈",
    en: "Feedback",
    task: "请从这三条试用反馈中找出最值得优先解决的问题，引用原话说明依据，再设计一个低成本验证实验。\n\n“我没看懂第一步该点哪里。”\n“我想先看效果再邀请同事。”\n“能不能给我一份填好的例子？”",
    prompt:
      "Prioritize one problem in these three trial comments, quote the evidence and suggest a low-cost test.\n\n“I didn't know where to click first.”\n“I want to see the result before inviting my team.”\n“Could I get a filled-in example?”",
  },
] as const;

export function FirstAiExamples({ onChoose, home = false }: { onChoose: (text: string) => void; home?: boolean }) {
  const zh = useI18n().locale === "zh-CN";
  const hint = zh ? "试试示例，编辑后再发送" : "Try an example and edit before sending";
  return (
    <div
      data-testid="first-ai-examples"
      role="group"
      aria-label={hint}
      className={cn("flex flex-wrap items-center gap-1.5", home ? "mt-2" : "mb-3 justify-center")}
    >
      {home && (
        <span className="hidden text-12 text-muted-foreground sm:inline">{zh ? "试试示例" : "Try an example"}</span>
      )}
      {samples.map(({ id, icon: Icon, task, prompt, en, zh: label }) => (
        <Button
          key={id}
          type="button"
          size="sm"
          variant="outline"
          data-testid={"first-ai-" + id}
          className="h-9 gap-1.5 rounded-full bg-card px-2 text-12 sm:px-3"
          onClick={() => onChoose(zh ? task : prompt)}
        >
          <Icon aria-hidden className="hidden size-3.5 sm:block" />
          {zh ? label : en}
        </Button>
      ))}
    </div>
  );
}
