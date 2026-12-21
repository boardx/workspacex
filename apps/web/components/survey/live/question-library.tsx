"use client";

import * as React from "react";
import {
  AlignLeft, AlignJustify, ArrowDownToLine, Banknote, CalendarClock, CalendarDays,
  ChartPie, ChevronDown, CircleDot, Clock, Columns2, CreditCard, FileText, Gauge,
  GitBranch, Grid2X2, Hash, ImageIcon, Images, Link2, ListOrdered, ListPlus, Mail,
  MapPin, PanelTop, PenLine, Percent, Phone, Plus, Rows2, Ruler, Search, SearchX,
  SlidersHorizontal, SquareCheck, Star, Table, Table2, Upload, X,
} from "lucide-react";
import { canonical, terms } from "./question-search";
import { SURVEY_QUESTION_TYPES } from "@repo/contracts/survey-question-types";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { translate } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { surveyQuestionTypeLabel, surveyQuestionTypeDescription, type DisplayType } from "@/lib/survey/question-display";

export const questionTypeIcons = {
  single: CircleDot, multi: SquareCheck, short: AlignLeft, open: AlignJustify,
  dropdown: ChevronDown, image_single: ImageIcon, image_multi: Images, ranking: ListOrdered,
  rating: Star, scale: Ruler, nps: Gauge, slider: SlidersHorizontal,
  matrix_single: Rows2, matrix_multi: Columns2, matrix_scale: Grid2X2, multiple_text: ListPlus,
  number: Hash, percentage: Percent, amount: Banknote, payment: CreditCard,
  date: CalendarDays, time: Clock, datetime: CalendarClock,
  phone: Phone, email: Mail, url: Link2, address: MapPin, cascade: GitBranch,
  matrix_input: Table, matrix_dropdown: Table2, allocation: ChartPie, file: Upload,
  signature: PenLine, description: FileText, page_break: PanelTop,
} satisfies Record<DisplayType, typeof CircleDot>;

type Category = { zh: string; en: string; types: DisplayType[]; tint: string };
const groups: Category[] = [
  { zh: "常用题型", en: "Basics", types: ["single", "multi", "short", "open"], tint: "bg-accent text-accent-foreground" },
  { zh: "选择排序", en: "Choices", types: ["dropdown", "image_single", "image_multi", "ranking"], tint: "bg-warning-tint text-warning-tint-foreground" },
  { zh: "评分量表", en: "Scales", types: ["rating", "scale", "nps", "slider"], tint: "bg-ai-tint text-ai-tint-foreground" },
  { zh: "矩阵填空", en: "Matrices", types: ["matrix_single", "matrix_multi", "matrix_scale", "multiple_text"], tint: "bg-ai-tint text-ai-tint-foreground" },
  { zh: "数字金额", en: "Numbers", types: ["number", "percentage", "amount", "payment"], tint: "bg-success/10 text-success" },
  { zh: "日期时间", en: "Date & time", types: ["date", "time", "datetime"], tint: "bg-success/10 text-success" },
  { zh: "联系信息", en: "Contact", types: ["phone", "email", "url"], tint: "bg-muted text-muted-foreground" },
];
const primaryTypes = new Set(groups.flatMap(g => g.types));
const categories = [...groups, {
  zh: "更多题型", en: "More", tint: "bg-muted text-muted-foreground",
  types: SURVEY_QUESTION_TYPES.map(item => item.type).filter(type => !primaryTypes.has(type)),
}];
export const libraryTypes = categories.flatMap(group => group.types);

const keywords: Partial<Record<DisplayType, string>> = {
  file: "附件 上传 简历 证明 upload cv", signature: "手写 签字 签名 签收 同意书 sign consent",
  page_break: "分节 换页 分页 分屏", description: "段落 说明 引导语 图片介绍",
  percentage: "比例 百分数 占比 % percent", allocation: "预算分配 比重 定额分配 分摊 budget split",
  cascade: "多级联动 省市区 行政区划 地区", address: "详细地址 收件人 快递 邮寄",
  datetime: "预约 报名", multiple_text: "多个空 多项填空",
  single: "单选题", multi: "多选题", short: "填空 简答", open: "问答 留言 反馈",
  scale: "态度 同意度 李克特 likert", nps: "净推荐值 净推荐分 推荐度 net promoter score",
  image_single: "图文 方案", image_multi: "图文 方案", matrix_scale: "矩阵评分",
  amount: "货币 支付 价格 交易 花费 人民币 元 消费 预算 currency price budget cost spend fee",
  payment: "交易 微信 支付宝 现金 银行卡 wechat alipay cash card payment method checkout",
  url: "网站 网址 url link", ranking: "排名 先后 次序", phone: "联系方式 电话 手机号",
  email: "电子信箱", number: "订单 数量", slider: "滑杆 评分 滑条", rating: "打分 满意度 星级 csat satisfaction",
};
const searchIndex = new Map(libraryTypes.map(type => [type, canonical([
  type, keywords[type], ...categories.filter(group => group.types.includes(type)).flatMap(group => [group.zh, group.en]), ...(["zh-CN", "en"] as const).flatMap(locale => [
    translate(locale, `survey.design.type.${type}.label`),
    translate(locale, `survey.design.type.${type}.description`),
  ]),
].join(" ")).replace(/\s+/g, "")]));
export function matchesQuestionType(type: DisplayType, query: string) {
  const index = searchIndex.get(type);
  return index !== undefined && terms(query).every(token => index.includes(token));
}

// The palette and sidebar have different column counts. Filtered groups can also
// end in a partial row, so follow the rendered row rather than a fixed stride.
function adjacentRow(buttons: HTMLButtonElement[], current: number, step: 1 | -1) {
  const origin = buttons[current]!.getBoundingClientRect();
  if (!origin.width) return buttons[current + step] ? current + step : current;
  let row: number | undefined;
  let nearest = current;
  let distance = Infinity;
  for (let i = current + step; buttons[i]; i += step) {
    const { top, left } = buttons[i]!.getBoundingClientRect();
    if (top === origin.top) continue;
    row ??= top;
    if (top !== row) break;
    const gap = Math.abs(left - origin.left);
    if (gap < distance) {
      nearest = i;
      distance = gap;
    }
  }
  return nearest;
}

export function navigateTypes(event: React.KeyboardEvent, container: HTMLElement | null) {
  if (!container || !/^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(event.key) ||
    event.nativeEvent.isComposing || event.keyCode === 229 ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button[data-survey-kind]:enabled"));
  const current = buttons.findIndex(button => button === event.target);
  const last = buttons.length - 1;
  if (last < 0) return;
  let index: number;
  if (event.key === "ArrowDown") index = current < 0 ? 0 : adjacentRow(buttons, current, 1);
  else if (event.key === "ArrowUp") index = current < 0 ? last : adjacentRow(buttons, current, -1);
  else if (current >= 0 && event.key === "ArrowRight") index = Math.min(last, current + 1);
  else if (current >= 0 && event.key === "ArrowLeft") index = Math.max(0, current - 1);
  else if (current >= 0 && event.key === "Home") index = 0;
  else if (current >= 0 && event.key === "End") index = last;
  else return;
  event.preventDefault();
  buttons[index]?.focus();
}

export function QuestionLibrary({ open, onOpenChange, after, disabled, onInsert, onCloseFocus, used }: {
  used?: ReadonlySet<DisplayType>;
  open: boolean;
  onOpenChange: (value: boolean) => void;
  after?: { order: number; chapterId: string };
  disabled: boolean;
  onInsert: (type: DisplayType) => void;
  onCloseFocus: () => void;
}) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);
  const grid = React.useRef<HTMLDivElement>(null);
  const helpId = React.useId();
  React.useEffect(() => {
    if (!open) { setCategory(""); setQuery(""); }
  }, [open]);
  React.useEffect(() => { if (grid.current) grid.current.scrollTop = 0; }, [category, query]);
  const results = categories.filter(group => !category || group.en === category || category === "used").map(group => ({
    ...group, types: group.types.filter(type =>
      (category !== "used" || used?.has(type)) && matchesQuestionType(type, query)),
  })).filter(group => group.types.length);
  const visible = results.flatMap(group => group.types);
  const otherMatches = category && !visible.length && query.trim()
    ? libraryTypes.filter(type => matchesQuestionType(type, query)).length : 0;
  const showHelp = !disabled && visible.length > 0;
  function clearCategory() {
    setCategory("");
    input.current?.focus();
  }
  const ordinal = after ? `Q${String(after.order).padStart(2, "0")}` : "";
  const chapter = !after?.chapterId || after.chapterId === "general" ? t("survey.design.ungrouped") : after.chapterId;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="kind-library" closeTestId="close-palette"
        className="max-h-[90dvh] max-w-5xl gap-0 overflow-hidden rounded-xl p-0"
        onEscapeKeyDown={event => {
          if (event.isComposing || event.keyCode === 229 || event.repeat) {
            event.preventDefault();
            return;
          }
          if (!query && !category) return;
          event.preventDefault();
          if (query) {
            setQuery("");
            input.current?.focus();
          } else clearCategory();
        }}
        onOpenAutoFocus={event => {
          if (window.matchMedia?.("(pointer: coarse)").matches) {
            event.preventDefault();
            grid.current?.focus();
          }
        }}
        onCloseAutoFocus={event => { event.preventDefault(); onCloseFocus(); }}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6 sm:py-5 sm:pr-14">
          <div className="min-w-0 flex-1 basis-56">
            <div className="flex flex-wrap items-center gap-2 pr-6">
              <DialogTitle className="text-18">{en ? "Add question" : "添加题目"}</DialogTitle>
              <span aria-live="polite" className="rounded-control bg-muted px-2 py-1 text-11 text-muted-foreground">
                {visible.length === libraryTypes.length ? visible.length : `${visible.length} / ${libraryTypes.length}`}{en ? " types" : " 种题型"}
              </span>
              {showHelp && <span id={helpId} className="text-12 text-muted-foreground">
                {t(visible.length === 1 ? "survey.design.typeInsertHint" : "survey.design.typeNavigateHint")}
              </span>}
              {showHelp && visible.length > 1 && <span className="hidden text-12 text-muted-foreground lg:inline">{en ? "/ Search" : "/ 搜索"}</span>}
            </div>
            <DialogDescription className="mt-1 flex items-center gap-1 text-12">
              <ArrowDownToLine aria-hidden className="size-3.5 shrink-0" />
              <span title={after ? chapter : undefined} className="truncate">{after
                ? (en ? `Insert after ${ordinal} in “${chapter}”` : `插入到 ${ordinal} 之后，沿用「${chapter}」章节`)
                : (en ? "Add the first question" : "添加第一道题目")}</span>
            </DialogDescription>
          </div>
          <div className="flex min-w-0 basis-full items-center gap-2 sm:basis-auto">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input ref={input} className="pl-9 pr-9 text-13 sm:w-60" data-testid="kind-search"
                aria-label={t("survey.design.searchTypesHint")} placeholder={t("survey.design.searchTypesHint")}
                aria-describedby={showHelp ? helpId : undefined}
                value={query} onChange={event => setQuery(event.target.value)}
                onKeyDown={event => {
                  navigateTypes(event, grid.current);
                  if (event.key === "Enter" && !event.repeat && !event.nativeEvent.isComposing && event.keyCode !== 229 && !disabled && visible.length === 1) {
                    event.preventDefault();
                    onInsert(visible[0]!);
                  }
                }} />
              {query && <Button type="button" data-testid="clear-kind" aria-label={en ? "Clear search" : "清空搜索"}
                size="icon" variant="ghost" className="absolute right-1 top-1/2 -translate-y-1/2"
                onClick={() => { setQuery(""); input.current?.focus(); }}><X className="size-4" /></Button>}
            </div>
            <select value={category} onChange={event => setCategory(event.target.value)}
              aria-label={en ? "Question category" : "题型分类"} data-testid="kind-filter"
              className={`h-9 max-w-[42%] rounded-control border px-2 text-13 focus-visible:ring-2 focus-visible:ring-ring ${category ? "border-accent-foreground bg-accent text-accent-foreground" : "border-border bg-card"}`}>
              <option value="">{en ? "All types" : "全部分类"}</option>
              {!!used?.size && <option value="used">{en ? "Used here" : "本卷已用"}</option>}
              {categories.map(group => <option key={group.en} value={group.en}>{en ? group.en : group.zh}</option>)}
            </select>
          </div>
        </div>
        <div ref={grid} aria-keyshortcuts="/" tabIndex={-1} onKeyDown={event => {
          if (event.key === "/" && !event.altKey && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            input.current?.focus();
            input.current?.select();
          } else navigateTypes(event, grid.current);
        }} className="survey-scrollbar min-h-0 divide-y divide-border overflow-y-auto overscroll-contain px-3 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5">
          {results.map(group => (
            <section key={group.en} aria-label={en ? group.en : group.zh}
              className="grid min-w-0 items-center gap-1 py-2 lg:grid-cols-[5rem_minmax(0,1fr)]">
              <div className="flex items-center gap-1.5 px-2 py-1 lg:flex-wrap">
                <h3 className="text-13 font-semibold">{en ? group.en : group.zh}</h3>
                <span className="rounded-control bg-muted px-1.5 text-11 tabular-nums text-muted-foreground">{group.types.length}</span>
              </div>
              <div className={`grid min-w-0 gap-1 ${visible.length > 1 ? "sm:grid-cols-2 lg:grid-cols-4" : "rounded-control bg-accent"}`}>
                {group.types.map(type => {
                  const Icon = questionTypeIcons[type];
                  return (
                    <button key={type} data-survey-kind type="button" disabled={disabled} data-testid={`add-kind-${type}`}
                      onClick={() => onInsert(type)}
                      className="group flex min-h-14 min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-disabled-foreground lg:min-h-16">
                      <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${group.tint}`}><Icon aria-hidden className="size-5" strokeWidth={1.75} /></span>
                      <span className="min-w-0 flex-1 break-words">
                        <span className="block text-13 font-semibold">{surveyQuestionTypeLabel(type, t)}
                          {category !== "used" && used?.has(type) && (
                            <span className="ml-1.5 whitespace-nowrap rounded-control bg-accent px-1.5 py-0.5 text-11 font-medium text-accent-foreground">{t("survey.design.typeUsed")}</span>
                          )}
                        </span>
                        <span className="mt-1 block text-12 leading-snug text-muted-foreground">{surveyQuestionTypeDescription(type, t)}</span>
                      </span>
                      <Plus aria-hidden className="size-3.5 shrink-0 text-muted-foreground transition-colors [@media(hover:hover)]:invisible group-hover:visible group-hover:text-accent-foreground group-focus-visible:visible group-focus-visible:text-accent-foreground" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          {!visible.length && <div className="flex flex-col items-center gap-4 px-4 py-12 text-center text-muted-foreground">
            <SearchX aria-hidden className="size-7" />
            <p role="status" className="text-14">{t("survey.design.noMatchingTypes")}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {otherMatches > 0 && <Button type="button" variant="outline" onClick={clearCategory}>
                {t("survey.design.typeExpandScope", { count: otherMatches })}
              </Button>}
              <Button type="button" variant={otherMatches ? "ghost" : "outline"} onClick={() => {
                setQuery(""); clearCategory();
              }}>{en ? "View all types" : "查看全部题型"}</Button>
            </div>
          </div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
