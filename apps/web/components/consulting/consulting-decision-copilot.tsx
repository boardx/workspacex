"use client";

import * as React from "react";
import Link from "next/link";
import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  EyeOff,
  Lock,
  Presentation,
  Scale,
  ShieldAlert,
  Sparkles,
  Timer,
  UserX,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ConsultingDecisionCopilotProps {
  readonly isZh: boolean;
  readonly template: CIB.StandardizedIoTemplateSpec;
  readonly summary: CIB.BoardDecisionSummary;
  readonly pickedStickyIds: readonly string[];
  readonly consultantRevoked: boolean;
  readonly rookieBlindMode?: boolean;
  readonly linkedWhiteboardId: string | null;
  readonly lastSyncedAt: string | null;
  readonly busy: boolean;
  readonly onHighlightStickies: (stickyIds: readonly string[]) => void;
  readonly onRunAiCoCreate: (
    mode: CIB.AiCoCreateMode,
    promptFocus?: string,
  ) => void;
  readonly onLogRollbackReceipt?: (seconds: number, terminalNote: string) => void;
  readonly onSyncWhiteboard: () => void;
  readonly onRevokeConsultants: () => void;
}

export function ConsultingDecisionCopilot(props: ConsultingDecisionCopilotProps) {
  const {
    isZh,
    template,
    summary,
    pickedStickyIds,
    consultantRevoked,
    rookieBlindMode = false,
    linkedWhiteboardId,
    lastSyncedAt,
    busy,
  } = props;

  const [promptFocus, setPromptFocus] = React.useState<string>("");
  const [showFocusInput, setShowFocusInput] = React.useState<boolean>(false);
  const [rollbackSecondsText, setRollbackSecondsText] =
    React.useState<string>("210");
  const [rollbackTerminalNote, setRollbackTerminalNote] =
    React.useState<string>("");

  const parsedSeconds = Number(rollbackSecondsText);
  const hasValidSeconds =
    rollbackSecondsText.trim().length > 0 &&
    Number.isFinite(parsedSeconds) &&
    parsedSeconds > 0;
  const rollbackPassed = hasValidSeconds && parsedSeconds <= 300;

  const baselineOrTakeoverGrounded = template.aiPermitted
    ? summary.hasNonAiBaseline
    : summary.completedOutputSlots > 0 || summary.hasNonAiBaseline;

  const antiTheaterGrounded =
    baselineOrTakeoverGrounded &&
    summary.orphanOutputCount === 0 &&
    summary.openConflictCount === 0;

  const verdictMeta =
    summary.readinessVerdict === "go"
      ? {
          label: isZh ? "本步已就绪" : "Ready",
          tone: "success" as const,
        }
      : summary.readinessVerdict === "return_for_evidence"
        ? {
            label: isZh ? "待补依据或解顾虑" : "Needs Attention",
            tone: "danger" as const,
          }
        : {
            label: isZh ? "进行中" : "In Progress",
            tone: "attention" as const,
          };

  return (
    <aside className="flex flex-col gap-4">
      <Card
        data-testid="board-decision-copilot"
        className="flex flex-col gap-4 rounded-container border-border bg-card p-5 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3 className="text-14 font-semibold text-card-foreground">
              {isZh ? "AI 共创与进度指引" : "AI Assistant & Guide"}
            </h3>
          </div>
          <Badge data-testid="board-readiness-verdict" tone={verdictMeta.tone}>
            {verdictMeta.label}
          </Badge>
        </div>

        {!template.aiPermitted ? (
          <div
            data-testid="zero-ai-gate-banner"
            className="flex items-start gap-2.5 rounded-card border border-border bg-muted p-3.5 text-12 text-card-foreground"
          >
            <Lock
              className="mt-0.5 h-4 w-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div className="flex flex-col gap-1">
              <p className="font-semibold">
                {isZh
                  ? "纯人工接管验证（已关闭 AI 辅助）"
                  : "Client Solo Verification (AI Paused)"}
              </p>
              <p className="text-muted-foreground">
                {isZh
                  ? "最后一步需由客户团队在不依赖 AI 提示和外部顾问的情况下独立完成操练。"
                  : "AI drafting is turned off in Step 6 so client staff verify true operational independence."}
              </p>
            </div>
          </div>
        ) : rookieBlindMode ? (
          <div
            data-testid="rookie-ai-paused-notice"
            className="flex items-start gap-2.5 rounded-card border border-border bg-muted p-3.5 text-12 text-muted-foreground"
          >
            <EyeOff
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <p>
              {isZh
                ? "新人盲演中：已暂时隐藏 AI 起草与参考提示，方便检验一线人员能否独立识别问题。"
                : "Blind Rehearsal Active: AI drafting and hints are hidden to test frontline judgment."}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <Button
              type="button"
              size="sm"
              variant="ai"
              disabled={busy}
              data-testid="ai-btn-draft-outputs"
              onClick={() =>
                props.onRunAiCoCreate(
                  "draft_standardized_outputs",
                  promptFocus.trim() || undefined,
                )
              }
              className="h-9 w-full justify-center gap-2 text-13"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>
                {pickedStickyIds.length > 0
                  ? isZh
                    ? `基于选中的 ${pickedStickyIds.length} 张贴起草结论`
                    : `Draft Conclusions from ${pickedStickyIds.length} Stickies`
                  : isZh
                    ? "AI 一键起草本步结论草稿"
                    : "AI Draft Step Conclusions"}
              </span>
            </Button>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                data-testid="ai-btn-detect-conflicts"
                onClick={() =>
                  props.onRunAiCoCreate(
                    "detect_conflicts_and_gaps",
                    promptFocus.trim() || undefined,
                  )
                }
                className="h-8 justify-center gap-1.5 text-12"
              >
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isZh ? "排查冲突盲区" : "Spot Conflicts"}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                data-testid="ai-btn-counterexample"
                onClick={() =>
                  props.onRunAiCoCreate(
                    "challenge_with_counterexample",
                    promptFocus.trim() || undefined,
                  )
                }
                className="h-8 justify-center gap-1.5 text-12"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isZh ? "提反例与非 AI 做法" : "Counterexample"}</span>
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowFocusInput((v) => !v)}
                className="h-6 self-start px-1.5 text-11 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
              >
                {showFocusInput ? (
                  <ChevronUp className="mr-1 h-3 w-3" aria-hidden="true" />
                ) : (
                  <ChevronDown className="mr-1 h-3 w-3" aria-hidden="true" />
                )}
                {isZh ? "指定 AI 关注方向（可选）" : "Add AI Focus Prompt (Optional)"}
              </Button>

              {showFocusInput && (
                <Input
                  id="ai-cocreate-focus"
                  aria-label={isZh ? "指定 AI 关注方向" : "AI focus instruction"}
                  value={promptFocus}
                  onChange={(e) => setPromptFocus(e.target.value)}
                  placeholder={
                    isZh
                      ? "例如：重点检查夜班替补接手流程"
                      : "e.g. Check night-shift handoff"
                  }
                  className="h-8 text-12"
                />
              )}
            </div>
          </div>
        )}

        <div
          data-testid="anti-ai-theater-card"
          className="flex flex-col gap-2.5 border-t border-border pt-3.5 text-12"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-card-foreground">
              {isZh ? "本步健康度清单" : "Step Readiness Checklist"}
            </span>
            <span className="text-11 text-muted-foreground">
              {antiTheaterGrounded
                ? isZh
                  ? "全部达标"
                  : "All Clear"
                : isZh
                  ? "待完善"
                  : "Pending"}
            </span>
          </div>

          <ul className="flex flex-col gap-2 text-muted-foreground">
            <li className="flex items-center justify-between gap-2">
              <span>
                {template.aiPermitted
                  ? isZh
                    ? "已对比简单的非 AI 做法"
                    : "Compared simple non-AI baseline"
                  : isZh
                    ? "客户独立操练与资产已核实"
                    : "Client solo drill & assets verified"}
              </span>
              <Badge tone={baselineOrTakeoverGrounded ? "success" : "outline"}>
                {baselineOrTakeoverGrounded
                  ? isZh
                    ? "已就绪"
                    : "Done"
                  : isZh
                    ? "待补"
                    : "To Do"}
              </Badge>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>
                {isZh
                  ? "结论均有现场事实支撑"
                  : "Conclusions backed by field facts"}
              </span>
              <Badge
                tone={summary.orphanOutputCount === 0 ? "success" : "danger"}
              >
                {summary.orphanOutputCount === 0
                  ? isZh
                    ? "已就绪"
                    : "Done"
                  : isZh
                    ? `缺 ${summary.orphanOutputCount} 处`
                    : `${summary.orphanOutputCount} Missing`}
              </Badge>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>
                {isZh
                  ? "团队顾虑与冲突已回应"
                  : "Team concerns addressed"}
              </span>
              <Badge
                tone={summary.openConflictCount === 0 ? "success" : "danger"}
              >
                {summary.openConflictCount === 0
                  ? isZh
                    ? "已就绪"
                    : "Done"
                  : isZh
                    ? `待解 ${summary.openConflictCount} 处`
                    : `${summary.openConflictCount} Open`}
              </Badge>
            </li>
          </ul>
        </div>

        {summary.signals.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            {summary.signals.map((sig) => (
              <div
                key={sig.id}
                data-testid={`decision-signal-${sig.category}`}
                className="flex items-start justify-between gap-2 rounded-card bg-muted p-3 text-12"
              >
                <div className="flex items-start gap-2">
                  {sig.severity === "blocker" ? (
                    <ShieldAlert
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive"
                      aria-hidden="true"
                    />
                  ) : sig.severity === "warning" ? (
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success"
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-card-foreground">
                    {isZh ? sig.title.zh : sig.title.en}
                  </span>
                </div>
                {!rookieBlindMode && sig.relatedStickyIds.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      props.onHighlightStickies(sig.relatedStickyIds)
                    }
                    className="h-6 shrink-0 px-2 text-11 transition-colors hover:bg-background"
                  >
                    {isZh ? "定位" : "Find"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {(template.templateId === "TPL-04" ||
        template.templateId === "TPL-05") && (
        <Card
          data-testid="rollback-drill-widget"
          className="flex flex-col gap-3 rounded-container border-border bg-card p-5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Timer className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-13 font-semibold text-card-foreground">
                {isZh ? "5 分钟退回纯人工实测" : "5-Min Manual Fallback Test"}
              </h3>
            </div>
            <Badge
              data-testid="rollback-drill-verdict-badge"
              tone={
                !hasValidSeconds
                  ? "neutral"
                  : rollbackPassed
                    ? "success"
                    : "danger"
              }
            >
              {!hasValidSeconds
                ? isZh
                  ? "待填写"
                  : "Pending"
                : rollbackPassed
                  ? isZh
                    ? `达标 (${parsedSeconds}s ≤ 300s)`
                    : `PASS (${parsedSeconds}s <= 300s)`
                  : isZh
                    ? `超时 (${parsedSeconds}s > 300s)`
                    : `OVER (${parsedSeconds}s > 300s)`}
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="rollback-drill-seconds" className="text-11">
                {isZh ? "恢复耗时（秒）" : "Recovery Seconds"}
              </Label>
              <Input
                id="rollback-drill-seconds"
                data-testid="rollback-drill-seconds-input"
                type="number"
                min={1}
                max={3600}
                value={rollbackSecondsText}
                onChange={(e) => setRollbackSecondsText(e.target.value)}
                className="h-8 text-12"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="rollback-drill-terminal" className="text-11">
                {isZh ? "测试设备备注" : "Device Note"}
              </Label>
              <Input
                id="rollback-drill-terminal"
                data-testid="rollback-drill-terminal-input"
                value={rollbackTerminalNote}
                onChange={(e) => setRollbackTerminalNote(e.target.value)}
                placeholder={isZh ? "如：前台备用平板" : "e.g. Backup tablet"}
                className="h-8 text-12"
              />
            </div>
          </div>

          {props.onLogRollbackReceipt && (
            <Button
              type="button"
              size="sm"
              variant={rollbackPassed ? "secondary" : "destructive"}
              disabled={busy || !hasValidSeconds}
              data-testid="rollback-drill-post-btn"
              onClick={() =>
                props.onLogRollbackReceipt?.(
                  parsedSeconds,
                  rollbackTerminalNote.trim() ||
                    (isZh ? "现场备用设备实测" : "Backup device test"),
                )
              }
              className="h-8 w-full text-12"
            >
              {isZh ? "将实测结果生成便利贴" : "Save Result as Sticky Note"}
            </Button>
          )}
        </Card>
      )}

      {!template.aiPermitted && (
        <Card
          data-testid="zero-ai-net-value-panel"
          className="flex flex-col gap-3 rounded-container border-border bg-card p-5 text-12 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-13 font-semibold text-card-foreground">
                {isZh ? "真实净收益与移交核对" : "Net Value & Handover"}
              </h3>
            </div>
            <Badge tone={consultantRevoked ? "success" : "outline"}>
              {consultantRevoked
                ? isZh
                  ? "客户已接管"
                  : "Client-Owned"
                : isZh
                  ? "交接中"
                  : "In Handover"}
            </Badge>
          </div>
          <p className="text-muted-foreground">
            {isZh
              ? "核算省下的时间时需扣除人工复核与维护耗时；若接管后返工率反弹，随时退回非 AI 简单流程。"
              : "Deduct human review and maintenance overhead from gross hours saved; revert to non-AI SOP if rework rebounds."}
          </p>
        </Card>
      )}

      <Card className="flex flex-col gap-3 rounded-container border-border bg-card p-5 shadow-sm">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          data-testid="sync-to-whiteboard-btn"
          onClick={props.onSyncWhiteboard}
          className="h-9 w-full gap-2 text-12 transition-colors hover:bg-muted"
        >
          <Presentation className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>
            {isZh ? "同步并在全屏白板续编" : "Sync to Fullscreen Whiteboard"}
          </span>
        </Button>

        {linkedWhiteboardId && (
          <div
            data-testid="whiteboard-sync-receipt"
            className="flex items-center justify-between gap-2 rounded-card bg-muted px-3 py-2 text-12"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-card-foreground">
                {linkedWhiteboardId}
              </p>
              {lastSyncedAt && (
                <p className="text-11 text-muted-foreground">
                  {new Date(lastSyncedAt).toLocaleTimeString()}
                </p>
              )}
            </div>
            <Link
              data-testid="open-fullscreen-whiteboard-link"
              href={
                linkedWhiteboardId.startsWith("guest-") ||
                linkedWhiteboardId.startsWith("local-")
                  ? `/studio/board/${encodeURIComponent(linkedWhiteboardId)}?guest=1`
                  : `/studio/board/${encodeURIComponent(linkedWhiteboardId)}`
              }
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{isZh ? "打开全屏白板" : "Open Whiteboard"}</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        )}

        {consultantRevoked ? (
          <Badge tone="success" data-testid="consultant-revoked-badge">
            {isZh
              ? "已完成交接：外部顾问写权限已收回，客户独立运营中"
              : "Handover Complete: Client Operating Solo"}
          </Badge>
        ) : (
          !template.aiPermitted && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              data-testid="revoke-consultants-btn"
              onClick={props.onRevokeConsultants}
              className="h-8 w-full gap-1.5 text-12 text-destructive transition-colors hover:bg-muted"
            >
              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isZh
                  ? "完成客户接管：收回外部顾问编辑权限"
                  : "Complete Takeover: Revoke External Access"}
              </span>
            </Button>
          )
        )}
      </Card>
    </aside>
  );
}
