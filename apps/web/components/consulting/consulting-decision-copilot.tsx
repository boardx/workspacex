"use client";

import * as React from "react";
import Link from "next/link";
import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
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
          label: isZh ? "GO · 满足本卡签认放行" : "GO · Ready to Advance",
          tone: "success" as const,
        }
      : summary.readinessVerdict === "return_for_evidence"
        ? {
            label: isZh ? "RETURN · 缺上游证据需回补" : "RETURN · Missing Evidence",
            tone: "danger" as const,
          }
        : {
            label: isZh ? "HOLD · 待解除冲突或完成签认" : "HOLD · Pending Sign-Off",
            tone: "attention" as const,
          };

  return (
    <div className="flex flex-col gap-4">
      <Card
        data-testid="board-decision-copilot"
        className="flex flex-col gap-3 border-border bg-card p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-card-foreground">
              {isZh ? "Board 视觉决策支持副驾" : "Board Visual Decision Copilot"}
            </h3>
          </div>
          <Badge data-testid="board-readiness-verdict" tone={verdictMeta.tone}>
            {verdictMeta.label}
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted p-2.5 text-xs">
          <div>
            <span className="text-muted-foreground">
              {isZh ? "标准输出签认：" : "Signed Outputs:"}
            </span>
            <p className="font-semibold text-card-foreground">
              {summary.completedOutputSlots} / {summary.totalOutputSlots}
            </p>
          </div>
          <div>
            <span className="text-muted-foreground">
              {isZh ? "输入证据贴：" : "Input Evidence:"}
            </span>
            <p className="font-semibold text-card-foreground">
              {summary.inputEvidenceCount}
            </p>
          </div>
          <div>
            <span className="text-muted-foreground">
              {isZh ? "未决冲突/异议：" : "Open Conflicts:"}
            </span>
            <p className="font-semibold text-card-foreground">
              {summary.openConflictCount}
            </p>
          </div>
          <div>
            <span className="text-muted-foreground">
              {isZh ? "非 AI 对照基线：" : "Non-AI Baseline:"}
            </span>
            <p className="font-semibold text-card-foreground">
              {summary.hasNonAiBaseline
                ? isZh
                  ? "已具备"
                  : "Present"
                : isZh
                  ? "待补充"
                  : "Missing"}
            </p>
          </div>
        </div>

        {!rookieBlindMode && (
          <div className="rounded-lg border border-border bg-muted p-2.5 text-xs text-card-foreground">
            <span className="font-semibold">
              {isZh ? "下一步最优决策动作：" : "Next Best Decision: "}
            </span>
            <span>
              {isZh
                ? summary.nextRecommendation.zh
                : summary.nextRecommendation.en}
            </span>
          </div>
        )}

        <div
          data-testid="anti-ai-theater-card"
          className="flex flex-col gap-2 rounded-lg border border-border bg-muted p-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-card-foreground">
              {isZh
                ? "第一性原理 · 反伪 AI 作秀三问自检镜"
                : "Anti-AI-Theater 3-Point First-Principles Check"}
            </span>
            <Badge tone={antiTheaterGrounded ? "success" : "warning"}>
              {antiTheaterGrounded
                ? isZh
                  ? "真实价值闭环"
                  : "Grounded"
                : isZh
                  ? "存在伪创新风险"
                  : "Theater Risk"}
            </Badge>
          </div>
          <ul className="flex flex-col gap-1.5 text-muted-foreground">
            <li className="flex items-center justify-between gap-2">
              <span>
                {template.aiPermitted
                  ? isZh
                    ? "① 已对照零成本非 AI 简化基线"
                    : "1. Zero-LLM Non-AI baseline compared"
                  : isZh
                    ? "① 客户名下资产与零提示盲演回执已验真"
                    : "1. Client-owned asset & blind receipt verified"}
              </span>
              <Badge tone={baselineOrTakeoverGrounded ? "success" : "attention"}>
                {baselineOrTakeoverGrounded
                  ? isZh
                    ? "通过"
                    : "Pass"
                  : isZh
                    ? "缺失"
                    : "Missing"}
              </Badge>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>
                {isZh
                  ? "② 标准输出皆有现场证据支撑（零孤证）"
                  : "2. Zero unverified orphan outputs"}
              </span>
              <Badge tone={summary.orphanOutputCount === 0 ? "success" : "danger"}>
                {summary.orphanOutputCount === 0
                  ? isZh
                    ? "通过"
                    : "Pass"
                  : `${summary.orphanOutputCount}`}
              </Badge>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>
                {isZh
                  ? "③ 未强推带未决异议/冲突的高票方案"
                  : "3. Zero unresolved conflicts steamrolled"}
              </span>
              <Badge tone={summary.openConflictCount === 0 ? "success" : "danger"}>
                {summary.openConflictCount === 0
                  ? isZh
                    ? "通过"
                    : "Pass"
                  : `${summary.openConflictCount}`}
              </Badge>
            </li>
          </ul>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {isZh
              ? `Board 空间拓扑诊断信号（${summary.signals.length}）`
              : `Spatial Topology Signals (${summary.signals.length})`}
          </span>
          {summary.signals.map((sig) => (
            <div
              key={sig.id}
              data-testid={`decision-signal-${sig.category}`}
              className="flex flex-col gap-1 rounded-lg border border-border bg-background p-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 font-medium text-card-foreground">
                  {sig.severity === "blocker" ? (
                    <ShieldAlert
                      className="h-3.5 w-3.5 shrink-0 text-destructive"
                      aria-hidden="true"
                    />
                  ) : sig.severity === "warning" ? (
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      className="h-3.5 w-3.5 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                  )}
                  <span>{isZh ? sig.title.zh : sig.title.en}</span>
                </div>
                {!rookieBlindMode && sig.relatedStickyIds.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => props.onHighlightStickies(sig.relatedStickyIds)}
                    className="h-6 px-2 text-xs transition-colors hover:bg-muted"
                  >
                    {isZh ? "定位便利贴" : "Locate"}
                  </Button>
                )}
              </div>
              <p className="text-muted-foreground">
                {isZh ? sig.detail.zh : sig.detail.en}
              </p>
            </div>
          ))}
        </div>
      </Card>

      {(template.templateId === "TPL-04" || template.templateId === "TPL-05") && (
        <Card
          data-testid="rollback-drill-widget"
          className="flex flex-col gap-3 border-border bg-card p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Timer className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-card-foreground">
                {isZh
                  ? "≤5 分钟切回纯手工演练计时器"
                  : "<=5-Min Manual Rollback Drill Timer"}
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
                  ? "待计时"
                  : "Pending"
                : rollbackPassed
                  ? isZh
                    ? `达标 (${parsedSeconds}s ≤ 300s)`
                    : `PASS (${parsedSeconds}s <= 300s)`
                  : isZh
                    ? `超标阻断 (${parsedSeconds}s > 300s)`
                    : `FAIL (${parsedSeconds}s > 300s)`}
            </Badge>
          </div>

          <p className="text-xs text-muted-foreground">
            {isZh
              ? "以现场最慢一台备用终端清缓存、断开 AI 并恢复纸质/静态速查表完成一单为准计时。"
              : "Time recovery on the slowest backup terminal clearing cache and completing 1 manual case without AI."}
          </p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="rollback-drill-seconds" className="text-xs">
                {isZh ? "实测恢复秒数 (红线 300s)" : "Measured Seconds (Max 300s)"}
              </Label>
              <Input
                id="rollback-drill-seconds"
                data-testid="rollback-drill-seconds-input"
                type="number"
                min={1}
                max={3600}
                value={rollbackSecondsText}
                onChange={(e) => setRollbackSecondsText(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="rollback-drill-terminal" className="text-xs">
                {isZh ? "演练终端与班次备注" : "Terminal & Shift Note"}
              </Label>
              <Input
                id="rollback-drill-terminal"
                data-testid="rollback-drill-terminal-input"
                value={rollbackTerminalNote}
                onChange={(e) => setRollbackTerminalNote(e.target.value)}
                placeholder={
                  isZh ? "例如：前台 2 号备用平板·夜班" : "Backup tablet #2"
                }
                className="h-8 text-xs"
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
                    (isZh ? "最慢备用终端现场实测" : "Slowest backup terminal drill"),
                )
              }
              className="w-full text-xs"
            >
              {rollbackPassed
                ? isZh
                  ? "一键生成达标回退演练回执贴上墙"
                  : "Log Passing Rollback Receipt Sticky to Board"
                : isZh
                  ? "超标！一键生成回退超时阻断冲突贴上墙"
                  : "Log Breach as Blocking Conflict Sticky"}
            </Button>
          )}
        </Card>
      )}

      {!template.aiPermitted && (
        <Card
          data-testid="zero-ai-net-value-panel"
          className="flex flex-col gap-2.5 border-border bg-card p-4 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-card-foreground">
                {isZh
                  ? "麦肯锡净价值账本 · 释放容量 vs 现金账"
                  : "Zero-AI Takeover & Net Cash ROI Ledger"}
              </h3>
            </div>
            <Badge tone={consultantRevoked ? "success" : "attention"}>
              {consultantRevoked
                ? isZh
                  ? "客户已独立掌权"
                  : "Client-Owned"
                : isZh
                  ? "待撤销外援写权限"
                  : "Vendor Access Active"}
            </Badge>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-muted p-2.5">
              <span className="font-semibold text-card-foreground">
                {isZh ? "释放运营容量（工时账）" : "Released Shift Capacity"}
              </span>
              <p className="mt-1 text-muted-foreground">
                {isZh
                  ? "必须扣除人工双轨复核、盲题抽检与异常兜底耗时，严禁把理论省时直接等同于现金。"
                  : "Deduct human review, blind spot-checks, and exception handling overhead from gross time saved."}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted p-2.5">
              <span className="font-semibold text-card-foreground">
                {isZh ? "D+30 / D+90 退化熔断线" : "D+30 / D+90 Sunset Breaker"}
              </span>
              <p className="mt-1 text-muted-foreground">
                {isZh
                  ? "若接管后越权承诺 > 0 或返工率回升突破阈值，立即退回非 AI 静态流程并冻结扩面。"
                  : "If post-takeover error rate or rework breaches threshold at D+30/D+90, revert to non-AI baseline immediately."}
              </p>
            </div>
          </div>
        </Card>
      )}

      <Card className="flex flex-col gap-3 border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-card-foreground">
              {isZh ? "便利贴 × AI 共创助手" : "Sticky-Note AI Co-Creator"}
            </h3>
          </div>
          <Badge tone="outline">
            {isZh
              ? `已拾取 ${pickedStickyIds.length} 张`
              : `${pickedStickyIds.length} Picked`}
          </Badge>
        </div>

        {!template.aiPermitted ? (
          <div
            data-testid="zero-ai-gate-banner"
            className="flex items-start gap-2 rounded-lg border border-destructive bg-muted p-3 text-xs text-destructive"
          >
            <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {isZh
                  ? "零 AI 硬门禁已开启（无外援盲演与客户接管）"
                  : "Zero-AI Hard Gate Active (Unassisted Blind Takeover)"}
              </p>
              <p className="mt-0.5">
                {isZh
                  ? "本模板要求关闭模型生成与顾问提示，由客户正岗与替补独立贴卡演练。"
                  : "AI synthesis is disabled in TPL-06 so client staff prove true operational independence."}
              </p>
            </div>
          </div>
        ) : rookieBlindMode ? (
          <div
            data-testid="rookie-ai-paused-notice"
            className="flex items-start gap-2 rounded-lg border border-border bg-muted p-3 text-xs text-muted-foreground"
          >
            <EyeOff
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <p>
              {isZh
                ? "新人反向盲演进行中：AI 辅助起草与顾问剧透已暂时遮蔽，请由一线替补独立辨识可疑提案。"
                : "Rookie Blind Rehearsal Active: AI drafting and consultant spoilers are paused so frontline staff verify proposals independently."}
            </p>
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {isZh
                ? "在左侧 Board 勾选 1 张以上输入证据贴，AI 将结合当前 Board 冲突与空缺输出槽生成可追溯候选贴。"
                : "Pick 1+ stickies on the Board to generate traceable AI candidate stickies."}
            </p>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-cocreate-focus" className="text-xs">
                {isZh ? "可选追问焦点" : "Optional Co-Creation Focus"}
              </Label>
              <Input
                id="ai-cocreate-focus"
                value={promptFocus}
                onChange={(e) => setPromptFocus(e.target.value)}
                placeholder={
                  isZh
                    ? "例如：重点核查值班经理离岗时的替补回告"
                    : "Focus instruction"
                }
                className="h-8 text-xs"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                size="sm"
                variant="ai"
                disabled={busy || pickedStickyIds.length === 0}
                data-testid="ai-btn-draft-outputs"
                onClick={() =>
                  props.onRunAiCoCreate(
                    "draft_standardized_outputs",
                    promptFocus.trim() || undefined,
                  )
                }
                className="justify-start gap-2 text-xs"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {isZh
                  ? "用已拾取贴起草标准化输出贴"
                  : "Draft Standardized Output Stickies"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || pickedStickyIds.length === 0}
                data-testid="ai-btn-detect-conflicts"
                onClick={() =>
                  props.onRunAiCoCreate(
                    "detect_conflicts_and_gaps",
                    promptFocus.trim() || undefined,
                  )
                }
                className="justify-start gap-2 text-xs"
              >
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                {isZh
                  ? "诊断规则 vs 现场冲突与团队盲区贴"
                  : "Detect Rule vs Reality Conflict Stickies"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || pickedStickyIds.length === 0}
                data-testid="ai-btn-counterexample"
                onClick={() =>
                  props.onRunAiCoCreate(
                    "challenge_with_counterexample",
                    promptFocus.trim() || undefined,
                  )
                }
                className="justify-start gap-2 text-xs"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                {isZh
                  ? "生成极端反例与非 AI 低成本基线贴"
                  : "Challenge with Counterexample & Non-AI Baseline"}
              </Button>
            </div>
          </>
        )}
      </Card>

      <Card className="flex flex-col gap-3 border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <Presentation className="h-4 w-4 text-primary" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-card-foreground">
            {isZh
              ? "可视化同步至白板 & 接管撤权"
              : "Whiteboard Sync & Client Takeover"}
          </h3>
        </div>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          data-testid="sync-to-whiteboard-btn"
          onClick={props.onSyncWhiteboard}
          className="w-full gap-2 text-xs"
        >
          <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
          {isZh
            ? "一键投射当前便利贴与连线到产品白板"
            : "Project Stickies & Links to Whiteboard"}
        </Button>

        {linkedWhiteboardId && (
          <div
            data-testid="whiteboard-sync-receipt"
            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted p-2.5 text-xs"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-card-foreground">
                {isZh ? "已关联白板：" : "Synced Board: "}
                {linkedWhiteboardId}
              </p>
              {lastSyncedAt && (
                <p className="text-muted-foreground">
                  {new Date(lastSyncedAt).toLocaleTimeString()}
                </p>
              )}
            </div>
            <Link
              href="/studio/board"
              className="inline-flex shrink-0 items-center gap-1 rounded font-medium text-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{isZh ? "打开白板" : "Open Board"}</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        )}

        <div className="border-t border-border pt-2">
          {consultantRevoked ? (
            <Badge tone="danger" data-testid="consultant-revoked-badge">
              {isZh
                ? "已撤权接管：外部顾问/FDE 写权限已冻结，客户独立运营中"
                : "Consultants Revoked: Client Operating Independently"}
            </Badge>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              data-testid="revoke-consultants-btn"
              onClick={props.onRevokeConsultants}
              className="w-full gap-2 text-xs text-destructive"
            >
              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
              {isZh
                ? "阶段 09 客户接管：一键撤销外部顾问与 FDE 写权限"
                : "Stage 09 Takeover: Revoke External Consultant Access"}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
