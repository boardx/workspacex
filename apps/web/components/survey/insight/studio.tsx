"use client";

import { recentRange } from "@/lib/survey/local-range";
import { useEffect, useRef, useMemo, useState, type ReactNode } from "react";
import { BriefcaseBusiness, CalendarDays, ChartColumn, FileChartColumn, RefreshCw } from "lucide-react";
import { SURVEY_REPORT_SHARE_MIN_SAMPLE as minimum } from "@repo/contracts/survey-report";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import type { AnalysisBatch } from "@/lib/survey/summary-measures";
import { analyze, type Insights } from "./analysis";
import { Dashboard } from "./dashboard";
import { DateComparison, submissionCalendar } from "./date-comparison";
import type { DateRange } from "./periods";
import { buildPaper, reportNames, type Draft, type ReportOptions } from "./paper";
import type { ReportKind } from "./types";
import { Reader } from "./reader";

type Props = AnalysisBatch & {
  title: string;
  batchVersion?: number;
  batchPicker: ReactNode;
  children: ReactNode;
  onRefresh?: () => void;
};
const icons = { survey: FileChartColumn, consulting: BriefcaseBusiness, dashboard: ChartColumn };
const kinds = ["survey", "consulting"] as const;
type Snapshot = Draft & { basis: string };
type LocalDraft = { current: Snapshot; undo: Snapshot[]; redo: Snapshot[] };
type Drafts = Partial<Record<ReportKind, LocalDraft>>;
const push = (stack: Snapshot[], value: Snapshot) => [...stack.slice(-9), value];

export function InsightStudio({
  title,
  batchVersion,
  batchPicker,
  children,
  onRefresh,
  questions,
  responses,
}: Props) {
  const { locale } = useI18n(),
    en = locale === "en";
  const say = (zh: string, english: string) => (en ? english : zh);
  const [range, setRange] = useState<DateRange>({ from: "", until: "" });
  const [dayOrigin, setDayOrigin] = useState<DateRange>();
  const data = useMemo(
    () => analyze({ questions, responses }, en, range.from, range.until),
    [questions, responses, en, range],
  );
  const [active, setActive] = useState<ReportKind | "dashboard">("dashboard");
  const [creating, setCreating] = useState<ReportKind>();
  const [drafts, setDrafts] = useState<Drafts>({});
  const [previous, setPrevious] = useState<{ range: typeof range; drafts: Drafts }>();
  // A poll can update another batch or an out-of-range response. Compare only the
  // filtered aggregate, never retain raw answers or remount the editor during a poll.
  const basis = useMemo(() => JSON.stringify(data), [data]);
  const names = { ...reportNames(en), dashboard: say("数据看板", "Dashboard") };
  const history = active === "dashboard" ? undefined : drafts[active];
  const draft = history?.current;
  function commit(next: Snapshot) {
    const id = next.paper.kind;
    const old = drafts[id];
    setDrafts({ ...drafts, [id]: { current: next, undo: old ? push(old.undo, old.current) : [], redo: [] } });
  }
  function step(direction: "undo" | "redo") {
    if (!history || active === "dashboard") return;
    const current = history[direction].at(-1);
    if (!current) return;
    const back = direction === "undo" ? "redo" : "undo";
    setDrafts({
      ...drafts,
      [active]: {
        current,
        [direction]: history[direction].slice(0, -1),
        [back]: push(history[back], history.current),
      },
    });
  }
  const scope = [
    batchVersion ? "v" + batchVersion : "",
    [...new Set([range.from || data.timeline[0]?.date, range.until || data.timeline.at(-1)?.date])]
      .filter(Boolean)
      .join(" – "),
  ]
    .filter(Boolean)
    .join(" · ");
  const invalid = !!range.until && range.from > range.until;
  const enough = data.valid >= minimum && !invalid;
  const picker = useRef<HTMLDetailsElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const calendar = useMemo(() => submissionCalendar(responses), [responses]);
  const { latest } = calendar;
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (picker.current?.open && !picker.current.contains(e.target as Node)) picker.current.open = false;
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  const closeRange = () => {
    if (!picker.current) return;
    picker.current.open = false;
    picker.current.querySelector("summary")?.focus();
  };
  function applyRange(from: string, until: string, close = true, origin?: DateRange) {
    if (close && picker.current?.open) closeRange();
    if (from === range.from && until === range.until) return;
    setDayOrigin(origin);
    const restore = previous && previous.range.from === from && previous.range.until === until ? previous : undefined;
    if (Object.keys(drafts).length) setPrevious({ range, drafts });
    else if (restore) setPrevious(undefined);
    setRange({ from, until });
    setDrafts(restore?.drafts ?? {});
  }
  const swapDates = invalid && (
    <Button size="sm" variant="outline" onClick={() => applyRange(range.until, range.from)}>
      {say("互换起止日期", "Swap dates")}
    </Button>
  );
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex max-w-full flex-wrap gap-1" aria-label={say("分析视图", "Analysis view")}>
          {(["dashboard", ...kinds] as const).map((id) => {
            const Icon = icons[id];
            return (
              <Button
                key={id}
                size="sm"
                variant="ghost"
                aria-pressed={active === id}
                className={
                  active === id
                    ? "bg-accent px-2 text-accent-foreground sm:px-3"
                    : "px-2 text-muted-foreground sm:px-3"
                }
                onClick={() => (id !== "dashboard" && !drafts[id] ? setCreating(id) : setActive(id))}
              >
                <Icon aria-hidden className="hidden size-4 sm:block" />
                {names[id]}
              </Button>
            );
          })}
        </nav>
        {active === "dashboard" ? (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {batchPicker}
            <details
              className="relative max-w-full"
              ref={picker}
              onToggle={e => setPickerOpen(e.currentTarget.open)}
              onKeyDown={(e) => {
                if (e.key === "Escape") closeRange();
              }}
            >
              <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md border border-border bg-card px-3 text-13">
                <CalendarDays aria-hidden className="size-4" />
                {range.from || range.until
                  ? [range.from || "…", range.until || "…"].join(" – ")
                  : say("全部日期", "All dates")}
              </summary>
              <div className="z-20 mt-1 grid w-56 max-w-[75vw] gap-3 rounded-lg border border-border bg-card p-4 shadow-lg sm:absolute sm:right-0">
                {Number.isFinite(latest) && (
                  <div className="grid gap-1 text-12">
                    {say("截至本批次最后提交日", "Through last submission")}
                    <div className="flex gap-1">
                      {[7, 30].map((n) => (
                        <Button
                          size="sm"
                          key={n}
                          variant="outline"
                          onClick={() => {
                            const dates = recentRange(latest, n);
                            applyRange(dates.from, dates.to);
                          }}
                        >
                          {en ? "Last " + n + " days" : "近 " + n + " 天"}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                {(["from", "until"] as const).map((field, index) => (
                  <label key={field} className="grid gap-1 text-12">
                    {index ? say("截止日期", "End date") : say("起始日期", "Start date")}
                    <Input
                      className="h-9 w-full text-12"
                      type="date"
                      aria-invalid={(field === "until" && invalid) || undefined}
                      aria-label={index ? say("截止日期", "End date") : say("起始日期", "Start date")}
                      value={range[field]}
                      onChange={(e) =>
                        field === "from"
                          ? applyRange(e.target.value, range.until, false)
                          : applyRange(range.from, e.target.value, false)
                      }
                    />
                  </label>
                ))}
                {pickerOpen && swapDates}
                <Button size="sm" variant="outline" onClick={() => applyRange("", "")}>
                  {say("清除日期", "Clear range")}
                </Button>
              </div>
            </details>
            {onRefresh && (
              <Button
                variant="ghost"
                size="sm"
                aria-label={say("刷新分析数据", "Refresh analysis")}
                onClick={onRefresh}
              >
                <RefreshCw aria-hidden className="size-4" />
              </Button>
            )}
            <Button size="sm" variant="primary" disabled={!enough} onClick={() => setCreating("survey")}>
              <FileChartColumn aria-hidden className="size-4" />
              {say("生成图文报告", "Create illustrated report")}
            </Button>
          </div>
        ) : (
          <span className="text-12 text-muted-foreground">
            {say(
              "报告仅保留在当前页面，离开或切换范围前请导出。",
              "Export before leaving this page or changing the scope.",
            )}
          </span>
        )}
      </div>
      {!draft && previous && (
        <div className="flex flex-wrap items-center gap-2 text-13 text-muted-foreground">
          {say("上次范围有报告草稿", "Drafts available for the previous range")}
          <Button
            size="sm"
            variant="outline"
            onClick={() => applyRange(previous.range.from, previous.range.until)}
          >
            {say("恢复范围与草稿", "Restore range and drafts")}
          </Button>
        </div>
      )}
      {draft ? (
        <Reader
          key={draft.paper.kind}
          draft={draft}
          stale={draft.basis !== basis}
          undo={history?.undo.length ? () => step("undo") : undefined}
          redo={history?.redo.length ? () => step("redo") : undefined}
          onChange={(d) => commit({ ...d, basis: draft.basis })}
          onCreate={() => setCreating(draft.paper.kind)}
          onBack={() => setActive("dashboard")}
        />
      ) : (
        <>
          {invalid ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-13 text-destructive">
                {say("截止日期须晚于或等于起始日期。", "End date cannot precede start date.")}
              </p>
              {!pickerOpen && swapDates}
            </div>
          ) : (
            <>
              <DateComparison en={en} data={data} calendar={calendar}
                onShift={({ from, until }) => applyRange(from, until, true, dayOrigin)}
                onBack={dayOrigin && (() => applyRange(dayOrigin.from, dayOrigin.until))} />
              <Dashboard data={data} en={en} onScope={(day) => applyRange(day, day, true, day ? range : undefined)} />
            </>
          )}
          {!enough && !invalid && (
            <p className="text-13 text-muted-foreground">
              {say(
                "至少需要 " + minimum + " 份有效答卷才可生成图文报告。",
                "Illustrated reports require " + minimum + " valid responses.",
              )}
            </p>
          )}
          {children && (range.from || range.until) && (
            <p className="text-13 text-muted-foreground">
              {say(
                "以下模板报告覆盖整个批次，不受上方日期筛选影响。",
                "The template report below covers the entire batch, regardless of the date filter.",
              )}
            </p>
          )}
          {children}
        </>
      )}
      {creating && (
        <ReportDialog
          data={data}
          scope={scope}
          enabled={enough}
          title={title}
          initial={creating}
          drafts={drafts}
          en={en}
          close={() => setCreating(undefined)}
          onSave={(options) => {
            const next = buildPaper(data, options, scope, en);
            commit({ ...next, basis });
            setActive(options.kind);
            setCreating(undefined);
          }}
        />
      )}
    </div>
  );
}

function ReportDialog({
  data,
  scope,
  enabled,
  title,
  initial,
  drafts,
  en,
  close,
  onSave,
}: {
  data: Insights;
  scope: string;
  enabled: boolean;
  title: string;
  initial: ReportKind;
  drafts: Drafts;
  en: boolean;
  close: () => void;
  onSave: (options: ReportOptions) => void;
}) {
  const say = (zh: string, english: string) => (en ? english : zh);
  const [kind, setKind] = useState(initial);
  const questions = data.measures.filter((q) => q.base >= minimum);
  function defaults(id: ReportKind) {
    const previous = drafts[id]?.current.options;
    return {
      name: previous?.title,
      audience: previous?.audience,
      cost: String(previous?.cost ?? ""),
      margin: String(previous?.margin ?? ""),
      objective: previous?.objective ?? "",
      focus:
        previous?.focus ??
        questions.find((q) => q.multiple)?.id ??
        questions.find((q) => q.options.length)?.id ??
        questions[0]?.id ??
        "",
    };
  }
  const [forms, setForms] = useState(() => ({
    survey: defaults("survey"),
    consulting: defaults("consulting"),
  }));
  const { name, audience, cost, margin, objective, focus } = forms[kind];
  function update(field: keyof typeof forms.survey, value: string) {
    setForms((old) => ({ ...old, [kind]: { ...old[kind], [field]: value } }));
  }
  const selected = questions.find((q) => q.id === focus);
  const invalidFocus = !selected && (!!focus || questions.length > 0);
  const names = reportNames(en);
  const reportTitle = name ?? title + " · " + names[kind];
  const reader =
    audience ??
    (kind === "survey"
      ? say("市场研究团队", "Research team")
      : say("管理层与业务负责人", "Executive sponsors"));
  const scenario = kind === "consulting" && !!(cost || margin);
  const validCost = !scenario || [cost, margin].every((v) => /^[1-9]\d{0,6}$/.test(v));
  const info =
    kind === "survey"
      ? say(
          "呈现研究方法、题目分布、交叉分析和后续研究。",
          "Methods, distributions, co-selections and further research.",
        )
      : say(
          "比较方案，设计试点，测算成本并明确复盘条件。",
          "Alternatives, pilot design, break-even and decision rules.",
        );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-w-2xl overflow-y-auto p-5 sm:p-7">
        <DialogTitle>{say("生成图文报告", "Create illustrated report")}</DialogTitle>
        <DialogDescription className="rounded-lg bg-muted p-3 text-13 leading-6">
          {enabled
            ? scope +
              " · " +
              say(
                "有效答卷 " + data.valid + " 份，未纳入 " + (data.pending + data.excluded) + " 份。",
                data.valid + " valid, " + (data.pending + data.excluded) + " omitted.",
              )
            : say(
                "需要至少 " + minimum + " 份有效答卷，请检查回收进度和筛选日期。",
                "At least " + minimum + " valid responses required. Check dates or collect more.",
              )}
        </DialogDescription>
        <div className="grid grid-cols-2 gap-3">
          {kinds.map((id) => {
            const Icon = icons[id];
            return (
              <button
                type="button"
                key={id}
                aria-pressed={id === kind}
                onClick={() => setKind(id)}
                className={
                  id === kind
                    ? "rounded-xl border border-accent-foreground bg-accent p-4 text-left text-accent-foreground"
                    : "rounded-xl border border-border p-4 text-left"
                }
              >
                <Icon aria-hidden className="mb-2 size-5" />
                <strong className="text-14">{names[id]}</strong>
              </button>
            );
          })}
        </div>
        <p className="text-13 text-muted-foreground">{info}</p>
        <label className="grid gap-2 text-13 font-medium">
          {say("报告标题", "Report title")}
          <Input maxLength={240} value={reportTitle} onChange={(e) => update("name", e.target.value)} />
        </label>
        <label className="grid gap-2 text-13 font-medium">
          {say("阅读对象", "Audience")}
          <Input maxLength={80} value={reader} onChange={(e) => update("audience", e.target.value)} />
        </label>
        <label className="grid gap-2 text-13 font-medium">
          {say("研究目标（选填）", "Research objective (optional)")}
          <Input value={objective} maxLength={240} onChange={(e) => update("objective", e.target.value)} />
        </label>
        {(questions.length > 0 || invalidFocus) && (
          <label className="grid min-w-0 gap-2 text-13 font-medium">
            {say("重点分析题目", "Focus question")}
            <select
              className="h-10 w-full min-w-0 rounded-md border border-border bg-card px-2"
              value={focus}
              onChange={(e) => update("focus", e.target.value)}
            >
              {invalidFocus && (
                <option value={focus} disabled>
                  {say("请重新选择", "Choose again")}
                </option>
              )}
              {!questions.length && <option value="">{say("仅回收概况", "Collection only")}</option>}
              {questions.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {invalidFocus ? (
          <p role="alert" className="text-13 text-destructive">
            {say("题目样本发生变化，请重新选择重点。", "The sample changed. Choose a focus again.")}
          </p>
        ) : (
          selected && (
            <p className="text-12 text-muted-foreground">
              {say(
                "本题展示 " + selected.visible + " 份，有效作答 " + selected.base + " 份。",
                "Shown to " + selected.visible + ", with " + selected.base + " valid answers.",
              )}
            </p>
          )
        )}
        {kind === "consulting" && (
          <>
            <div className="grid gap-3 text-13 sm:grid-cols-2">
              <label>
                {say("新增固定成本（元，选填）", "Fixed cost (CNY, optional)")}
                <Input inputMode="numeric" value={cost} onChange={(e) => update("cost", e.target.value)} />
              </label>
              <label>
                {say("单次净贡献（元，选填）", "Unit contribution (CNY, optional)")}
                <Input
                  inputMode="numeric"
                  value={margin}
                  onChange={(e) => update("margin", e.target.value)}
                />
              </label>
            </div>
            {scenario && validCost && (
              <p role="status" className="text-13">
                {say(
                  "预计盈亏平衡量为 " + Math.ceil(Number(cost) / Number(margin)) + " 次。",
                  "Break-even volume of " + Math.ceil(Number(cost) / Number(margin)) + " conversions.",
                )}
              </p>
            )}
            {!validCost && (
              <p role="alert" className="text-12 text-destructive">
                {say(
                  "请同时输入两项 1 至 9,999,999 的整数，或全部留空。",
                  "Enter two whole numbers between 1 and 9,999,999 or leave both blank.",
                )}
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-12 text-muted-foreground">
            {say(
              "只在当前页面保留，同类新报告将覆盖原稿。",
              "Session only. Replaces the current draft of this type.",
            )}
          </span>
          <Button
            variant="primary"
            disabled={!enabled || invalidFocus || !validCost || !reportTitle.trim() || !reader.trim()}
            onClick={() =>
              onSave({
                kind,
                title: reportTitle.trim(),
                audience: reader.trim(),
                focus,
                objective: objective.trim(),
                ...(scenario ? { cost: Number(cost), margin: Number(margin) } : {}),
              })
            }
          >
            {en ? "Generate " + names[kind] : "生成" + names[kind]}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
