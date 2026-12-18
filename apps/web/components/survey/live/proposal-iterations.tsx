"use client";

import * as React from "react";
import { ArrowUpRight, Check, ClipboardList, Headphones, ShoppingBag, Users } from "lucide-react";
import { SURVEY_PROPOSAL_TEXT_MAX_CHARS, type SurveyMarkdownProposal } from "@repo/contracts/survey-markdown-proposal";
import { isSurveyPageElement } from "@repo/contracts/survey-question-types";
import { parseSurveyDesignMarkdown } from "@repo/contracts/survey-source";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";

const examples = [
  [Users, "新员工入职体验", "设计一份面向新员工的入职体验问卷，涵盖培训、团队融入和改进建议，共 6 题。",
    "Onboarding", "Ask new hires six questions about training, team integration and improvements."],
  [Headphones, "客户满意度", "设计一份客户服务满意度问卷，共 5 题。",
    "Customer satisfaction", "Create a five-question survey on customer service satisfaction."],
  [ShoppingBag, "消费偏好", "调研用户的消费习惯与购买偏好，共 8 题。",
    "Shopping habits", "Create eight questions about shopping habits and purchase preferences."],
] as const;

export function ProposalExamples({ onSelect }: { onSelect: (prompt: string) => void }) {
  const { locale } = useI18n();
  return <section className="space-y-2 text-13">
    <h3 className="font-medium">{locale === "en" ? "Start with an example" : "从示例开始"}</h3>
    <div className="divide-y divide-border">
      {examples.map(([Icon, title, prompt, titleEn, promptEn]) => (
        <button key={title} type="button" onClick={() => onSelect(locale === "en" ? promptEn : prompt)}
          className="flex w-full items-center gap-3 rounded-control p-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Icon aria-hidden className="size-4 shrink-0 text-primary"/>
          <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            <strong className="shrink-0 font-medium">{locale === "en" ? titleEn : title}</strong>
            <span className="text-12 text-muted-foreground">{locale === "en" ? promptEn : prompt}</span>
          </span>
          <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground"/>
        </button>
      ))}
    </div>
  </section>;
}

export type ProposalVersion = {
  number: number;
  basedOn?: number;
  // Snapshot the exact text sent to the model. The parent version can be edited later.
  baseMarkdown?: string;
  pendingChange?: string;
  request: string;
  proposal: SurveyMarkdownProposal;
  markdown: string;
};

export type Iterations = {
  versions: ProposalVersion[];
  active: ProposalVersion;
  onSelect: (version: number) => void;
  onChangeRequest: (value: string) => void;
  onRevise: (instructions: string) => void;
  busy: boolean;
  cancel: () => void;
};

export function sendOnShortcut(event: React.KeyboardEvent<HTMLTextAreaElement>, send: () => void) {
  if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) send();
}

// Each round explicitly includes only the chosen revision and the next change.
// Keep text within the same contract as single-turn requests, without truncation.
export function revisionText(markdown: string, change: string, english: boolean) {
  const context = english
    ? "Survey revision. Keep the wording, question IDs, types and logic not affected by this change. Provide the complete revised questionnaire."
    : "问卷修订。保留未涉及的题目、题号、题型和逻辑，生成完整的修订后问卷。";
  return [context, english ? "Requested changes" : "本轮修改需求", change.trim(),
    english ? "Current questionnaire" : "当前问卷", markdown].join("\n\n");
}

function VersionSummary({ markdown }: { markdown: string }) {
  const { t } = useI18n();
  const count = React.useMemo(() => {
    const parsed = parseSurveyDesignMarkdown(markdown);
    return parsed.ok ? parsed.draft.questions.filter(q => !isSurveyPageElement(q)).length : undefined;
  }, [markdown]);
  return count === undefined ? null : <span className="text-muted-foreground">{t("survey.workspace.questionCount", { count })}</span>;
}

function QuestionChanges({ version }: { version: ProposalVersion }) {
  const { locale } = useI18n();
  const en = locale === "en";
  const { baseMarkdown, markdown } = version;
  const changes = React.useMemo(() => {
    if (!baseMarkdown) return;
    const before = parseSurveyDesignMarkdown(baseMarkdown);
    const after = parseSurveyDesignMarkdown(markdown);
    if (!before.ok || !after.ok) return;
    const previous = new Map(before.draft.questions.filter(q => !isSurveyPageElement(q)).map(q => [q.id, q]));
    const edits: { kind: "added" | "changed" | "removed"; title: string; id: string }[] = [];
    for (const question of after.draft.questions) {
      if (isSurveyPageElement(question)) continue;
      const old = previous.get(question.id);
      previous.delete(question.id);
      // Inserting a question increments order for everything below it.
      if (!old || JSON.stringify({ ...old, order: question.order }) !== JSON.stringify(question)) {
        edits.push({ id: question.id, kind: old ? "changed" : "added", title: question.title });
      }
    }
    for (const { title, id } of previous.values()) edits.push({ id, title, kind: "removed" });
    return edits;
  }, [baseMarkdown, markdown]);
  if (!changes?.length) return null;
  const labels = en ? { added: "Added", changed: "Changed", removed: "Removed" }
    : { added: "新增", changed: "修改", removed: "移除" };
  return <details className="rounded-control border border-border px-3 py-2 text-12">
    <summary className="cursor-pointer text-primary">{en ? "Question changes" : "题目变更"} · {changes.length}</summary>
    <ul className="survey-scrollbar mt-2 max-h-32 space-y-1.5 overflow-auto">
      {changes.map(edit => <li key={edit.id} className="flex gap-2">
        <span className="shrink-0 text-muted-foreground">{labels[edit.kind]}</span>
        <span className="min-w-0 break-words">{edit.id} · {edit.title}</span>
      </li>)}
    </ul>
  </details>;
}

export function ProposalIterations({ versions, active, onSelect, onRevise, onChangeRequest, busy, cancel }: Iterations) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const change = active.pendingChange ?? "";
  const input = React.useRef<HTMLTextAreaElement>(null);
  const history = React.useRef<HTMLDivElement>(null);
  const label = (n: number) => en ? `Version ${n}` : `第 ${n} 版`;
  const remaining = SURVEY_PROPOSAL_TEXT_MAX_CHARS - revisionText(active.markdown, change, en).trim().length;
  const tooLong = remaining < 0;
  const canSend = !busy && !tooLong && !!change.trim();
  const latestVersion = versions.at(-1)?.number;
  React.useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [latestVersion]);
  const suggestions = en ? ["Add an overall rating", "Make question 2 optional", "Shorten to 5 questions"]
    : ["增加一道整体满意度评分题", "将第 2 题设为选答", "精简为 5 题"];
  return <section className="flex min-w-0 flex-col gap-3">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-14 font-semibold">{en ? "Refine with AI" : "迭代对话"}</h2>
      <span className="text-12 text-muted-foreground">{en ? "Previewing" : "当前预览"} {label(active.number)}</span>
    </header>
    <div ref={history} className="survey-scrollbar max-h-44 flex-1 space-y-3 overflow-y-auto p-1 md:max-h-[34vh]">
      {versions.map(version => {
        const selected = active.number === version.number;
        return <div key={version.number} className="space-y-2">
          {version.request && <p className="ml-auto max-w-[94%] whitespace-pre-wrap break-words rounded-container rounded-br-none bg-muted p-3 text-13">{version.request}</p>}
          {version.basedOn && <p className="text-12 text-muted-foreground">{en ? "Based on" : "基于"} {label(version.basedOn)}</p>}
          <button type="button" aria-label={label(version.number)} aria-pressed={selected} disabled={busy}
            onClick={() => onSelect(version.number)}
            className={`flex w-full flex-wrap items-center gap-2 rounded-control border p-3 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-primary bg-accent text-primary" : "border-border hover:bg-muted"}`}>
            <ClipboardList aria-hidden className="size-4"/>
            <span className="font-medium">{label(version.number)}</span>
            <VersionSummary markdown={version.markdown}/>
            {version.proposal.markdown !== version.markdown && <span className="text-12">{en ? "Edited" : "已手改"}</span>}
            {selected && <Check aria-hidden className="ml-auto size-4"/>}
          </button>
        </div>;
      })}
    </div>
    <QuestionChanges key={active.number} version={active}/>
    <div className="space-y-2">
      {!change && <div className="flex flex-wrap gap-1">{suggestions.map(suggestion =>
        <Button type="button" key={suggestion} size="sm" variant="secondary" className="bg-accent text-accent-foreground" disabled={busy} onClick={() => {
          onChangeRequest(suggestion); input.current?.focus();
        }}>{suggestion}</Button>)}</div>}
      <div className="rounded-container border border-border bg-card p-3 focus-within:ring-2 focus-within:ring-ring">
        <textarea ref={input} rows={3} maxLength={SURVEY_PROPOSAL_TEXT_MAX_CHARS}
          aria-label={en ? "Requested changes" : "修改要求"} value={change} disabled={busy} onChange={event => onChangeRequest(event.target.value)}
          aria-keyshortcuts="Control+Enter Meta+Enter" onKeyDown={event => sendOnShortcut(event, () => { if (canSend) onRevise(change.trim()); })}
          placeholder={en ? "Describe how to revise the selected version" : "描述想如何调整题目、题型或选项"}
          className="w-full resize-y bg-transparent text-13 leading-relaxed outline-none focus-visible:ring-0"/>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-12 text-muted-foreground">{en ? "Based on" : "基于"} {label(active.number)}
            {!tooLong && <> · {en ? `${remaining.toLocaleString(locale)} left` : `剩余 ${remaining.toLocaleString(locale)} 字符`}</>}
          </span>
          {busy ? <Button type="button" variant="outline" onClick={cancel}>{t("survey.import.cancel")}</Button> :
            <Button type="button" variant="primary" disabled={!canSend} onClick={() => onRevise(change.trim())}>
              {en ? "Send changes" : "发送修改"}
            </Button>}
        </div>
      </div>
      {busy && <p role="status" className="text-13">{t("survey.import.generating")}</p>}
      {tooLong && <p role="alert" className="text-13 text-destructive">{en
        ? `The draft and request exceed ${SURVEY_PROPOSAL_TEXT_MAX_CHARS} characters. Shorten them before sending.`
        : `原稿和修改要求合计超过 ${SURVEY_PROPOSAL_TEXT_MAX_CHARS} 字符，请精简后发送。`}</p>}
    </div>
    <p className="text-12 text-muted-foreground">{en
      ? "Only the selected version can be recovered after refresh. Compare changes before applying."
      : "刷新后最多可恢复当前版本。请核对题型和逻辑后再采用。"}</p>
  </section>;
}
