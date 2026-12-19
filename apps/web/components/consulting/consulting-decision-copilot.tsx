"use client";

import * as React from "react";
import Link from "next/link";
import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ExternalLink,
  Lock,
  Presentation,
  ShieldAlert,
  Sparkles,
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
  readonly linkedWhiteboardId: string | null;
  readonly lastSyncedAt: string | null;
  readonly busy: boolean;
  readonly onHighlightStickies: (stickyIds: readonly string[]) => void;
  readonly onRunAiCoCreate: (
    mode: CIB.AiCoCreateMode,
    promptFocus?: string,
  ) => void;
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
    linkedWhiteboardId,
    lastSyncedAt,
    busy,
  } = props;

  const [promptFocus, setPromptFocus] = React.useState<string>("");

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

        <div className="rounded-lg border border-border bg-muted p-2.5 text-xs text-card-foreground">
          <span className="font-semibold">
            {isZh ? "下一步最优决策动作：" : "Next Best Decision: "}
          </span>
          <span>
            {isZh ? summary.nextRecommendation.zh : summary.nextRecommendation.en}
          </span>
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
                {sig.relatedStickyIds.length > 0 && (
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
                placeholder={isZh ? "例如：重点核查值班经理离岗时的替补回告" : "Focus instruction"}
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
            {isZh ? "可视化同步至白板 & 接管撤权" : "Whiteboard Sync & Client Takeover"}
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
              className="inline-flex shrink-0 items-center gap-1 font-medium text-primary transition-colors hover:underline"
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
