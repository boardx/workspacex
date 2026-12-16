"use client";

import * as React from "react";
import {
  Activity,
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  Cpu,
  Gauge,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import {
  COLLABORATION_BOUNDARY_SPECS,
  assertNaturalPersonIndependentReview,
  resolveBilingualText,
  type ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  BrainActorContext,
  LocalBrainArtifactRecord,
  LocalBrainSubmissionRecord,
  LocalValueLedgerState,
  PickedCoCreationNote,
} from "@/lib/live-project-brain";

export interface PortfolioViewProps {
  readonly snapshot: ProjectBrainReadModel;
  readonly artifacts: readonly LocalBrainArtifactRecord[];
  readonly valueLedger: LocalValueLedgerState;
  readonly isEn: boolean;
  readonly stressBenchmarkMs: number | null;
  readonly onRunStressBenchmark: () => void;
  readonly onOpenCanvas: () => void;
}

export function BrainPortfolioView({
  snapshot,
  artifacts,
  valueLedger,
  isEn,
  stressBenchmarkMs,
  onRunStressBenchmark,
  onOpenCanvas,
}: PortfolioViewProps) {
  const acceptedCount = snapshot.stepRuns.filter((s) => s.state === "accepted").length;
  const totalSteps = snapshot.stepRuns.length;
  const openObjections = snapshot.blockingObjections.filter((o) => o.status !== "resolved").length;
  const staleItems =
    snapshot.stepRuns.filter((s) => s.state === "needs_review").length +
    artifacts.filter((a) => a.needsReview).length +
    snapshot.notes.filter((n) => n.archivedAt === null && n.evidenceRefs.some((r) => r.revokedAt !== null)).length;
  const activeNotes = snapshot.notes.filter((n) => n.archivedAt === null);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-6 text-card-foreground" data-testid="brain-view-portfolio">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-18 font-semibold">
            {isEn ? "Portfolio & Engagement Governance Overview" : "组合总览与咨询治理驾驶舱"}
          </h2>
          <p className="text-12 text-muted-foreground">
            {resolveBilingualText(COLLABORATION_BOUNDARY_SPECS[snapshot.activeBoundary].label, isEn ? "en" : "zh-CN")} —{" "}
            {resolveBilingualText(COLLABORATION_BOUNDARY_SPECS[snapshot.activeBoundary].summary, isEn ? "en" : "zh-CN")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="portfolio-seed-stress-btn"
            onClick={onRunStressBenchmark}
          >
            <Gauge aria-hidden className="h-3.5 w-3.5" />
            {isEn ? "Seed 500-Note / 800-Edge Benchmark" : "注入 500 便签 / 800 连线性能基准 (AT-17)"}
          </Button>
          <Button type="button" size="sm" variant="primary" onClick={onOpenCanvas} data-testid="portfolio-open-a1-btn">
            {isEn ? "Open A1 Physical Canvas" : "进入 A1 物理画布"}
          </Button>
        </div>
      </div>

      {stressBenchmarkMs !== null && (
        <div
          role="status"
          data-testid="portfolio-stress-result"
          className="flex items-center justify-between rounded-card border border-border bg-muted px-4 py-2.5 text-12 text-card-foreground"
        >
          <span>
            {isEn
              ? `500 notes + 800 edges seeded onto A1 (1682x1188). Measured state commit: ${stressBenchmarkMs} ms.`
              : `已注入 500 张便签 + 800 条有向/冲突边至 A1 画布 (1682×1188)，实测构建耗时：${stressBenchmarkMs} ms。`}
          </span>
          <strong className="text-success">{stressBenchmarkMs < 1500 ? "PASS (< 1500ms)" : `${stressBenchmarkMs}ms`}</strong>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-12 text-muted-foreground">
            <span>{isEn ? "Verified Step Progress" : "已独立签认步骤计数"}</span>
            <CheckCircle2 aria-hidden className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-1 block text-20 font-semibold" data-testid="portfolio-step-progress">
            {acceptedCount} / {totalSteps}
          </strong>
          <p className="mt-1 text-11 text-muted-foreground">
            {isEn ? `Pack ${snapshot.industryPackCode} · rev#${snapshot.planRev}` : `方法包 ${snapshot.industryPackCode} · 计划版次 r${snapshot.planRev}`}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-12 text-muted-foreground">
            <span>{isEn ? "Open Blocking Objections" : "未解除阻塞异议"}</span>
            <AlertTriangle aria-hidden className="h-4 w-4 text-destructive" />
          </div>
          <strong className="mt-1 block text-20 font-semibold" data-testid="portfolio-open-objections">
            {openObjections}
          </strong>
          <p className="mt-1 text-11 text-muted-foreground">
            {isEn ? "Non-self-dismissible human gate" : "禁止主责人自撤的硬门禁"}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-12 text-muted-foreground">
            <span>{isEn ? "Stale needs_review Items" : "撤回待重审项 (needs_review)"}</span>
            <Clock aria-hidden className="h-4 w-4 text-warning" />
          </div>
          <strong className="mt-1 block text-20 font-semibold" data-testid="portfolio-stale-count">
            {staleItems}
          </strong>
          <p className="mt-1 text-11 text-muted-foreground">
            {isEn
              ? `${activeNotes.length} active A1 notes · ${snapshot.edges.length} edges`
              : `${activeNotes.length} 张在墙便签 · ${snapshot.edges.length} 条连线`}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-12 text-muted-foreground">
            <span>{isEn ? "Consultant Hours & AI Telemetry" : "顾问工时与模型 Token/USD 遥测"}</span>
            <Cpu aria-hidden className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-1 block text-18 font-semibold" data-testid="portfolio-telemetry">
            {valueLedger.consultantHoursSpent}h · ${(valueLedger.modelCostUsd).toFixed(2)}
          </strong>
          <p className="mt-1 text-11 text-muted-foreground">
            {valueLedger.modelTokensUsed.toLocaleString()} tokens · seq #{snapshot.latestSeq}
          </p>
        </Card>
      </div>

      <Card className="p-5">
        <h3 className="flex items-center gap-2 text-14 font-semibold">
          <Activity aria-hidden className="h-4 w-4 text-primary" />
          {isEn ? "8 Working Action Readiness Matrix" : "8 大咨询工作动作派生矩阵"}
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {snapshot.workingActions.map((wa) => (
            <div key={wa.actionKey} className="rounded-card border border-border bg-background p-3 text-12">
              <div className="flex items-center justify-between gap-1">
                <strong className="font-semibold">{resolveBilingualText(wa.title, isEn ? "en" : "zh-CN")}</strong>
                <span className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-10 text-muted-foreground">
                  {wa.status}
                </span>
              </div>
              <p className="mt-1 text-11 text-muted-foreground">
                {wa.receivedStepCodes.length} / {wa.sourceStepCodes.length} {isEn ? "accepted" : "已通过"}
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export interface MyWorkViewProps {
  readonly snapshot: ProjectBrainReadModel;
  readonly actor: BrainActorContext;
  readonly submissions: readonly LocalBrainSubmissionRecord[];
  readonly pickedNotes: readonly PickedCoCreationNote[];
  readonly isEn: boolean;
  readonly onJumpToDeliverables: () => void;
  readonly onJumpToCanvasCoCreation: () => void;
}

export function BrainMyWorkView({
  snapshot,
  actor,
  submissions,
  pickedNotes,
  isEn,
  onJumpToDeliverables,
  onJumpToCanvasCoCreation,
}: MyWorkViewProps) {
  const ownedSteps = snapshot.stepRuns.filter((s) => s.ownerUserId === actor.userId);
  const pendingSubmissions = submissions.filter((s) => s.status === "submitted");
  const openActionNotes = snapshot.notes.filter((n) => n.archivedAt === null && n.kind === "action");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-6 text-card-foreground" data-testid="brain-view-my-work">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-18 font-semibold">
            {isEn ? "My Consulting Work & Independent Review Queue" : "我的工作台与独立复核队列"}
          </h2>
          <p className="text-12 text-muted-foreground">
            {isEn
              ? `Signed in as ${actor.displayName} (${actor.userId} · naturalPersonId: ${actor.naturalPersonId})`
              : `当前执行人：${actor.displayName}（账号 ${actor.userId} · 自然人标识 ${actor.naturalPersonId}）`}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-14 font-semibold">
              <UserCheck aria-hidden className="h-4 w-4 text-primary" />
              {isEn ? `Owned Steps (${ownedSteps.length})` : `我主责的步骤 (${ownedSteps.length})`}
            </h3>
            <Button type="button" size="sm" variant="outline" onClick={onJumpToDeliverables}>
              {isEn ? "Submit Deliverable" : "前往提交产物"}
            </Button>
          </div>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {ownedSteps.slice(0, 12).map((step) => (
              <div
                key={step.brainStepCode}
                className="flex items-center justify-between rounded-control border border-border bg-background px-3 py-2 text-12"
              >
                <span className="font-mono font-semibold">{step.brainStepCode}</span>
                <span className="text-11 text-muted-foreground">
                  {isEn ? `Reviewer NP: ${step.reviewerNaturalPersonId}` : `独立复核自然人：${step.reviewerNaturalPersonId}`}
                </span>
                <span className="rounded-sm bg-muted px-2 py-0.5 font-mono text-10">{step.state}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <h3 className="flex items-center gap-1.5 text-14 font-semibold">
            <ShieldCheck aria-hidden className="h-4 w-4 text-primary" />
            {isEn
              ? `Pending Independent Reviews (${pendingSubmissions.length})`
              : `待独立复核提交单 (${pendingSubmissions.length})`}
          </h3>
          {pendingSubmissions.length === 0 ? (
            <p className="text-12 text-muted-foreground">
              {isEn ? "No pending step submissions waiting for decision." : "当前暂无等待复核裁定的步骤提交单。"}
            </p>
          ) : (
            <div className="space-y-2">
              {pendingSubmissions.map((sub) => {
                const eligibility = assertNaturalPersonIndependentReview(
                  sub.submitterNaturalPersonId,
                  actor.naturalPersonId,
                );
                return (
                  <div
                    key={sub.submissionId}
                    data-testid="my-work-review-item"
                    className="flex flex-col gap-1 rounded-card border border-border bg-background p-3 text-12"
                  >
                    <div className="flex items-center justify-between">
                      <strong className="font-mono">
                        {sub.brainStepCode} · attempt #{sub.attempt}
                      </strong>
                      <span
                        className={`rounded-sm px-2 py-0.5 text-10 font-semibold ${
                          eligibility.ok ? "bg-muted text-success" : "bg-muted text-destructive"
                        }`}
                      >
                        {eligibility.ok
                          ? isEn
                            ? "Eligible Independent Reviewer"
                            : "具备独立自然人复核资格"
                          : isEn
                            ? "SELF_REVIEW Blocked (Same Natural Person)"
                            : "SELF_REVIEW 拦截（同一自然人禁审）"}
                      </span>
                    </div>
                    <p className="text-11 text-muted-foreground">{sub.submissionNote}</p>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-14 font-semibold">
              <BookmarkCheck aria-hidden className="h-4 w-4 text-primary" />
              {isEn
                ? `Picked Co-Creation Notes (${pickedNotes.length})`
                : `共创台已拾取便签 (${pickedNotes.length})`}
            </h3>
            <Button type="button" size="sm" variant="outline" onClick={onJumpToCanvasCoCreation}>
              {isEn ? "Open Co-Creation Desk" : "打开共创工作台"}
            </Button>
          </div>
          {pickedNotes.length === 0 ? (
            <p className="text-12 text-muted-foreground">
              {isEn ? "No sticky notes picked to your private Co-Creation Desk yet." : "尚未拾取任何画布便利贴到私人共创台。"}
            </p>
          ) : (
            <ul className="space-y-1.5 text-12">
              {pickedNotes.map((p) => (
                <li key={p.noteId} className="rounded-control border border-border bg-background px-3 py-2">
                  <span className="font-mono text-10 text-muted-foreground">rev#{p.frozenRev}</span> ·{" "}
                  <strong>{p.frozenTitle}</strong>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <h3 className="text-14 font-semibold">
            {isEn ? `Open Action Sticky Notes (${openActionNotes.length})` : `画布待办行动贴 (${openActionNotes.length})`}
          </h3>
          {openActionNotes.length === 0 ? (
            <p className="text-12 text-muted-foreground">
              {isEn ? "No open action notes on the A1 board." : "当前 A1 画布暂无未归档的行动类便签。"}
            </p>
          ) : (
            <ul className="space-y-1.5 text-12">
              {openActionNotes.map((n) => (
                <li key={n.id} className="rounded-control border border-border bg-background px-3 py-2">
                  <strong>{n.title}</strong>
                  <p className="text-11 text-muted-foreground">{n.preview}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
