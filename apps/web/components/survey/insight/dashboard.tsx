import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SURVEY_REPORT_SHARE_MIN_SAMPLE as minimum } from "@repo/contracts/survey-report";
import { type Insights, type Measure } from "./analysis";
import { f, matrix, pc, trend } from "./graphics";
import { GraphicView } from "./graphic-view";

const panel = "min-w-0 rounded-xl border border-border bg-card p-4 sm:p-6";

function peakSummary(days: Insights["timeline"], validOnly: boolean, en: boolean) {
  const field = validOnly ? "valid" : "total";
  const peak = days.reduce((high, day) => Math.max(high, day[field]), 0);
  if (!peak) return en ? "No valid responses in this period." : "所选时段暂无有效答卷。";
  const peaks = days.filter(day => day[field] === peak);
  const dates = peaks.slice(0, 2).map(day => day.date).join(en ? ", " : "、");
  const tie = peaks.length > 1 ? (en ? ` · ${f(peaks.length)} days tied` : ` · 共 ${f(peaks.length)} 天并列`) : "";
  return (en ? `Daily peak ${f(peak)}` : `单日峰值 ${f(peak)} 份`) + " · " + dates + (peaks.length > 2 ? "…" : "") + tie;
}

function choiceGap(item: Measure, en: boolean) {
  const [first, second] = item.options;
  if (!first || !second) return null;
  if (first.num === second.num) {
    const tied = item.options.filter(option => option.num === first.num).length;
    const share = pc(first.num, item.base);
    return en ? `${tied} options tied for first at ${share} each` : `${tied} 项并列第一，选择率均为 ${share}`;
  }
  const gap = ((first.num - second.num) * 100) / item.base;
  const points = gap < 0.1 ? "<0.1" : gap.toFixed(1);
  return en ? `Top two selection rates differ by ${points} percentage points` : `前两项选择率相差 ${points} 个百分点`;
}

function CoSelection({ item, en }: { item: Measure; en: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const graphic = expanded ? matrix(item, en) : null;
  return (
    <details className="mt-3 text-13" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer text-accent-foreground">{en ? "Co-selection heatmap" : "共选热图"}</summary>
      {graphic && (
        <div className="mt-3 space-y-2">
          <GraphicView graphic={graphic} en={en} hideTitle />
          <details className="text-12">
            <summary className="cursor-pointer text-muted-foreground">{en ? "Chart text" : "图表文字版"}</summary>
            <p className="mt-2 break-words leading-relaxed">{graphic.alt}</p>
          </details>
        </div>
      )}
    </details>
  );
}

export function Dashboard({
  data,
  en,
  onScope,
}: {
  data: Insights;
  en: boolean;
  onScope: (day: string) => void;
}) {
  const say = (zh: string, english: string) => (en ? english : zh);
  const [onlyValid, setOnlyValid] = useState(false);
  const { submitted, valid, pending, excluded, duration, timeline, measures } = data;
  const durationRange = valid >= minimum && data.durationBand?.map(seconds =>
    [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, "0")).join(":"),
  ).join("–");
  const quality = [
    [say("有效答卷", "Valid"), valid, "#863b52"],
    [say("待复核", "Pending review"), pending, "#c7845f"],
    [say("已排除", "Excluded"), excluded, "#538780"],
  ] as const;
  const stats = [
    [say("提交总数", "Submissions"), f(submitted), quality[1][0] + " " + f(pending)],
    [quality[0][0], f(valid), quality[2][0] + " " + f(excluded)],
    [say("答卷有效率", "Valid rate"), pc(valid, submitted), say("有效答卷 / 提交总数", "Valid / submitted")],
    [say("作答用时中位数", "Median duration"), duration,
      say("仅统计有效答卷", "Valid responses · mm:ss") + (durationRange ? ` · P25–P75 ${durationRange}` : "")],
  ];
  const end = submitted ? (100 * valid) / submitted : 0;
  const end2 = submitted ? (100 * (valid + pending)) / submitted : 0;
  const [limit, setLimit] = useState(6);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [sort, setSort] = useState("");
  const available = measures.filter((m) => m.base >= minimum && (m.options.length || m.score));
  const term = query.trim().normalize("NFKC").toLowerCase();
  const questions = available.filter(
    (m) =>
      (!kind || (kind === "choices" ? m.options.length : m.score)) &&
      (!term ||
        [m.name, ...m.options.map((o) => o.label)].some((s) =>
          s.normalize("NFKC").toLowerCase().includes(term),
        )),
  );
  if (sort === "base") questions.sort((a, b) => b.base - a.base);
  if (sort === "coverage") questions.sort((a, b) => a.base / a.visible - b.base / b.visible);
  const selectClass = "h-9 rounded-control border border-input bg-card px-2 text-13";
  const reset = () => {
    setQuery("");
    setSort("");
    setKind("");
    setLimit(6);
  };
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-y-5 rounded-xl border border-border bg-card py-5 md:grid-cols-4">
        {stats.map(([label, value, hint]) => (
          <div
            key={label}
            className="min-w-0 border-border px-4 even:border-l sm:px-6 md:border-l md:first:border-0"
          >
            <dt className="text-12 font-medium text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-24 font-semibold tracking-tight tabular-nums sm:text-30">{value}</dd>
            <dd className="mt-1 text-12 text-muted-foreground">{hint}</dd>
          </div>
        ))}
      </dl>
      {submitted ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <section className={panel}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-1">
              <h2 className="text-16 font-semibold">{say("回收趋势", "Response trend")}</h2>
              <div className="flex rounded-lg bg-muted p-1 text-12">
                {[false, true].map((value, i) => (
                  <button
                    type="button"
                    aria-pressed={onlyValid === value}
                    onClick={() => setOnlyValid(value)}
                    className={
                      onlyValid === value
                        ? "rounded-md bg-card px-2 py-1 font-medium shadow-sm"
                        : "px-2 py-1 text-muted-foreground"
                    }
                    key={i}
                  >
                    {value ? quality[0][0] : say("全部提交", "All responses")}
                  </button>
                ))}
              </div>
            </div>
            <GraphicView graphic={trend(timeline, onlyValid, en, data.from, data.until)} en={en} hideTitle />
            <p aria-live="polite" className="mt-2 text-12 tabular-nums text-muted-foreground">
              {peakSummary(timeline, onlyValid, en)}
            </p>
            <details className="mt-3 text-13">
              <summary className="cursor-pointer text-accent-foreground">
                {say("按日核对明细", "Daily breakdown")}
              </summary>
              <div className="max-h-64 overflow-auto">
                <table className="w-full text-right text-12 tabular-nums">
                  <caption className="py-2 text-left text-muted-foreground">
                    {say(
                      "仅列有提交的日期。点击日期查看当日结果。",
                      "Days with submissions only. Select a date to filter.",
                    )}
                  </caption>
                  <thead className="sticky top-0 bg-card">
                    <tr>
                      <th className="text-left">{say("日期", "Date")}</th>
                      <th>{say("提交", "All")}</th>
                      <th>{say("有效", "Valid")}</th>
                      <th>{say("有效率", "Rate")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timeline.map((d) => (
                      <tr key={d.date} className="border-b border-border">
                        <th className="text-left">
                          <button
                            type="button"
                            className="min-h-9 font-medium text-accent-foreground underline"
                            onClick={() => onScope(d.date)}
                          >
                            {d.date}
                          </button>
                        </th>
                        <td>{d.total}</td>
                        <td>{d.valid}</td>
                        <td>{pc(d.valid, d.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
          <section className={panel}>
            <h2 className="text-16 font-semibold">{say("答卷质量构成", "Response quality")}</h2>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-5 sm:mt-8">
              <div
                className="grid aspect-square w-36 shrink-0 place-items-center rounded-full xl:w-44"
                style={{
                  background:
                    "conic-gradient(" +
                    quality[0][2] +
                    " " +
                    end +
                    "%, " +
                    quality[1][2] +
                    " " +
                    end +
                    "% " +
                    end2 +
                    "%, " +
                    quality[2][2] +
                    " " +
                    end2 +
                    "%)",
                }}
              >
                <div className="flex aspect-square w-3/4 flex-col items-center justify-center rounded-full bg-card">
                  <strong className="text-24 tabular-nums">{f(submitted)}</strong>
                  <span className="text-12 text-muted-foreground">{stats[0]![0]}</span>
                </div>
              </div>
              <dl className="min-w-40 flex-1 divide-y divide-border text-13">
                {quality.map(([name, count, color]) => (
                  <div key={name} className="flex items-center gap-2 py-3">
                    <dt className="flex-1">
                      <span className="mr-2 inline-block size-2 rounded-sm" style={{ background: color }} />
                      {name}
                    </dt>
                    <dd className="font-semibold tabular-nums">{f(count)}</dd>
                    <dd className="w-14 text-right tabular-nums text-muted-foreground">
                      {pc(count, submitted)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>
          {available.length > 0 && (
            <section className="flex flex-wrap items-center gap-2 pt-2 lg:col-span-2">
              <h2 className="mr-auto text-16 font-semibold">
                {say("逐题统计", "Questions")}{" "}
                <span aria-live="polite" className="text-13 text-muted-foreground">
                  {questions.length} / {available.length}
                </span>
              </h2>
              <Input
                type="search"
                className="w-full sm:w-64"
                value={query}
                aria-label={say("搜索统计题目", "Search results")}
                placeholder={say("题号、题干或选项", "Number, question or option")}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(6);
                }}
              />
              <select
                aria-label={say("统计类型", "Measure type")}
                className={selectClass}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setLimit(6);
                }}
              >
                <option value="">{say("全部类型", "All types")}</option>
                <option value="choices">{say("选择题", "Choices")}</option>
                <option value="score">{say("量化题", "Scores")}</option>
              </select>
              <select
                aria-label={say("题目排序", "Question order")}
                className={selectClass}
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setLimit(6);
                }}
              >
                <option value="">{say("题号顺序", "Question number")}</option>
                <option value="base">{say("作答人数从多到少", "Most answers")}</option>
                <option value="coverage">{say("作答率从低到高", "Lowest coverage")}</option>
              </select>
              {(query || kind || sort) && (
                <Button size="sm" variant="ghost" onClick={reset}>
                  {say("重置题目筛选", "Reset questions")}
                </Button>
              )}
              {!questions.length && (
                <p className="w-full py-4 text-center text-13 text-muted-foreground">
                  {say("没有匹配的统计题目。", "No matching questions.")}
                </p>
              )}
            </section>
          )}
          {questions.slice(0, limit).map((m) => (
            <section className={panel} key={m.id}>
              <h2 className="break-words text-16 font-semibold">{m.name}</h2>
              <p className="mb-4 mt-1 text-12 text-muted-foreground">
                {say("有效作答", "Base")} {f(m.base)} {" · "}
                {say("展示", "Shown")} {f(m.visible)} · {say("作答率", "Coverage")} {pc(m.base, m.visible)}
                {" · "}
                {say("展示但无有效作答", "Shown without a valid answer")} {f(m.visible - m.base)}
                {" · "}
                {say("逻辑跳过", "Skipped")} {f(valid - m.visible)}
                {m.multiple && (
                  <span className="mt-1 block">
                    {say("人均选择 ", "Selections per respondent ")}
                    {(m.options.reduce((n, o) => n + o.num, 0) / m.base).toFixed(2)}
                    {say(" 项，可多选，合计可能超过 100%。", " · Shares can exceed 100%.")}
                  </span>
                )}
              </p>
              {m.score && <p className="text-24 font-semibold">{m.score}</p>}
              <ul className="max-h-72 space-y-3 overflow-auto">
                {m.options.map(({ label, num }, index) => (
                  <li
                    key={index}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_3.5rem_2.5rem] items-center gap-2 text-13 tabular-nums"
                  >
                    <span className="break-words">{label}</span>
                    <div className="h-2 rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-accent-foreground"
                        style={{ width: pc(num, m.base) }}
                      />
                    </div>
                    <strong className="text-right">{pc(num, m.base)}</strong>
                    <span className="text-right text-muted-foreground">{f(num)}</span>
                  </li>
                ))}
              </ul>
              {m.options.length >= 2 && (
                <p className="mt-3 text-12 font-medium tabular-nums">{choiceGap(m, en)}</p>
              )}
              {m.multiple && m.matrix && m.matrix.length > 1 && <CoSelection item={m} en={en} />}
            </section>
          ))}
        </div>
      ) : (
        <div className={panel}>
          {data.from || data.until ? (
            <>
              {say("所选日期没有提交。", "No submissions for these dates.")}
              <Button variant="ghost" onClick={() => onScope("")}>
                {say("查看全部日期", "Show all dates")}
              </Button>
            </>
          ) : (
            say("尚未收到答卷。回收后可查看趋势和逐题统计。", "No submissions yet.")
          )}
        </div>
      )}
      {questions.length > limit && (
        <button
          className="text-13 font-medium text-accent-foreground"
          type="button"
          onClick={() => setLimit(limit + 6)}
        >
          {say("查看更多题目", "More questions")}
        </button>
      )}
      <p className="text-12 text-muted-foreground">
        {say(
          "仅展示至少 " + minimum + " 份有效作答的选择题和量化题。开放文本和个人联系信息不会进入图文报告。",
          "Choice and quantitative results need " +
            minimum +
            " valid answers. Free text and contact fields are omitted.",
        )}
      </p>
    </div>
  );
}
