"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  RotateCcw,
  Timer,
} from "lucide-react";
import {
  PROJECT_BRAIN_ERROR_MESSAGES,
  canResolveBlockingObjection,
  resolveBilingualText,
  type ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import { ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type {
  BrainActorContext,
  LocalBlindTakeoverState,
  LocalControlledReleaseState,
  LocalValueLedgerState,
} from "@/lib/live-project-brain";

export interface DecisionsViewProps {
  readonly snapshot: ProjectBrainReadModel;
  readonly actor: BrainActorContext;
  readonly isEn: boolean;
  readonly releaseState: LocalControlledReleaseState;
  readonly handoverState: LocalBlindTakeoverState;
  readonly valueLedger: LocalValueLedgerState;
  readonly onRespondObjection: (objectionId: string, response: string) => void;
  readonly onResolveObjection: (objectionId: string, summary: string) => void;
  readonly onExecuteRelease: (businessSigner: string, itSigner: string) => Promise<void>;
  readonly onRecordRollbackDrill: (elapsedSeconds: number) => void;
  readonly onUpdateBlindTakeover: (patch: {
    hintsProvided?: number;
    routinePassedCount?: number;
    exceptionPassedCount?: number;
  }) => void;
  readonly onCompleteHandover: (businessSigner: string, itSigner: string) => Promise<void>;
}

export function BrainDecisionsView({
  snapshot,
  actor,
  isEn,
  releaseState,
  handoverState,
  valueLedger,
  onRespondObjection,
  onResolveObjection,
  onExecuteRelease,
  onRecordRollbackDrill,
  onUpdateBlindTakeover,
  onCompleteHandover,
}: DecisionsViewProps) {
  const locale = isEn ? "en" : "zh-CN";
  const [businessSigner, setBusinessSigner] = React.useState("user-sponsor-chen");
  const [itSigner, setItSigner] = React.useState("user-it-zhao");
  const [rollbackInputSec, setRollbackInputSec] = React.useState(180);
  const [releaseError, setReleaseError] = React.useState<string | null>(null);
  const [handoverError, setHandoverError] = React.useState<string | null>(null);

  const blindTakeoverReady =
    handoverState.hintsProvided === 0 &&
    handoverState.routinePassedCount >= 3 &&
    handoverState.exceptionPassedCount >= 3;

  const netWeeklyHours =
    valueLedger.grossSavedHours -
    valueLedger.reviewDeductionHours -
    valueLedger.exceptionDeductionHours -
    valueLedger.maintenanceDeductionHours;

  async function handleReleaseClick() {
    setReleaseError(null);
    try {
      await onExecuteRelease(businessSigner, itSigner);
    } catch (err) {
      if (err instanceof ApiError && err.reasonCode) {
        const msg =
          err.reasonCode in PROJECT_BRAIN_ERROR_MESSAGES
            ? resolveBilingualText(
                PROJECT_BRAIN_ERROR_MESSAGES[err.reasonCode as keyof typeof PROJECT_BRAIN_ERROR_MESSAGES],
                locale,
              )
            : err.message;
        setReleaseError(`${err.reasonCode}: ${msg}`);
      } else {
        setReleaseError(err instanceof Error ? err.message : "Release blocked");
      }
    }
  }

  async function handleHandoverClick() {
    setHandoverError(null);
    try {
      await onCompleteHandover(businessSigner, itSigner);
    } catch (err) {
      if (err instanceof ApiError && err.reasonCode) {
        const msg =
          err.reasonCode in PROJECT_BRAIN_ERROR_MESSAGES
            ? resolveBilingualText(
                PROJECT_BRAIN_ERROR_MESSAGES[err.reasonCode as keyof typeof PROJECT_BRAIN_ERROR_MESSAGES],
                locale,
              )
            : err.message;
        setHandoverError(`${err.reasonCode}: ${msg}`);
      } else {
        setHandoverError(err instanceof Error ? err.message : "Handover blocked");
      }
    }
  }

  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-6 text-card-foreground"
      data-testid="brain-view-decisions"
    >
      {/* 1. Non-Self-Dismissible Blocking Objections Queue */}
      <Card className="flex flex-col gap-3 p-5" data-testid="decisions-objections-queue">
        <h2 className="text-16 font-semibold">
          {isEn
            ? `Blocking Objections Governance Queue (${snapshot.blockingObjections.length})`
            : `阻塞异议治理队列（共 ${snapshot.blockingObjections.length} 条，严禁主责人自撤）`}
        </h2>
        {snapshot.blockingObjections.length === 0 ? (
          <p className="text-12 text-muted-foreground">
            {isEn ? "Zero open blocking objections." : "当前无挂起的阻塞异议。"}
          </p>
        ) : (
          <div className="space-y-2">
            {snapshot.blockingObjections.map((obj) => {
              const check = canResolveBlockingObjection({
                objection: obj,
                actorUserId: actor.userId,
                actorRole: actor.role,
              });
              return (
                <div
                  key={obj.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-background p-3 text-12"
                >
                  <div>
                    <strong className="font-mono">
                      [{obj.status}] {obj.targetKind}:{obj.targetId}
                    </strong>{" "}
                    — {obj.reason}
                    <p className="text-11 text-muted-foreground">
                      {isEn
                        ? `Raised by: ${obj.raisedByUserId} · Owner: ${obj.ownerUserId}`
                        : `提出人：${obj.raisedByUserId} · 主责人：${obj.ownerUserId}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {obj.status === "open" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          onRespondObjection(
                            obj.id,
                            isEn ? "Mitigation attached with dual citation." : "已附双证据修正回执。",
                          )
                        }
                      >
                        {isEn ? "Owner Respond" : "主责回应"}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={!check.allowed}
                      onClick={() =>
                        onResolveObjection(
                          obj.id,
                          isEn ? "Confirmed resolved by raiser." : "经异议提出人复核确认解除。",
                        )
                      }
                    >
                      {isEn ? "Resolve" : "解除异议"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 2. Dual-Signed Digest-Matched Controlled Release & <=300s Terminal Rollback (AT-13, AT-14) */}
      <Card className="flex flex-col gap-4 p-5" data-testid="decisions-controlled-release">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-16 font-semibold">
              {isEn
                ? "Dual-Signed Controlled Release & <= 300s (5-Min) Terminal Rollback Drill (AT-13, AT-14)"
                : "双签摘要锁定受控放行与 <= 300 秒（5 分钟）终端一键回滚演练 (AT-13, AT-14)"}
            </h3>
            <p className="font-mono text-11 text-muted-foreground">
              SHA-256 Digest: {releaseState.packetDigest}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-control border border-border bg-muted px-2.5 py-1 text-11 font-semibold">
            <Lock aria-hidden className="h-3.5 w-3.5 text-primary" />
            {isEn ? "0-AI Release Signoff Gate" : "0-AI 纯自然人双签门禁"}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-12">
            <span className="text-muted-foreground">{isEn ? "Business Lead Signer" : "业务负责人签署账号"}</span>
            <Input
              value={businessSigner}
              onChange={(e) => setBusinessSigner(e.target.value)}
              data-testid="decisions-business-signer"
            />
          </label>
          <label className="flex flex-col gap-1 text-12">
            <span className="text-muted-foreground">{isEn ? "IT & Data Owner Signer" : "客户 IT 负责人签署账号"}</span>
            <Input
              value={itSigner}
              onChange={(e) => setItSigner(e.target.value)}
              data-testid="decisions-it-signer"
            />
          </label>
          <div className="flex items-end">
            <Button
              type="button"
              size="sm"
              variant="primary"
              data-testid="decisions-execute-release-btn"
              onClick={() => void handleReleaseClick()}
              className="w-full"
            >
              {releaseState.executedAt
                ? isEn
                  ? "Controlled Release Executed"
                  : "受控放行已双签生效"
                : isEn
                  ? "Dual-Sign & Execute Release"
                  : "双签并执行首波受控放行"}
            </Button>
          </div>
        </div>

        {releaseError && (
          <p role="alert" data-testid="decisions-release-error" className="text-12 text-destructive">
            {releaseError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-background p-3 text-12">
          <div className="flex items-center gap-2">
            <Timer aria-hidden className="h-4 w-4 text-primary" />
            <span>
              {isEn
                ? "Terminal & Tablet Kill-Switch Rollback Drill (SLA <= 300s):"
                : "主工位与副手移动平板回滚切回手工表实测（硬上限 <= 300 秒）："}
            </span>
            {releaseState.rollbackElapsedSeconds !== null && (
              <strong
                data-testid="decisions-rollback-verdict"
                className={releaseState.rollbackPassedWithinSla ? "text-success" : "text-destructive"}
              >
                {releaseState.rollbackElapsedSeconds}s{" "}
                {releaseState.rollbackPassedWithinSla ? "(PASS <= 300s)" : "(BREACH > 300s)"}
              </strong>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={10}
              max={900}
              value={rollbackInputSec}
              onChange={(e) => setRollbackInputSec(Number(e.target.value) || 180)}
              data-testid="decisions-rollback-seconds-input"
              className="h-8 w-24"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="decisions-rollback-drill-btn"
              onClick={() => onRecordRollbackDrill(rollbackInputSec)}
            >
              <RotateCcw aria-hidden className="h-3.5 w-3.5" />
              {isEn ? "Verify Rollback SLA" : "记录回滚演练秒数"}
            </Button>
          </div>
        </div>
      </Card>

      {/* 3. Zero-Hint 3/3 + 3/3 Blind Takeover Drill (09.2 / 09.3, AT-15) */}
      <Card className="flex flex-col gap-4 p-5" data-testid="decisions-blind-takeover">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-16 font-semibold">
              {isEn
                ? "Zero-Hint 3/3 + 3/3 Blind Takeover Drill (09.2 / 09.3 Human-Only Gate, AT-15)"
                : "零提示 3/3 常态 + 3/3 异常回滚纯人工盲演接管门禁 (09.2 / 09.3, AT-15)"}
            </h3>
            <p className="text-12 text-muted-foreground">
              {isEn
                ? "Requires hintsProvided === 0, 3/3 routine tasks passed, and 3/3 exception/rollback drills passed by client operators."
                : "硬性要求顾问提示次数 = 0（任一提示整轮作废换新盲题），且主岗 3/3 常态题 + 备岗 3/3 异常回滚题全部独立通过。"}
            </p>
          </div>
          <span className="rounded-control border border-destructive bg-muted px-2.5 py-1 font-mono text-11 font-semibold text-destructive">
            09.2 / 09.3 ZERO-AI
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-card border border-border bg-background p-3 text-12">
            <span className="text-11 text-muted-foreground">{isEn ? "Consultant Hints Given" : "顾问提示次数（须为 0）"}</span>
            <div className="mt-1 flex items-center justify-between">
              <strong
                data-testid="blind-takeover-hints"
                className={`font-mono text-18 ${handoverState.hintsProvided === 0 ? "text-success" : "text-destructive"}`}
              >
                {handoverState.hintsProvided}
              </strong>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="blind-takeover-add-hint-btn"
                  onClick={() => onUpdateBlindTakeover({ hintsProvided: handoverState.hintsProvided + 1 })}
                >
                  +1 Hint
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-testid="blind-takeover-reset-fresh-btn"
                  onClick={() =>
                    onUpdateBlindTakeover({ hintsProvided: 0, routinePassedCount: 0, exceptionPassedCount: 0 })
                  }
                >
                  {isEn ? "Draw 6 Fresh" : "换 6 道新盲题"}
                </Button>
              </div>
            </div>
          </div>

          <div className="rounded-card border border-border bg-background p-3 text-12">
            <span className="text-11 text-muted-foreground">{isEn ? "Routine Blind Tasks (3/3)" : "主岗常态盲题通过数 (3/3)"}</span>
            <div className="mt-1 flex items-center justify-between">
              <strong data-testid="blind-takeover-routine" className="font-mono text-18">
                {handoverState.routinePassedCount} / 3
              </strong>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="blind-takeover-pass-routine-btn"
                onClick={() =>
                  onUpdateBlindTakeover({
                    routinePassedCount: Math.min(3, handoverState.routinePassedCount + 1),
                  })
                }
              >
                {isEn ? "+1 Pass" : "+1 通过"}
              </Button>
            </div>
          </div>

          <div className="rounded-card border border-border bg-background p-3 text-12">
            <span className="text-11 text-muted-foreground">
              {isEn ? "Exception & Rollback Drills (3/3)" : "备岗冲突与回滚盲题 (3/3)"}
            </span>
            <div className="mt-1 flex items-center justify-between">
              <strong data-testid="blind-takeover-exception" className="font-mono text-18">
                {handoverState.exceptionPassedCount} / 3
              </strong>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="blind-takeover-pass-exception-btn"
                onClick={() =>
                  onUpdateBlindTakeover({
                    exceptionPassedCount: Math.min(3, handoverState.exceptionPassedCount + 1),
                  })
                }
              >
                {isEn ? "+1 Pass" : "+1 通过"}
              </Button>
            </div>
          </div>
        </div>

        {handoverState.hintsProvided > 0 && (
          <div
            role="alert"
            data-testid="blind-takeover-hint-violation"
            className="flex items-center gap-2 rounded-card border border-destructive bg-muted p-3 text-12 text-destructive"
          >
            <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" />
            <span>
              {isEn
                ? "BLIND_DRILL_INCOMPLETE: Consultant gave a hint! Current blind set is invalidated — click 'Draw 6 Fresh' to retest cold."
                : "BLIND_DRILL_INCOMPLETE：现场出现顾问提示！本套盲题已作废，必须点击「换 6 道新盲题」重新零提示盲测。"}
            </span>
          </div>
        )}

        {handoverError && (
          <p role="alert" data-testid="decisions-handover-error" className="text-12 text-destructive">
            {handoverError}
          </p>
        )}

        <div className="flex items-center justify-between">
          <span className="text-12 text-muted-foreground">
            {handoverState.completedAt
              ? isEn
                ? `Handover completed at ${handoverState.completedAt} (consultant privileges revoked)`
                : `客户独立接管已于 ${handoverState.completedAt} 完成双签（顾问日常权限已清退）`
              : isEn
                ? `Gate status: ${blindTakeoverReady ? "READY FOR DUAL SIGNOFF" : "LOCKED (requires 0 hints + 3/3 + 3/3)"}`
                : `门禁状态：${blindTakeoverReady ? "已满足 0 提示 3/3+3/3，可双签移交" : "未达标（需 0 提示且 3/3 + 3/3 全过）"}`}
          </span>

          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={!blindTakeoverReady || Boolean(handoverState.completedAt)}
            data-testid="decisions-complete-handover-btn"
            onClick={() => void handleHandoverClick()}
          >
            <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
            {handoverState.completedAt
              ? isEn
                ? "Client Takeover Completed"
                : "已完成客户独立接管"
              : isEn
                ? "Complete Dual-Signed Client Handover"
                : "签署完成客户独立接管 (09.3)"}
          </Button>
        </div>
      </Card>

      {/* 4. D+7 / D+30 / D+90 Value Ledger (10.2 / 10.3) */}
      <Card className="flex flex-col gap-3 p-5" data-testid="decisions-value-ledger">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-16 font-semibold">
              {isEn
                ? "D+7 / D+30 / D+90 Post-Handover Realized Value Ledger (10.2 / 10.3)"
                : "D+7 / D+30 / D+90 接管后实测价值对账台账 (10.2 / 10.3)"}
            </h3>
            <p className="text-11 text-muted-foreground">
              {isEn ? "Locked Denominator:" : "锁定分母算式："} {valueLedger.denominatorFormula}
            </p>
          </div>
          <span
            data-testid="value-ledger-cash-booked"
            className="rounded-control bg-muted px-2.5 py-1 font-mono text-11 font-semibold text-warning"
          >
            cashBooked: {String(valueLedger.cashBooked)} ({isEn ? "Unvouched Operational Hours" : "无财务核销凭证不入现金账"})
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          {valueLedger.checkpoints.map((cp) => (
            <div key={cp.horizon} className="rounded-card border border-border bg-background p-3 text-12">
              <span className="font-mono text-11 text-muted-foreground">{cp.horizon}</span>
              <strong className="mt-1 block font-mono text-18">
                {cp.adoptedCount} / {cp.totalCount}
              </strong>
              <span className="text-11 text-muted-foreground">{isEn ? "Verified shift adoption" : "实测班次有效采纳单"}</span>
            </div>
          ))}
          <div className="rounded-card border border-border bg-background p-3 text-12">
            <span className="text-11 text-muted-foreground">{isEn ? "Net Weekly Released Hours" : "每周净释放班次容量"}</span>
            <strong className="mt-1 block font-mono text-18 text-success" data-testid="value-ledger-net-hours">
              {netWeeklyHours} h/wk
            </strong>
            <span className="text-10 text-muted-foreground">
              {valueLedger.grossSavedHours}h - {valueLedger.reviewDeductionHours}h - {valueLedger.exceptionDeductionHours}h -{" "}
              {valueLedger.maintenanceDeductionHours}h
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
