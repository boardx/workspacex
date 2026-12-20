import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { interview } from "@repo/contracts";
import { ApiError, apiRequest } from "@/lib/api-client";
import { isLocalOrGuestInterviewId } from "@/lib/itv-guest-runtime";
import { localAnalysis } from "./deep-local";
import {
  checkedAnalysis,
  fingerprint,
  readReport,
  studyFor,
  type Material,
  type SavedReport,
} from "./deep-model";
import type { StudioProps } from "./studio-types";

export type ReportProps = Material & {
  studio: Pick<StudioProps, "interviewId" | "data" | "save" | "flush" | "setBusy" | "pop">;
  requestReport?: MutableRefObject<boolean>;
  view: string;
  original?: (clip: Material["clips"][number]) => void;
  goStep: StudioProps["next"];
};

export function useDeepReport(props: ReportProps) {
  const { studio, kind, clips, requestReport } = props;
  const { interviewId, data, save, flush, setBusy, pop } = studio;
  const guest = isLocalOrGuestInterviewId(interviewId);
  const [message, notify] = useState("");
  const [phase, setPhase] = useState<"idle" | "analyzing" | "saving">("idle");
  const [key, setKey] = useState("");
  const active = useRef<AbortController>();
  // The material is read-only while the reader is mounted. Returning to an
  // answer or changing an outline unmounts the reader and invalidates this key.
  const [material] = useState<Material>(props);
  const saved = useMemo(
    () => readReport(data.payload.deepReport, key, clips),
    [key, data.payload.deepReport, clips],
  );
  const draft = useMemo(
    () => localAnalysis(material.kind, material.clips, material.name, material.brief),
    [material],
  );
  const analysis = saved?.analysis ?? draft;
  const s = studyFor(props, analysis, !!saved?.analysis, saved?.title);

  useEffect(() => {
    let current = true;
    void fingerprint(material).then(
      (hash) => {
        if (current) setKey(hash);
      },
      () => {
        if (current) notify("当前浏览器无法校验材料版本。仅可阅读和导出本地初稿，请在安全连接中重新打开。");
      },
    );
    return () => {
      current = false;
      active.current?.abort();
    };
  }, [material]);

  async function persist(report: SavedReport) {
    save({ ...data.payload, deepReport: report }, data.summary);
    await flush();
  }
  async function generate() {
    if (guest || !key || active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    setPhase("analyzing");
    notify("");
    try {
      const expectedVersion = await flush();
      if (request.signal.aborted) return;
      const output = await apiRequest(
        "/interviews/digital/" + encodeURIComponent(interviewId) + "/studio/report",
        {
          method: "POST",
          body: { expectedVersion, consent: true },
          signal: request.signal,
        },
      );
      if (request.signal.aborted) return;
      const result = checkedAnalysis(output, clips);
      if (!result) {
        notify("分析结果未通过原文校验。当前报告已保留，请重试。");
        return;
      }
      setPhase("saving");
      await persist({ fingerprint: key, title: saved?.title, analysis: result, previous: saved?.analysis });
      pop("深度报告已保存，可点击编号核对原文。");
    } catch (cause) {
      if (request.signal.aborted) return;
      if (cause instanceof ApiError && cause.reasonCode === "DIGITAL_INTERVIEW_REPORT_TOO_LARGE") {
        const limit =
          clips.length > interview.STUDIO_REPORT_MAX_CLIPS
            ? `共有 ${clips.length} 条回答，单次最多分析 ${interview.STUDIO_REPORT_MAX_CLIPS} 条。`
            : `访谈方向、问答及其格式信息合计超过 ${interview.STUDIO_REPORT_MAX_INPUT_CHARS} 个字符。`;
        notify(limit + "请精简访谈方向，或按主题拆分访谈后再分析。当前报告仍可阅读和导出。");
        return;
      }
      const status = cause instanceof ApiError ? cause.status : 0;
      const messages: Record<number, string> = {
        400: "当前材料无法分析，请检查提纲、回答范围和材料长度。当前报告已保留。",
        404: "无法读取本次访谈，请返回访谈列表确认访问权限。",
        409: "材料已在其他窗口更新，请重新载入后再分析。",
        503: "AI 分析暂不可用或引文核验未通过。当前报告已保留，可稍后重试。",
      };
      notify(messages[status] ?? "AI 分析或保存未完成。请检查网络和保存状态后重试。");
    } finally {
      if (active.current === request) active.current = undefined;
      if (!request.signal.aborted) {
        setBusy(false);
        setPhase("idle");
      }
    }
  }
  // Only the explicit first simulation generation action arms this flag.
  // Reopening a report or loading a live interview never sends material to AI.
  useEffect(() => {
    if (kind === "sim" && key && requestReport?.current) {
      requestReport.current = false;
      if (!saved?.analysis) void generate();
    }
  });

  function change(next: SavedReport) {
    if (!key || active.current) return;
    void persist(next).catch(() => notify("修改未保存，请在保存提示中重试。"));
  }
  return {
    s,
    guest,
    working: phase !== "idle",
    saving: phase === "saving",
    generate,
    message,
    ready: !!key,
    ai: !!saved?.analysis,
    previous: !!saved?.previous,
    pending: !!data.payload.deepReport && !key && !message,
    stale:
      !!data.payload.deepReport &&
      !!key &&
      (!saved || ((data.payload.deepReport as SavedReport).analysis != null && !saved.analysis)),
    cancel: () => {
      if (phase !== "analyzing") return;
      active.current?.abort();
      active.current = undefined;
      setBusy(false);
      setPhase("idle");
      notify("已停止等待，本次分析不会覆盖当前报告。");
    },
    rename: (value: string) =>
      change({ ...saved, fingerprint: key, title: value === analysis.title ? undefined : value }),
    restore: () => {
      if (saved?.previous) change({ ...saved, analysis: saved.previous, previous: saved.analysis });
    },
  };
}
