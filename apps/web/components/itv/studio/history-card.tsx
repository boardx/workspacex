import Link from "next/link";
import { ArrowRight, Bot, FileText, Mic, UsersRound } from "lucide-react";
import type { DigitalInterviewHistoryRow } from "@/lib/interview-api";
import { withProjectId } from "@/components/project/project-breadcrumb";
import { InterviewHistoryCardActions } from "../interview-history-card-actions";
import type { StudioCard } from "./studio-store";

export function InterviewCard({
  card,
  item,
  projectId,
  onChanged,
  filter,
}: {
  card: StudioCard;
  item: DigitalInterviewHistoryRow;
  projectId: string | null;
  onChanged: () => void;
  filter: (tag: string) => void;
}) {
  const { mode, stage, summary, brief } = card.data;
  const topic = brief.trim() || item.topic || "";
  const sim = mode === "sim";
  const report = summary.reportReady === true;
  const inReport = report && stage.endsWith("-report");
  const partial = report && summary.done < summary.total;
  const updated = new Date(item.updatedAt);
  const review = stage === "real-review";
  const draft = stage.endsWith("-people");
  const guide = stage.endsWith("-guide");
  const status = report
    ? partial
      ? "已生成报告 · 部分覆盖"
      : "已生成报告"
    : stage.endsWith("-report")
      ? "待汇总"
      : review
        ? "校对中"
        : draft
          ? "准备中"
          : guide
            ? "提纲设计"
            : "访谈中";
  const pct = summary.total ? Math.min(100, Math.round((summary.done / summary.total) * 100)) : 0;
  const setup = "/itv/" + encodeURIComponent(item.interviewId) + "/setup";
  const href = withProjectId(setup, projectId);
  return (
    <div className="itv-studio flex min-w-0">
      <article
        aria-label={(sim ? "模拟访谈" : "真人访谈") + " · " + item.name}
        className={"hist-card w-full min-w-0 " + (sim ? "h-sim" : "h-real")}
        data-testid={"itv-history-card-" + item.interviewId}
      >
        <div className="between">
          <span className="h-type">
            {sim ? <Bot /> : <Mic />}
            {sim ? "模拟访谈" : "真人访谈"}
          </span>
          <div className="h-menu">
            <span
              className={
                "h-status " + (report ? "done" : review ? "verify" : draft || guide ? "prep" : "run")
              }
            >
              {status}
            </span>
            <InterviewHistoryCardActions item={item} onChanged={onChanged} />
          </div>
        </div>
        <h2>
          <Link
            title={item.name}
            className="line-clamp-2 break-words transition-colors hover:text-primary hover:underline"
            href={href}
          >
            {item.name}
          </Link>
        </h2>
        <p className="break-words" title={topic}>
          {topic}
        </p>
        <div className="h-tags">
          {item.tags.map((tag) => (
            <button type="button" key={tag} onClick={() => filter(tag)}>
              {tag}
            </button>
          ))}
        </div>
        <div className="between h-participants">
          <div className="row">
            <UsersRound />
            <span className="roster" title={summary.roster}>
              {summary.people} 位{sim ? "专家" : "受访者"}
              {summary.recordings > 0 ? " · " + summary.recordings + " 段录音" : ""}
            </span>
          </div>
          <span>
            {sim ? "已回答" : "已校对"} {summary.done}/{summary.total} 题
          </span>
        </div>
        <div
          className={"h-track " + (report && !partial ? "hist-complete" : "")}
          role="progressbar"
          aria-label="回答进度"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div style={{ width: pct + "%" }} />
        </div>
        {summary.roster && (
          <details className="hist-roster">
            <summary role="button">查看参与者</summary>
            <div>{summary.roster}</div>
          </details>
        )}
        <div className="between h-foot">
          <small>
            <time dateTime={item.updatedAt} title={updated.toLocaleString("zh-CN")}>
              {updated.toLocaleDateString("zh-CN")}{" "}
              {updated.toLocaleTimeString("zh-CN", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
            </time>
          </small>
          {report && !inReport && (
            <Link
              className="btn hist-action"
              href={withProjectId(setup + "?step=" + mode + "-report", projectId)}
            >
              <FileText />
              查看报告
            </Link>
          )}
          <Link className="btn hist-action" href={href}>
            {inReport && <FileText />}
            {inReport
              ? "查看报告"
              : stage === "sim-review"
                ? "追问与核对"
                : stage === "real-matrix"
                  ? "查看证据矩阵"
                  : review
                    ? "继续校对"
                    : guide
                      ? "编辑提纲"
                      : draft
                        ? sim
                          ? "选择专家"
                          : "登记受访者"
                        : stage.endsWith("-report")
                          ? "继续汇总"
                          : "继续访谈"}
            <ArrowRight />
          </Link>
        </div>
      </article>
    </div>
  );
}
