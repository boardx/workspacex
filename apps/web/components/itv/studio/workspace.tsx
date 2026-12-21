"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  AudioLines,
  Captions,
  ChevronRight,
  ClipboardList,
  FileText,
  ListChecks,
  LockKeyhole,
  MessagesSquare,
  Mic,
  Sparkles,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { withProjectId } from "@/components/project/project-breadcrumb";
import { useOptionalSession } from "@/components/session/session-provider";
import { ApiError } from "@/lib/api-client";
import { isLocalOrGuestInterviewId, type DigitalInterviewWorkflowView } from "@/lib/itv-guest-runtime";
import { Start } from "./start";
import { StudioHeader } from "./studio-header";
import { getStudio, putStudio, studioScope, StudioWriter, type StudioRecord } from "./studio-store";
import type { StudioData, StudioProps } from "./studio-types";
import { LiveStudio } from "./live";
import { Simulation } from "./simulation";
import "./studio.css";

type Step = readonly [id: string, label: string, icon: LucideIcon];
const steps: Record<StudioData["mode"], Step[]> = {
  sim: [
    ["sim-people", "选择数字专家", UsersRound],
    ["sim-guide", "生成访谈问题", ListChecks],
    ["sim-run", "模拟问答", MessagesSquare],
    ["sim-report", "模拟访谈报告", FileText],
  ],
  real: [
    ["real-people", "受访者名单", UserRound],
    ["real-guide", "生成访谈问题", ClipboardList],
    ["real-run", "录音访谈", Mic],
    ["real-review", "转录与校对", Captions],
    ["real-report", "综合访谈报告", FileText],
  ],
};

function canVisit(id: string, { mode, payload }: StudioData) {
  if (id === mode + "-people") return true;
  if (id === mode + "-guide")
    return mode === "sim"
      ? payload.planned === true
      : Array.isArray(payload.members) && payload.members.length > 0;
  return steps[mode].some(([step]) => step === id) && payload.locked === true;
}

export function InterviewWorkspace({ identity }: { identity: DigitalInterviewWorkflowView }) {
  const session = useOptionalSession()?.session;
  const scopeKey = studioScope(session);
  return <LoadWorkspace key={scopeKey + identity.interviewId} scopeKey={scopeKey} identity={identity} />;
}
function LoadWorkspace({ scopeKey, identity }: { scopeKey: string; identity: DigitalInterviewWorkflowView }) {
  const router = useRouter();
  const { interviewId, scope } = identity;
  const projectId = scope.projectId;
  const [result, setResult] = React.useState<StudioRecord>();
  const [failed, setFailed] = React.useState<"unavailable" | "error" | null>(null);
  const [attempt, retry] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    void getStudio(scopeKey, interviewId).then(
      (r) => {
        if (active) setResult(r);
      },
      (cause) => {
        if (active) setFailed(cause instanceof ApiError && cause.status === 404 ? "unavailable" : "error");
      },
    );
    return () => {
      active = false;
    };
  }, [scopeKey, interviewId, attempt]);
  const back = React.useCallback(
    (tab = "history") =>
      router.push(
        withProjectId(
          tab === "experts" ? "/itv?tab=experts&fromInterview=" + encodeURIComponent(interviewId) : "/itv",
          projectId,
        ),
      ),
    [router, projectId, interviewId],
  );
  if (failed)
    return (
      <div className="flex flex-col items-center gap-4 p-10" role="alert">
        <p>无法打开访谈工作区，请检查访问权限或网络连接。</p>
        <Button
          onClick={() => {
            setFailed(null);
            retry((n) => n + 1);
          }}
        >
          重新加载
        </Button>
        {failed === "unavailable" && (
          <Button asChild variant="outline">
            <Link href={withProjectId("/itv/" + encodeURIComponent(interviewId) + "/intake", projectId)}>
              打开原访谈的需求文档
            </Link>
          </Button>
        )}
        <Button variant="outline" onClick={() => back()}>
          返回历史访谈
        </Button>
      </div>
    );
  if (!result)
    return (
      <p className="p-10 text-center text-sm text-muted-foreground" role="status">
        正在读取访谈…
      </p>
    );
  if (!result.data)
    return <Start projectId={projectId} back={() => back()} identity={identity} started={setResult} />;
  return (
    <Workspace
      scopeKey={scopeKey}
      interviewId={interviewId}
      back={back}
      initial={{
        ...result.data,
        title: identity.name,
        tags: identity.tags,
        brief: result.data.brief.trim() ? result.data.brief : identity.topic ?? "",
      }}
      version={result.version}
    />
  );
}

function Workspace({
  scopeKey,
  interviewId,
  initial,
  version,
  back,
}: {
  scopeKey: string;
  interviewId: string;
  initial: StudioData;
  version: number;
  back: (tab: string) => void;
}) {
  const [writer] = React.useState(
    () => new StudioWriter(version, initial, (v, data) => putStudio(scopeKey, interviewId, v, data)),
  );
  const [data, setData] = React.useState(initial);
  const [mobile, show] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, pop] = React.useState("");
  const [status, setStatus] = React.useState<"saving" | "saved" | "conflict" | "failed">("saved");
  const timer = React.useRef<ReturnType<typeof setTimeout>>();
  const container = React.useRef<HTMLDivElement>(null);
  const local = isLocalOrGuestInterviewId(interviewId);
  const flush = React.useCallback(async () => {
    clearTimeout(timer.current);
    try {
      const version = await writer.flush();
      if (!writer.dirty) setStatus("saved");
      return version;
    } catch (cause) {
      setStatus(cause instanceof ApiError && cause.status === 409 ? "conflict" : "failed");
      throw cause;
    }
  }, [writer]);
  const update = React.useCallback(
    (patch: Partial<StudioData>) => {
      if (!writer.edit(patch)) return;
      setData(writer.data);
      if (status === "conflict" || status === "failed") return;
      setStatus("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush().catch(() => {}), 300);
    },
    [writer, flush, status],
  );
  const save = React.useCallback<StudioProps["save"]>(
    (payload, summary) => {
      // Navigation changes the focused question but does not invalidate the report.
      // A revision, edit or withdrawal resets generated and drops both editions.
      const { deepReport } = writer.data.payload;
      const reportReady = payload.generated === true;
      const nextPayload =
        reportReady && deepReport && !("deepReport" in payload) ? { ...payload, deepReport } : payload;
      update({ payload: nextPayload, summary: { ...summary, reportReady } });
    },
    [update, writer],
  );
  const next = React.useCallback(
    (step: string) => {
      if (busy) {
        pop("请先结束当前操作，再切换页面。");
        return;
      }
      show(false);
      if (step === "history" || step === "experts") {
        void flush().then(
          () => back(step),
          () => {},
        );
        return;
      }
      if (!steps[writer.data.mode].some(([id]) => id === step)) return;
      update({ stage: step });
      container.current?.closest("main")?.scrollTo?.(0, 0);
    },
    [busy, flush, back, update, writer],
  );
  React.useEffect(() => {
    if (!msg) return;
    const handle = setTimeout(() => pop(""), 3200);
    return () => clearTimeout(handle);
  }, [msg]);
  React.useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (writer.dirty || busy) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const hide = () => {
      if (document.hidden && writer.dirty) void flush().catch(() => {});
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [writer, busy, flush]);
  React.useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (writer.dirty) void writer.flush().catch(() => {});
    },
    [writer],
  );
  const { mode } = data;
  const sim = mode === "sim";
  const view = steps[mode].some(([id]) => id === data.stage) ? data.stage : mode + "-people";
  const reading = view === mode + "-report" && data.payload.generated === true;
  const Flow = sim ? Simulation : LiveStudio;
  const nav = ([id, label, Icon]: Step) => (
    <Button
      key={id}
      data-testid={"nav-" + id}
      disabled={busy || !(id === "history" || id === "experts" || canVisit(id, data))}
      variant="ghost"
      className={"btn nav " + (id === view ? "active" : "")}
      aria-current={view === id ? "step" : undefined}
      onClick={() => next(id)}
    >
      <Icon />
      {label}
    </Button>
  );
  const failure = status === "conflict" || status === "failed";
  return (
    <div className="itv-studio" ref={container}>
      <div
        className={"shell v2 " + mode + (reading ? " rp-reading" : "")}
        data-testid={reading ? "report-host" : "screen-" + view}
      >
        {!reading && (
          <StudioHeader
            title={data.title}
            back={() => next("history")}
            menu={() => show(true)}
            status={
              <small role="status">
                {status === "saving"
                  ? "保存中…"
                  : failure
                    ? "尚未保存"
                    : local
                      ? "已保存在此浏览器"
                      : "已保存"}
              </small>
            }
          />
        )}
        <div className="workspace">
          {mobile && (
            <button type="button" className="backdrop" onClick={() => show(false)} aria-label="关闭导航" />
          )}
          {!reading && (
            <nav aria-label="访谈导航" className={mobile ? "opened" : ""}>
              {mobile && (
                <Button variant="ghost" className="btn thin" onClick={() => show(false)}>
                  关闭导航
                </Button>
              )}
              <div className="project">
                <div className="projecticon">
                  <AudioLines />
                </div>
                <div>
                  <strong>用户访谈</strong>
                  <small>
                    {sim ? "数字专家" : "真人受访者"} · {data.summary.people} 位
                  </small>
                </div>
              </div>
              {nav(["history", "返回历史访谈", ArrowLeft])}
              {nav(["experts", "专家列表", UsersRound])}
              <div className={"navlabel " + (sim ? "ai-title" : "human-title")}>
                {sim ? <Sparkles /> : <Mic />}
                {sim ? "模拟访谈" : "真人访谈"}
              </div>
              {steps[mode].map(nav)}
              <div className="navbottom">
                <div className="sandbox">
                  <LockKeyhole />
                  {local ? "当前浏览器保存" : "个人工作区"}
                </div>
              </div>
            </nav>
          )}
          <Flow {...{ interviewId, scopeKey, data, view, next, pop, busy, setBusy, save, flush }} />
        </div>
        {msg && (
          <div role="status" className="toast">
            {msg}
          </div>
        )}
        {failure && (
          <div className="save-error" role="alert">
            <p>
              {status === "conflict"
                ? "另一窗口已更新这份访谈。本页尚未保存，请先复制需要保留的内容。"
                : "保存失败，修改暂留在本页。请检查网络或浏览器剩余空间后重试。"}
            </p>
            <div className="row">
              {status === "failed" && (
                <Button
                  variant="ghost"
                  className="btn black"
                  onClick={() => {
                    setStatus("saving");
                    void flush().catch(() => {});
                  }}
                >
                  重新保存
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={busy}
                className="btn thin"
                onClick={() => window.location.reload()}
              >
                重新加载
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
