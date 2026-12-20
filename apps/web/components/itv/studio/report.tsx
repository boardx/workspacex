import React, { useState, useRef, useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { InterviewWorkbenchHeader } from "@/components/itv/interview-workbench-header";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Download,
  FileText,
  Library,
  Mic,
  Printer,
  Quote,
  X,
} from "lucide-react";
import { groupReport, individual, type Clip, type Kind, type ReportData, type Section } from "./research";

const names = {
  single: "单场访谈报告",
  sim: "模拟专家报告",
  group: "综合访谈报告",
};
const nums = (i: number) => String(i).padStart(2, "0");
function Btn({
  id,
  children,
  act,
  c = "thin",
  off = false,
  label,
}: {
  id: string;
  children: ReactNode;
  act: () => void;
  c?: string;
  off?: boolean;
  label?: string;
}) {
  return (
    <Button
      type="button"
      data-testid={id}
      onClick={act}
      aria-label={label}
      title={label}
      disabled={off}
      variant="ghost"
      className={"btn " + c}
    >
      {children}
    </Button>
  );
}
const liveSteps: [string, string][] = [
  ["real-people", "受访者名单"],
  ["real-guide", "访谈问题"],
  ["real-run", "录音访谈"],
  ["real-review", "转录与校对"],
];
const steps: Record<Kind, [string, string][]> = {
  single: [...liveSteps, ["real-report", "生成报告"]],
  group: [...liveSteps, ["real-report", "综合访谈报告"]],
  sim: [
    ["sim-people", "选择数字专家"],
    ["sim-guide", "访谈问题"],
    ["sim-run", "模拟问答"],
    ["sim-report", "生成报告"],
  ],
};
function Workbench({
  view,
  kind,
  name,
  goStep,
  children,
  version = 1,
}: {
  view: string;
  kind: Kind;
  name: string;
  goStep: (step: string) => void;
  children: ReactNode;
  version?: number;
}) {
  const timeline = steps[kind].map(([id, label]) => ({
    id,
    label,
    detail: label,
  }));
  return (
    <div className="itv-doc" data-testid={"screen-" + view}>
      <InterviewWorkbenchHeader
        name={name}
        tags={[names[kind], kind === "sim" ? "模拟材料" : "已确认回答"]}
        steps={timeline}
        activeStep={view}
        completedSteps={timeline
          .slice(
            0,
            timeline.findIndex((t) => t.id === view),
          )
          .map((v) => v.id)}
        onStepChange={goStep}
        onReturnToList={() => goStep("history")}
        version={version}
        status={kind === "sim" ? "模拟访谈" : "已校对"}
        topic={null}
      />
      {children}
    </div>
  );
}
const who = (clip: Clip) =>
  clip.person.startsWith("S") && clip.expert !== undefined ? clip.actor.split(" · ")[0] : clip.person;
const scopeName = (clip: Clip) =>
  clip.scope === "common" ? "共有题" : clip.scope === "personal" ? "专属题" : "";
const questionNumber = (c: Clip) => (scopeName(c) ? scopeName(c) + " · " : "") + "Q" + nums(c.num);
const stamp = (clip: Clip) => who(clip) + " · " + questionNumber(clip) + (clip.time ? " · " + clip.time : "");
const respondent = (clip: Clip) => [clip.person, clip.actor].filter(Boolean).join(" · ");
const slot = (clip: Clip) => "Q" + nums(clip.num) + (clip.time ? " · " + clip.time : "");
function groupInfo(group: Clip[]) {
  const first = group[0]!;
  const sameText = group.every((c) => c.q === first.q);
  const count = new Set(group.map((c) => c.person)).size;
  const caption =
    (scopeName(first) || "单题记录") + (first.scope === "common" ? " · " + count + " 位作答" : "");
  const title = sameText ? first.q : "同一问题的不同问法";
  return { first, sameText, caption, title };
}
function exportText(data: ReportData, meta: string, clips: Clip[], kind: Kind) {
  const ref = (refs?: string[]) =>
    refs?.map((v) => "[" + (clips.findIndex((c) => c.key === v) + 1) + "]").join("") || "";
  const safe = (s: string) => s.replaceAll("|", "\\|").replaceAll("\n", " ");
  const text = ["# " + data.title, meta, data.lead];
  data.sections.forEach((s) => {
    text.push("## " + s.title, ...(s.lines || []));
    if (s.refs?.length) text.push("出处 " + ref(s.refs));
    if (s.rows && s.head) {
      const cited = s.rows.some((r) => r.refs?.length);
      const headings = cited ? [...s.head, "出处"] : s.head;
      text.push(
        [
          "| " + headings.join(" | ") + " |",
          "| " + headings.map(() => "---").join(" | ") + " |",
          ...s.rows.map(
            (r) => "| " + r.cells.map(safe).join(" | ") + (cited ? " | " + ref(r.refs) : "") + " |",
          ),
        ].join("\n"),
      );
    }
    if (s.quote) text.push("> " + clips.find((c) => c.key === s.quote)?.txt + " " + ref([s.quote]));
    for (const group of s.groups ?? []) {
      const { caption, title, sameText } = groupInfo(group);
      text.push("### " + caption + "　" + title);
      for (const c of group) {
        text.push(
          "#### " + (kind === "group" ? respondent(c) : c.actor) + " · " + slot(c) + " " + ref([c.key]),
        );
        if (!sameText) text.push(c.q);
        text.push("> " + c.txt.replaceAll("\n", "\n> "));
        if (c.follow) text.push("追问　" + (c.probe || "") + "\n\n> " + c.follow.replaceAll("\n", "\n> "));
        if (kind === "group" && c.note?.trim()) text.push("研究员笔记　" + c.note.replaceAll("\n", " "));
      }
    }
    if (s.closing) text.push(s.closing);
  });
  if (kind === "sim")
    text.push(
      "## 模拟回答索引",
      clips
        .map((c, i) => "- [" + (i + 1) + "] " + c.actor + " · " + questionNumber(c) + "　" + c.q)
        .join("\n"),
    );
  else if (kind === "group")
    text.push(
      "## 原话来源",
      clips.map((c, i) => "- [" + (i + 1) + "] " + stamp(c) + " · " + c.actor + "　" + c.q).join("\n"),
    );
  else
    text.push(
      "## 原话来源",
      ...clips.map(
        (c, i) =>
          "### [" +
          (i + 1) +
          "] " +
          stamp(c) +
          "　" +
          c.actor +
          "\n\n" +
          c.q +
          "\n\n> " +
          c.txt +
          (c.follow ? "\n\n追问　" + c.probe + "\n\n> " + c.follow : ""),
      ),
    );
  return text.join("\n\n");
}
function QuestionGroup({
  group,
  clips,
  open,
  human = false,
}: {
  group: Clip[];
  clips: Clip[];
  open: (keys: string[], context: string) => void;
  human?: boolean;
}) {
  const { first, sameText, caption, title } = groupInfo(group);
  return (
    <div className="rp-group" data-scope={first.scope} data-testid={"rp-group-" + first.key}>
      <div className="rp-group-head">
        <div className="between">
          <span>{caption}</span>
          <Btn
            id={"rp-check-" + first.key}
            c="rp-link"
            act={() =>
              open(
                group.map((c) => c.key),
                title,
              )
            }
          >
            <Quote />
            核对回答
          </Btn>
        </div>
        <h3>{title}</h3>
      </div>
      {group.map((c) => (
        <div className="rp-answer-line" key={c.key}>
          <div className="rp-by">
            <strong>{human ? respondent(c) : c.actor}</strong>
            <small>
              {slot(c)}　[{clips.findIndex((v) => v.key === c.key) + 1}]
            </small>
          </div>
          <div>
            {!sameText && <p className="rp-q">{c.q}</p>}
            <p>{c.txt}</p>
            {c.follow && (
              <div className="rp-probe">
                <p className="rp-q">追问　{c.probe}</p>
                <p>{c.follow}</p>
              </div>
            )}
            {human && c.note?.trim() && (
              <p className="rp-note">
                <strong>研究员笔记</strong>
                {c.note}
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
function Table({
  s,
  open,
  index,
  clips,
}: {
  s: Section;
  open: (keys: string[], context: string) => void;
  index?: number;
  clips?: Clip[];
}) {
  return (
    <div className="rp-table">
      <table>
        <thead>
          <tr>
            {s.head?.map((h) => (
              <th key={h}>{h}</th>
            ))}
            {s.rows?.some((r) => r.refs?.length) && <th>出处</th>}
          </tr>
        </thead>
        <tbody>
          {s.rows?.map((r, i) => (
            <tr key={i}>
              {r.cells.map((v, j) => (
                <td key={j} data-title={s.head?.[j]}>
                  {v
                    .split("\n")
                    .map((t, k) =>
                      k === 0 ? <React.Fragment key={k}>{t}</React.Fragment> : <small key={k}>{t}</small>,
                    )}
                </td>
              ))}
              {r.refs?.length ? (
                <td data-title="出处">
                  <Btn
                    id={"cite-" + (index === undefined ? "" : "group-" + index + "-") + r.refs[0] + "-" + i}
                    c="rp-link"
                    act={() => open(r.refs!, r.cells[0]?.split("\n")[0] ?? s.title)}
                  >
                    <Quote />
                    {r.refs.length} 条
                  </Btn>
                  <span className="rp-printonly">
                    {clips
                      ? r.refs.map((key) => "[" + (clips.findIndex((c) => c.key === key) + 1) + "]").join(" ")
                      : r.refs.join("、")}
                  </span>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function highlightQuote(value: string, words: string[]) {
  const nodes: ReactNode[] = [];
  const lower = value.toLowerCase();
  let start = 0;
  for (const word of words) {
    const index = lower.indexOf(word);
    if (index >= 0 && index >= start) {
      nodes.push(
        value.slice(start, index),
        <mark key={index}>{value.slice(index, index + word.length)}</mark>,
      );
      start = index + word.length;
    }
  }
  return [...nodes, value.slice(start)];
}
function Evidence({
  clips,
  context,
  close,
  sim,
  reviewed,
  mark,
  original,
}: {
  clips: Clip[];
  context: string;
  close: () => void;
  sim: boolean;
  reviewed: string[];
  mark: (k: string) => void;
  original?: (c: Clip) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      el.close();
      document.body.style.overflow = old;
    };
  }, []);
  const [keyword, query] = useState(""),
    [person, who] = useState(""),
    [only, limit] = useState(false);
  const [scope, setScope] = useState("");
  const [notice, notify] = useState("");
  const cursor = useRef("");
  const words = keyword.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const options = Array.from(new Set(clips.map((c) => c.person)));
  const reset = () => {
    query("");
    who("");
    limit(false);
    setScope("");
  };
  const copyQuote = async (v: Clip) => {
    try {
      await navigator.clipboard.writeText(
        [
          sim ? "模拟回答 · " + stamp(v) : stamp(v),
          v.q,
          "“" + v.txt + "”",
          v.follow ? "追问　" + v.probe + "\n“" + v.follow + "”" : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
      notify("已复制 " + stamp(v));
    } catch {
      notify("复制失败，请选中引文手动复制。");
    }
  };
  const results = clips.filter(
    (c) =>
      (!person || c.person === person) &&
      (!only || !reviewed.includes(c.key)) &&
      (!scope || scope === c.scope) &&
      words.every((word) =>
        [c.person, c.actor, questionNumber(c), c.q, c.txt, c.note, c.follow, c.probe, c.time]
          .join(" ")
          .normalize("NFKC")
          .toLowerCase()
          .includes(word),
      ),
  );
  const count = clips.filter((v) => reviewed.includes(v.key)).length;
  const jumpOpen = () => {
    const start = results.findIndex((v) => v.key === cursor.current);
    for (let offset = 1; offset <= results.length; offset++) {
      const index = (start + offset) % results.length;
      if (reviewed.includes(results[index]!.key)) continue;
      modal.current?.querySelectorAll<HTMLElement>(".rp-item")[index]?.focus();
      break;
    }
  };
  return (
    <dialog
      ref={modal}
      onCancel={close}
      aria-labelledby="ev-title"
      className="rp-drawer"
      data-testid="drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="rp-side">
        <div className="rp-cap">
          <div className="between">
            <h2 id="ev-title">{sim ? "核对模拟回答" : "核对原话"}</h2>
            <Btn id="close-drawer" c="icon" label="关闭" act={close}>
              <X />
            </Btn>
          </div>
          <div className="rp-sub">
            {context}　·　{clips.length} 条{sim ? "模拟回答" : "已确认回答"}
          </div>
        </div>
        {clips.length > 1 && (
          <div className="ev-filter row wrap">
            <input
              type="search"
              data-testid="ev-search"
              aria-label="检索原话或问题"
              value={keyword}
              placeholder="搜索题目、原话或笔记"
              onChange={(e) => query(e.target.value)}
            />
            {options.length > 1 && (
              <select
                className="v8select"
                data-testid="ev-person"
                aria-label="筛选来源"
                value={person}
                onChange={(e) => who(e.target.value)}
              >
                <option value="">全部来源</option>
                {options.map((v) => (
                  <option key={v} value={v}>
                    {v} · {clips.filter((c) => c.person === v).length} 条
                  </option>
                ))}
              </select>
            )}
            {clips.some((c) => c.scope) && (
              <select
                className="v8select"
                value={scope}
                aria-label="问题范围"
                onChange={(e) => setScope(e.target.value)}
              >
                <option value="">全部问题</option>
                <option value="common">共有题</option>
                <option value="personal">专属题</option>
              </select>
            )}
            <label>
              <input
                type="checkbox"
                data-testid="only-open"
                checked={only}
                onChange={(e) => limit(e.target.checked)}
              />
              仅未核对
            </label>
            <small role="status">{results.length} 条</small>
            {results.length > 0 && (keyword || only || scope || person) && (
              <Btn id="clear-filters" c="text" act={reset}>
                清除条件
              </Btn>
            )}
          </div>
        )}
        <div className="rp-scroll">
          {!results.length && (
            <div className="info">
              没有符合条件的材料。
              <Btn id="ev-reset" c="text" act={reset}>
                清除条件
              </Btn>
            </div>
          )}
          {results.map((v) => {
            const done = reviewed.includes(v.key);
            return (
              <div
                className="rp-item"
                key={v.key}
                tabIndex={-1}
                onFocus={() => {
                  cursor.current = v.key;
                }}
              >
                <div className="between">
                  <strong>{sim ? v.actor : v.person + "　" + v.actor}</strong>
                  <small>
                    {questionNumber(v)}
                    {v.time ? "　" + v.time : ""}
                  </small>
                </div>
                <p className="rp-q">{v.q}</p>
                <blockquote>{highlightQuote(v.txt, words)}</blockquote>
                {v.follow && (
                  <>
                    <p className="rp-q">追问　{v.probe}</p>
                    <blockquote>{v.follow}</blockquote>
                  </>
                )}
                {v.note && <p className="rp-q">研究员笔记　{v.note}</p>}
                <div className="between wrap">
                  <Btn
                    id={"review-" + v.key}
                    c={"rp-check " + (done ? "rp-done" : "")}
                    act={() => mark(v.key)}
                  >
                    <span>{done && <Check />}</span>
                    {done ? "已核对" : "标为已核对"}
                  </Btn>
                  <Btn id={"quote-" + v.key} c="plain" act={() => void copyQuote(v)}>
                    <Copy />
                    复制引文
                  </Btn>
                  {original && (
                    <Btn
                      id={"origin-" + v.key}
                      c="plain"
                      act={() => {
                        close();
                        original(v);
                      }}
                    >
                      回看{sim ? "问答" : "转录"}
                      <ArrowUpRight />
                    </Btn>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="rp-foot between wrap">
          <progress className="answer-progress" aria-label="来源核对进度" max={clips.length} value={count} />
          {notice && (
            <small role="status" className="ev-notice">
              {notice}
            </small>
          )}
          <small>
            本组已核对 {count} / {clips.length} 条
          </small>
          {results.some((v) => !reviewed.includes(v.key)) && (
            <Btn id="next-unchecked" c="text" act={jumpOpen}>
              下一条未核对
            </Btn>
          )}
          <Btn id="close-proof" c="black" act={close}>
            返回正文
          </Btn>
        </div>
      </div>
    </dialog>
  );
}
type DocProps = {
  kind: Kind;
  clips: Clip[];
  name: string;
  brief: string;
  version: number;
  original?: (clip: Clip) => void;
  startReal?: () => void;
  view: string;
  goStep: (step: string) => void;
  copyPlan?: () => void;
  plannedPeople?: number;
  plannedAnswers?: number;
};
const appendixId = "rp-appendix";
export function DocumentView(props: DocProps) {
  const { kind, clips, name, brief, original, startReal, view, goStep } = props;
  const sim = kind === "sim",
    group = kind === "group";
  const [drawer, setDrawer] = useState<{
      clips: Clip[];
      context: string;
    } | null>(null),
    [reviewed, mark] = useState<string[]>([]);
  const [toc, showToc] = useState(false),
    [active, select] = useState(0),
    [menu, pop] = useState(""),
    [status, setStatus] = useState("");
  const data = group ? groupReport(props) : individual(kind, clips, brief);
  const nav = [...data.sections.map((s) => s.title), sim ? "模拟回答索引" : "原话来源"];
  const groupMeta =
    "真人访谈" +
    "　·　" +
    new Set(clips.map((c) => c.person)).size +
    " 位受访者　·　" +
    clips.length +
    " 条已确认回答";
  const meta =
    names[kind] +
    "　·　" +
    (group
      ? groupMeta
      : sim
        ? new Set(clips.map((c) => c.person)).size +
          " 位数字专家　·　" +
          clips.length +
          " 条模拟回答　·　无真人样本"
        : "已校对" +
          "　·　" +
          clips[0]?.person +
          " " +
          clips[0]?.actor +
          "　·　" +
          clips.length +
          " 条已确认回答") +
    "　·　v" +
    props.version +
    ".0";
  const get = (key: string) => clips.find((v) => v.key === key)!;
  const open = (keys: string[], context: string) => setDrawer({ clips: keys.map(get), context });
  const toggle = (k: string) => mark((cur) => (cur.includes(k) ? cur.filter((v) => v !== k) : [...cur, k]));
  const scroll = (i: number) => {
    showToc(false);
    select(i);
    requestAnimationFrame(() =>
      document
        .getElementById(i === nav.length - 1 ? appendixId : "rp-s" + i)
        ?.scrollIntoView({ block: "start" }),
    );
  };
  useEffect(() => {
    const close = (e: Event) => {
      if (!(e.target as HTMLElement)?.closest?.(".rp-pop")) pop("");
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") pop("");
    };
    const spy = () => {
      let index = 0;
      document.querySelectorAll(".rp-section").forEach((n, i) => {
        if (n.getBoundingClientRect().top <= 172) index = i;
      });
      select(index);
    };
    document.addEventListener("scroll", spy, true);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("scroll", spy, true);
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(""), 2600);
    return () => clearTimeout(t);
  }, [status]);
  React.useLayoutEffect(() => {
    if (!menu) return;
    const place = () => {
      const list = document.querySelector<HTMLElement>(".rp-options");
      if (!list) return;
      list.style.transform = "";
      const box = list.getBoundingClientRect();
      const shift =
        box.left < 10 ? 10 - box.left : box.right > innerWidth - 10 ? innerWidth - box.right - 10 : 0;
      list.style.transform = "translateX(" + shift + "px)";
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [menu]);
  const copy = async () => {
    pop("");
    try {
      await navigator.clipboard.writeText(exportText(data, meta, clips, kind));
      setStatus("已复制报告与来源");
    } catch {
      setStatus("浏览器未允许复制，请使用导出 Markdown");
    }
  };
  const download = () => {
    pop("");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([exportText(data, meta, clips, kind)], {
        type: "text/markdown;charset=utf-8",
      }),
    );
    a.download = name + " · " + names[kind] + ".md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const print = () => {
    pop("");
    setTimeout(() => window.print(), 50);
  };
  const menuBtn = (key: string, label: ReactNode, children: ReactNode) => (
    <div className="rp-pop">
      <Button
        data-testid={"toggle-" + key}
        variant="ghost"
        aria-expanded={menu === key}
        className={"btn " + (key === "file" ? "black" : "thin")}
        onClick={() => pop(menu === key ? "" : key)}
      >
        {label}
        <ChevronDown />
      </Button>
      {menu === key && <div className="rp-options">{children}</div>}
    </div>
  );
  const proof = (
    <Btn
      id="all-sources"
      c="thin"
      act={() =>
        open(
          clips.map((v) => v.key),
          sim ? "全部观点" : "全部来源",
        )
      }
    >
      <ClipboardCheck />
      {sim ? "核对回答" : "核对原话"}{" "}
      <span>
        {reviewed.length}/{clips.length}
      </span>
    </Btn>
  );
  const side = drawer && (
    <Evidence
      {...drawer}
      close={() => setDrawer(null)}
      sim={sim}
      reviewed={reviewed}
      mark={toggle}
      original={original}
    />
  );
  return (
    <Workbench {...{ view, kind, name, goStep }} version={props.version}>
      <div className="rp-frame" data-testid="generated">
        <div className="rp-tools">
          <h2>{group ? "综合访谈报告" : "研究报告"}</h2>
          <div>
            {props.copyPlan && (
              <Btn id="report-copy-guide" c="thin" act={props.copyPlan}>
                <Copy />
                复制提纲，新建访谈
              </Btn>
            )}
            {proof}
            {menuBtn(
              "file",
              <>
                <Download />
                导出报告
              </>,
              <>
                <Btn id="print" c="plain" act={print}>
                  <Printer />
                  打印或保存 PDF
                </Btn>
                <Btn id="download" c="plain" act={download}>
                  <FileText />
                  导出 Markdown
                </Btn>
                <Btn id="copy" c="plain" act={copy}>
                  <Copy />
                  复制 Markdown
                </Btn>
              </>,
            )}
          </div>
        </div>
        <div className="rp-grid">
          <div role="navigation" aria-label="报告目录" className={"rp-toc " + (toc ? "rp-expanded" : "")}>
            <div className="between">
              <strong>报告目录</strong>
              <Btn id="toc-toggle" c="plain" act={() => showToc(!toc)}>
                {toc ? "收起" : "展开"}
                <ChevronDown />
              </Btn>
            </div>
            <div className="rp-items">
              {nav.map((t, i) => (
                <Button
                  type="button"
                  variant="ghost"
                  key={t}
                  data-testid={i === nav.length - 1 ? "report-tab-1" : "toc-" + i}
                  aria-current={active === i ? "location" : undefined}
                  onClick={() => scroll(i)}
                >
                  <span>{nums(i + 1)}</span>
                  {t}
                </Button>
              ))}
              <div className="rp-tools-end">
                {group ? (
                  <Btn id="rp-review-group" c="plain" act={() => goStep("real-review")}>
                    <ClipboardCheck />
                    返回转录与校对
                  </Btn>
                ) : sim && startReal ? (
                  <Btn id="to-real-people" c="plain" act={startReal}>
                    <Mic />
                    新建真人访谈
                  </Btn>
                ) : (
                  <Btn id="to-collection" c="plain" act={() => goStep("history")}>
                    <Library />
                    历史访谈
                  </Btn>
                )}
              </div>
            </div>
          </div>
          <article className={"rp-article rp-" + (group ? "cohort" : kind)}>
            <h1>{data.title}</h1>
            <div className="rp-meta">{meta}</div>
            <p className="rp-summary">{data.lead}</p>
            {data.sections.map((s, i) => (
              <section
                className="rp-section"
                data-break={
                  (group &&
                    (s.title === "行动安排与验证" ||
                      s.groups?.[0]?.[0]?.scope === "personal" ||
                      s.groups?.[0]?.[0]?.scope === "common")) ||
                  undefined
                }
                id={"rp-s" + i}
                key={s.title}
              >
                <h2>{s.title}</h2>
                {s.lines?.map((t) => (
                  <p key={t}>{t}</p>
                ))}
                {!!s.refs?.length && (
                  <div className="rp-cites">
                    {s.refs.map((v) => (
                      <Btn id={"source-" + v + "-" + i} key={v} c="rp-ref" act={() => open([v], s.title)}>
                        <Quote />
                        {sim || group
                          ? stamp(get(v))
                          : who(get(v)) + " · " + (get(v).time || "Q" + nums(get(v).num))}
                      </Btn>
                    ))}
                    <span className="rp-printonly">
                      出处　
                      {group
                        ? s.refs.map((v) => "[" + (clips.indexOf(get(v)) + 1) + "]").join(" ")
                        : s.refs.join("、")}
                    </span>
                  </div>
                )}
                {s.rows && (
                  <Table s={s} open={open} index={group ? i : undefined} clips={group ? clips : undefined} />
                )}
                {s.groups?.map((items) => (
                  <QuestionGroup key={items[0]?.key} group={items} clips={clips} open={open} human={group} />
                ))}
                {s.quote && (
                  <div className="rp-quote">
                    <blockquote>“{get(s.quote).txt}”</blockquote>
                    <Btn id={"quote-" + s.quote} c="plain" act={() => open([s.quote!], s.title)}>
                      {get(s.quote).actor}　{stamp(get(s.quote))}
                      <ArrowUpRight />
                    </Btn>
                    <small className="rp-printonly">{stamp(get(s.quote))}</small>
                  </div>
                )}
                {s.closing && <p>{s.closing}</p>}
              </section>
            ))}
            <section className="rp-section rp-appendix" id={appendixId}>
              <h2>{nav.at(-1)}</h2>
              <p className="rp-sub">
                {group
                  ? "按受访者和提纲题号定位已确认回答，方括号中的序号对应正文出处。"
                  : sim
                    ? "方括号中的序号对应正文出处。题号沿用各位专家的提纲，点击「回看问答」可继续追问。"
                    : "仅收录已确认回答，可返回校对。音频保留在录制设备上。"}
              </p>
              {clips.map((c, i) => (
                <div className="rp-entry" key={c.key}>
                  <div className="between">
                    <strong>
                      <small>{sim || group ? "[" + (i + 1) + "]" : nums(i + 1)}</small>
                      {stamp(c)} {group ? " · " + c.actor : <span className="rp-printonly">　{c.key}</span>}
                    </strong>
                    <div className="row">
                      {reviewed.includes(c.key) && (
                        <small>
                          <Check /> 已核对
                        </small>
                      )}
                      {(sim || group) && original && (
                        <Btn id={"rp-verify-" + c.key} c="plain" act={() => open([c.key], c.actor)}>
                          核对回答
                        </Btn>
                      )}
                      {original ? (
                        <Btn
                          id={
                            group
                              ? "ref-" + c.key
                              : sim
                                ? "evidence-" + (c.num - 1) + "-" + c.expert
                                : "ref-" + (c.num - 1) + "--1"
                          }
                          c="plain"
                          act={() => original(c)}
                        >
                          {sim ? "回看问答" : "回看转录"}
                          <ArrowUpRight />
                        </Btn>
                      ) : (
                        <Btn id={"inspect-" + c.key} c="plain" act={() => open([c.key], c.actor)}>
                          核对原话
                          <ArrowUpRight />
                        </Btn>
                      )}
                    </div>
                  </div>
                  <p className="rp-q">{c.q}</p>
                  {!sim && !group && <p>{c.txt}</p>}
                  {!sim && !group && c.follow && (
                    <>
                      <p className="rp-q">追问　{c.probe}</p>
                      <p>{c.follow}</p>
                    </>
                  )}
                </div>
              ))}
            </section>
            <div className="rp-below">
              <Btn id="bottom-copy" act={copy}>
                <Copy />
                复制 Markdown
              </Btn>
              <Btn id="bottom-md" act={download}>
                <Download />
                导出 Markdown
              </Btn>
              <Btn id="bottom-print" act={print}>
                <Printer />
                打印或保存 PDF
              </Btn>
            </div>
          </article>
        </div>
        {side}
        {status && (
          <div className="toast" role="status">
            {status}
          </div>
        )}
      </div>
    </Workbench>
  );
}
