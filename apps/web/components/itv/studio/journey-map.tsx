"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  Bot,
  FileChartColumn,
  Grid2x2Check,
  History,
  ListChecks,
  NotebookPen,
  X,
} from "lucide-react";
import { INTERVIEW_PERSONAS, INTERVIEW_PERSONA_CATEGORIES } from "@/lib/interview-personas/persona-library";
import { loadDigitalInterview } from "@/lib/itv-guest-runtime";
import { withProjectId } from "@/components/project/project-breadcrumb";
import { journeySteps, matrixStep, type JourneyStep } from "./journey-steps";
import { reportFramework } from "./report-framework";
import type { StudioCard } from "./studio-store";
import { CrossAnalysis } from "./cross-analysis";
import "./journey-map.css";

type Mode = StudioCard["data"]["mode"];
export type Destination = "history" | "experts" | "map" | "cross";
export type MapSession = { id: string; name: string; version: number; data: StudioCard["data"] };
type Selection = { mode?: Mode; step?: string; dimension?: string; label: string };
type Props = {
  scopeKey: string;
  projectId: string | null;
  sessions: MapSession[];
  pending: boolean;
  error: boolean;
  retry: () => void;
  cross: boolean;
  navigate: (to: Destination) => void;
  create: (mode?: Mode) => void;
};
const modes = { sim: "模拟访谈", real: "真人访谈" };
const captions: Record<string, string[]> = {
  "sim-people": ["按领域标签筛选专家", "跨领域选择多位专家"],
  "sim-guide": ["区分共有题与专属题", "编辑、排序并确认"],
  "sim-run": ["按专家逐题作答", "单独重试失败的回答"],
  "sim-review": ["针对具体回答追问", "回看专家与原始问答"],
  "sim-report": ["对照同题观点与分歧", "提出待验证的假设"],
  "real-people": ["按角色检索与管理", "逐人确认授权范围"],
  "real-guide": ["向全员提出共有题", "为每人设置专属题"],
  "real-run": ["按个人提纲独立录音", "暂停、继续、标记原话"],
  "real-review": ["回听录音并核对原话", "按题检查回答覆盖"],
  "real-report": ["对照反例与专属发现", "从引文定位原话"],
};
const crossStages = [
  ["scope", "选择场次", ListChecks, "从历史访谈中选择至少两场真人访谈"],
  ["compare", "对照证据", Grid2x2Check, "按主题核对原话，区分支持材料与反例"],
  ["synthesis", "生成综合报告", FileChartColumn, "归纳共识、分歧与建议，回查场次和提问"],
] as const;

// History metadata has no project ID. Resolve the authorized workflow scope only
// on scoped overviews, never infer membership from a URL, a tag or a title.
export function JourneyTools(props: Props) {
  const { scopeKey, projectId, sessions, pending, error, cross, navigate, retry } = props;
  const [filtered, setFiltered] = useState<{
    projectId: string | null;
    for: MapSession[];
    rows: MapSession[];
    failed: boolean;
  }>();
  useEffect(() => {
    if (!projectId || pending || error) return;
    let active = true;
    const matching: MapSession[] = [];
    let failed = false;
    async function filterProject() {
      for (let i = 0; active && i < sessions.length; i += 5) {
        const rows = await Promise.all(
          sessions.slice(i, i + 5).map(async (row) => {
            try {
              const identity = await loadDigitalInterview(row.id);
              return identity.interviewId === row.id &&
                "scope" in identity &&
                identity.scope.projectId === projectId
                ? row
                : null;
            } catch {
              failed = true;
              return null;
            }
          }),
        );
        for (const row of rows) if (row) matching.push(row);
      }
      if (active) setFiltered({ projectId, for: sessions, rows: matching, failed });
    }
    void filterProject();
    return () => {
      active = false;
    };
  }, [projectId, pending, error, sessions]);
  const ready = !projectId || (filtered?.for === sessions && filtered.projectId === projectId);
  const authorized = pending || error ? [] : projectId ? (ready ? (filtered?.rows ?? []) : []) : sessions;
  const failure = error || !!(projectId && ready && filtered?.failed);
  const loading = pending || !ready;
  const status = failure ? (
    <p role="alert">
      部分访谈暂时无法读取。
      <button type="button" className="btn text" onClick={retry}>
        重新加载
      </button>
    </p>
  ) : loading ? (
    <p role="status">正在核对可用的访谈…</p>
  ) : null;
  if (cross) {
    if (error || loading)
      return (
        <div className="itv-studio">
          <button type="button" className="btn thin" onClick={() => navigate("history")}>
            <ArrowLeft />
            返回历史访谈
          </button>
          {status}
        </div>
      );
    return (
      <>
        {status && <div className="itv-studio">{status}</div>}
        <CrossAnalysis
          scopeKey={scopeKey}
          onBack={() => navigate("history")}
          sessions={authorized
            .filter((row) => row.data.mode === "real" && row.data.summary.done > 0)
            .map(({ id, name, version }) => ({ id, name, version }))}
        />
      </>
    );
  }
  return <JourneyMap {...props} sessions={authorized} status={status} />;
}

function JourneyMap({ navigate, create, sessions, projectId, status }: Props & { status: ReactNode }) {
  const [selection, select] = useState<Selection>();
  const [query, search] = useState("");
  const available = sessions.filter((row) => {
    if (!selection) return false;
    if (selection.mode && selection.mode !== row.data.mode) return false;
    if (selection.dimension && !row.data.summary.reportReady) return false;
    return [row.name, row.data.brief, ...row.data.tags]
      .join(" ")
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase());
  });
  const open = (mode: Mode, [step, label]: JourneyStep) => select({ mode, step, label });
  const launch = (mode?: Mode) => {
    select(undefined);
    search("");
    create(mode);
  };
  return (
    <div className="itv-studio jm-root" data-testid="journey-map">
      <div className="jm-heading">
        <div>
          <h1>访谈流程总览</h1>
          <p>从任一步选择已有访谈，或新建一场访谈。模拟观点与真人证据分开保存。</p>
        </div>
        <button type="button" className="btn thin" onClick={() => navigate("history")}>
          <ArrowLeft />
          返回历史访谈
        </button>
      </div>
      <div className="jm-grid">
        <div className="jm-links">
          <button type="button" data-testid="map-history" onClick={() => navigate("history")}>
            <strong>
              <History />
              历史访谈
              <ArrowUpRight />
            </strong>
            <span>
              继续访谈、查看报告
              <br />
              选择场次做跨场分析
            </span>
          </button>
          <button type="button" data-testid="map-start" onClick={() => launch()}>
            <strong>
              <NotebookPen />
              新建访谈
              <ArrowUpRight />
            </strong>
            <span>
              填写访谈主题与名称
              <br />
              选择模拟或真人访谈
            </span>
          </button>
          <button type="button" data-testid="map-experts" onClick={() => navigate("experts")}>
            <strong>
              <Bot />
              专家列表
              <ArrowUpRight />
            </strong>
            <span>
              内置专家 · {INTERVIEW_PERSONA_CATEGORIES.length} 类 {INTERVIEW_PERSONAS.length} 人<br />
              新增、编辑、启用或停用
            </span>
          </button>
        </div>
        {(["sim", "real"] as const).map((mode) => (
          <section key={mode} className={"jm-lane jm-" + mode} aria-label={modes[mode]}>
            <div className="jm-head">
              <h2>
                <b>{mode === "sim" ? "A" : "B"}</b>
                {modes[mode]}
              </h2>
              <p>
                {mode === "sim"
                  ? "共有题由全体专家作答，专属题仅由指定专家回答。模拟观点不计入真人样本。"
                  : "多人访谈逐人授权、独立录音和校对，合并为一份项目报告。"}
              </p>
              {mode === "real" && (
                <button
                  className="jm-matrix"
                  type="button"
                  data-testid="map-matrix"
                  onClick={() => open("real", matrixStep)}
                >
                  <Grid2x2Check />
                  证据矩阵
                  <ArrowUpRight />
                </button>
              )}
            </div>
            <div className="jm-sequence">
              {journeySteps[mode].map(([id, label, Icon], i) => (
                <button
                  type="button"
                  key={id}
                  data-testid={"map-" + id}
                  onClick={() => open(mode, journeySteps[mode][i]!)}
                >
                  <strong>
                    <Icon />
                    {label}
                  </strong>
                  <span>
                    {captions[id]!.map((line) => (
                      <span key={line}>{line}</span>
                    ))}
                  </span>
                  {i < 4 && <ArrowRight className="jm-arrow" />}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <section className="jm-combine">
        <button type="button" className="jm-enter" onClick={() => navigate("cross")} data-testid="map-cross">
          <strong>
            <Grid2x2Check />
            跨场分析
          </strong>
          <span>仅限已校对的真人访谈</span>
          <ArrowRight className="jm-arrow" />
        </button>
        <div className="jm-sequence">
          {crossStages.map(([id, label, Icon, detail], i) => (
            <button type="button" key={id} data-testid={"map-" + id} onClick={() => navigate("cross")}>
              <strong>
                <Icon />
                {label}
              </strong>
              <span>{detail}</span>
              {i < 2 && <ArrowRight className="jm-arrow" />}
            </button>
          ))}
        </div>
      </section>
      <div className="jm-head jm-framework-head">
        <h2>
          <BookOpenCheck />
          报告分析框架
        </h2>
        <p>模拟报告可核对专家与问题，真人报告可追溯至受访者编号、问题及记录时间点。</p>
      </div>
      <div className="jm-framework">
        {reportFramework.map(({ id, label, detail }) => (
          <button
            type="button"
            key={id}
            data-testid={"map-dimension-" + id}
            onClick={() => select({ dimension: id, label })}
          >
            <strong>{label}</strong>
            <span>{detail}</span>
          </button>
        ))}
      </div>
      <Dialog.Root
        open={!!selection}
        onOpenChange={(v) => {
          if (!v) {
            select(undefined);
            search("");
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="jm-overlay" />
          <Dialog.Content className="itv-studio jm-picker" data-testid="map-picker">
            <Dialog.Close className="btn icon" aria-label="关闭">
              <X />
            </Dialog.Close>
            <Dialog.Title>{selection?.label}</Dialog.Title>
            <Dialog.Description>
              {selection?.dimension
                ? "选择一份已生成的报告，直接查看该部分。"
                : "选择一场" +
                  (selection?.mode ? modes[selection.mode] : "访谈") +
                  "。未完成前置步骤时，从当前进度继续。"}
            </Dialog.Description>
            {sessions.length > 4 && (
              <input
                type="search"
                aria-label="搜索场次"
                placeholder="搜索访谈名称、主题或标签"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            )}
            {status}
            <div className="jm-choices">
              {available.map(({ id, name, data }) => {
                const step = selection?.step ?? data.mode + "-report";
                const link =
                  "/itv/" +
                  encodeURIComponent(id) +
                  "/setup?step=" +
                  encodeURIComponent(step) +
                  (selection?.dimension ? "&dimension=" + encodeURIComponent(selection.dimension) : "");
                return (
                  <Link key={id} href={withProjectId(link, projectId)} data-testid={"map-open-" + id}>
                    <div>
                      <strong>{name}</strong>
                      <span>
                        {modes[data.mode]} · {data.summary.people} 位 ·{" "}
                        {data.mode === "real" ? "已校对" : "已回答"} {data.summary.done} /{" "}
                        {data.summary.total} 题
                      </span>
                    </div>
                    <ArrowUpRight />
                  </Link>
                );
              })}
              {!available.length && !status && (
                <p>
                  {query
                    ? "没有匹配的访谈。"
                    : selection?.dimension
                      ? "暂无已生成的报告。"
                      : "暂无可继续的访谈。"}
                </p>
              )}
            </div>
            <div className="jm-actions">
              {selection?.step === matrixStep[0] && (
                <button type="button" className="btn thin" onClick={() => navigate("cross")}>
                  打开跨场证据矩阵
                </button>
              )}
              <button
                type="button"
                className="btn black"
                data-testid="map-new"
                onClick={() => launch(selection?.mode)}
              >
                新建{selection?.mode ? modes[selection.mode] : "访谈"}
                <ArrowRight />
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
