"use client";

import * as React from "react";
import {
  Award,
  Calculator,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Layers,
  Lock,
  ShieldAlert,
} from "lucide-react";
import {
  BRAIN_PHASE_CODES,
  BRAIN_PHASE_SPECS,
  resolveBilingualText,
  type BrainStepCode,
  type ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  WORKING_ACTION_MODULE_LINKS,
  getMergedStepViewSpec,
  getRoleChallengesForPack,
} from "@/lib/project-brain/industry-catalog";

export interface ConsultingPathViewProps {
  readonly snapshot: ProjectBrainReadModel;
  readonly isEn: boolean;
}

export function BrainConsultingPathView({ snapshot, isEn }: ConsultingPathViewProps) {
  const locale = isEn ? "en" : "zh-CN";
  const [activeStepCode, setActiveStepCode] = React.useState<BrainStepCode>(
    snapshot.selectedStepCodes[0] ?? "01.1",
  );

  // Role Challenge Quiz-Before-Reveal state: reveal happens ONLY after user submits choice + rationale.
  const challenges = React.useMemo(
    () => getRoleChallengesForPack(snapshot.industryPackCode),
    [snapshot.industryPackCode],
  );
  const [selectedChoiceByChallenge, setSelectedChoiceByChallenge] = React.useState<Record<string, string>>({});
  const [userRationaleByChallenge, setUserRationaleByChallenge] = React.useState<Record<string, string>>({});
  const [revealedChallenges, setRevealedChallenges] = React.useState<Record<string, boolean>>({});

  // S01 H17 Shift Capacity & ROI Simulator state (118 rooms, 40m peak window, 5m/request = 8 slots vs 10 inquiries)
  const [roomsCount, setRoomsCount] = React.useState(118);
  const [peakWindowMinutes, setPeakWindowMinutes] = React.useState(40);
  const [minutesPerManualLookup, setMinutesPerManualLookup] = React.useState(5);
  const [peakIncomingQueue, setPeakIncomingQueue] = React.useState(10);
  const [deputySlots, setDeputySlots] = React.useState(2);
  const [aiDeflectionRatePct, setAiDeflectionRatePct] = React.useState(60);
  const [callbackSlaMinutes, setCallbackSlaMinutes] = React.useState(5);

  const primarySlotCapacity = Math.max(1, Math.floor(peakWindowMinutes / Math.max(1, minutesPerManualLookup)));
  const rawOverflow = Math.max(0, peakIncomingQueue - primarySlotCapacity);
  const uncoveredAfterDeputy = Math.max(0, rawOverflow - deputySlots);
  const assistedMinutesPerCase = Number(
    Math.max(1.5, minutesPerManualLookup * (1 - aiDeflectionRatePct / 150)).toFixed(1),
  );
  const grossWeeklySavedHours = Number(
    (((minutesPerManualLookup - assistedMinutesPerCase) * peakIncomingQueue * 7) / 60 + roomsCount * 0.05).toFixed(1),
  );
  const weeklyReviewDeduction = 4;
  const weeklyExceptionDeduction = 3;
  const weeklyMaintenanceDeduction = 1;
  const netD7Hours = Number(Math.max(0, grossWeeklySavedHours * 0.7 - weeklyReviewDeduction - weeklyExceptionDeduction - weeklyMaintenanceDeduction).toFixed(1));
  const netD30Hours = Number((grossWeeklySavedHours - weeklyReviewDeduction - weeklyExceptionDeduction - weeklyMaintenanceDeduction).toFixed(1));
  const netD90Hours = Number((grossWeeklySavedHours * 0.95 - weeklyReviewDeduction - weeklyExceptionDeduction - weeklyMaintenanceDeduction).toFixed(1));

  const stepRunByCode = React.useMemo(
    () => new Map(snapshot.stepRuns.map((s) => [s.brainStepCode, s])),
    [snapshot.stepRuns],
  );
  const selectedSet = React.useMemo(() => new Set(snapshot.selectedStepCodes), [snapshot.selectedStepCodes]);
  const mergedSpec = getMergedStepViewSpec(snapshot.industryPackCode, activeStepCode);
  const activeStepRun = stepRunByCode.get(activeStepCode);

  function handleRevealChallenge(challengeId: string) {
    if (!selectedChoiceByChallenge[challengeId]) return;
    setRevealedChallenges((prev) => ({ ...prev, [challengeId]: true }));
  }

  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6 text-card-foreground"
      data-testid="brain-view-consulting-path"
    >
      {/* 1. 10-Phase x 3-Step Composable DAG Navigator */}
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-18 font-semibold">
              <Layers aria-hidden className="h-4 w-4 text-primary" />
              {isEn
                ? `10-Phase × 3-Step Consulting Method DAG (${snapshot.industryPackCode})`
                : `10 阶段 × 3 步可裁剪咨询方法 DAG（${snapshot.industryPackCode}）`}
            </h2>
            <p className="text-12 text-muted-foreground">
              {isEn
                ? "Click any step (01.1..10.3) to inspect bilingual contract, WorkspaceX deep links, exit gates, and hard prohibitions."
                : "点击任一步骤（01.1..10.3）查看双语交付契约、WorkspaceX 工具深链、准出硬门禁与禁止动作。"}
            </p>
          </div>
          <span className="rounded-control bg-muted px-2.5 py-1 font-mono text-11 text-muted-foreground">
            {snapshot.selectedStepCodes.length} / 30 {isEn ? "active in plan" : "步已纳入计划"}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5" data-testid="consulting-path-dag-grid">
          {BRAIN_PHASE_CODES.map((phaseCode) => {
            const phaseSpec = BRAIN_PHASE_SPECS[phaseCode];
            return (
              <div key={phaseCode} className="flex flex-col gap-1.5 rounded-card border border-border bg-background p-2.5">
                <div className="text-11 font-semibold text-card-foreground">
                  {phaseCode} · {resolveBilingualText(phaseSpec.title, locale)}
                </div>
                <div className="flex flex-col gap-1">
                  {phaseSpec.brainStepCodes.map((code) => {
                    const run = stepRunByCode.get(code);
                    const inPlan = selectedSet.has(code);
                    const isSelected = activeStepCode === code;
                    const stepContract = getMergedStepViewSpec(snapshot.industryPackCode, code);
                    return (
                      <button
                        key={code}
                        type="button"
                        data-testid={`consulting-path-step-${code.replace(".", "-")}`}
                        onClick={() => setActiveStepCode(code)}
                        className={`flex items-center justify-between rounded-control border px-2 py-1.5 text-left text-11 transition-colors ${
                          isSelected
                            ? "border-primary bg-muted font-semibold text-card-foreground"
                            : inPlan
                              ? "border-border bg-card text-card-foreground hover:bg-muted"
                              : "border-border bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        <span className="truncate">
                          <span className="font-mono">{code}</span> {resolveBilingualText(stepContract.title, locale)}
                        </span>
                        <span className="ml-1 shrink-0 font-mono text-10 text-muted-foreground">
                          {run ? run.state : "off"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Active Step Contract Inspector */}
        <div
          data-testid="consulting-path-step-inspector"
          className="rounded-card border border-border bg-muted p-4 text-12"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-mono text-11 text-primary">{mergedSpec.packStepCode}</span>
              <h3 className="text-16 font-semibold">
                {mergedSpec.brainStepCode} · {resolveBilingualText(mergedSpec.title, locale)}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {!mergedSpec.aiPermitted ? (
                <span
                  data-testid="consulting-path-zero-ai-badge"
                  className="inline-flex items-center gap-1 rounded-control border border-destructive bg-card px-2.5 py-1 text-11 font-semibold text-destructive"
                >
                  <Lock aria-hidden className="h-3.5 w-3.5" />
                  {isEn ? "0-AI Human-Only Hard Gate" : "0-AI 纯人工硬门禁"}
                </span>
              ) : (
                <span className="rounded-control bg-card px-2.5 py-1 text-11 text-muted-foreground">
                  {resolveBilingualText(mergedSpec.aiBoundaryNote, locale)}
                </span>
              )}
              <span className="rounded-control bg-card px-2.5 py-1 font-mono text-11">
                {activeStepRun?.state ?? "not_in_plan"}
              </span>
            </div>
          </div>

          <p className="mt-2 text-12 text-muted-foreground">
            {resolveBilingualText(mergedSpec.objective, locale)}
          </p>

          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-control border border-border bg-card p-3">
              <strong className="text-11 font-semibold">{isEn ? "Required Inputs" : "必需输入与证据"}</strong>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-11 text-muted-foreground">
                {mergedSpec.requiredInputs.map((inp, idx) => (
                  <li key={idx}>{resolveBilingualText(inp, locale)}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-control border border-border bg-card p-3">
              <strong className="text-11 font-semibold">
                {isEn ? "Deliverable & Pass Gates" : "交付物契约与准出门禁"}
              </strong>
              <p className="mt-1 text-11 font-medium text-primary">
                {resolveBilingualText(mergedSpec.deliverableTitle, locale)}
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-11 text-muted-foreground">
                {mergedSpec.passGates.map((g, idx) => (
                  <li key={idx}>{resolveBilingualText(g, locale)}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-control border border-border bg-card p-3">
              <strong className="inline-flex items-center gap-1 text-11 font-semibold text-destructive">
                <ShieldAlert aria-hidden className="h-3.5 w-3.5" />
                {isEn ? "Hard Prohibitions (Red Flags)" : "硬禁区红线（一票否决）"}
              </strong>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-11 text-muted-foreground">
                {mergedSpec.hardProhibitions.map((hp, idx) => (
                  <li key={idx}>{resolveBilingualText(hp, locale)}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </Card>

      {/* 2. 8 Working Actions (with WorkspaceX module deep links) + 6 Derived Client Summary Records */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-3 p-5" data-testid="consulting-path-working-actions">
          <h3 className="text-14 font-semibold">
            {isEn ? "8 WorkspaceX Working Actions & Deep Links" : "8 大咨询工作动作与 WorkspaceX 模块深链"}
          </h3>
          <div className="space-y-2">
            {snapshot.workingActions.map((wa) => {
              const link = WORKING_ACTION_MODULE_LINKS[wa.actionKey];
              return (
                <div
                  key={wa.actionKey}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-background p-3 text-12"
                >
                  <div>
                    <strong className="font-semibold">{resolveBilingualText(wa.title, locale)}</strong>
                    <p className="text-11 text-muted-foreground">
                      {wa.receivedStepCodes.length}/{wa.sourceStepCodes.length} · {wa.status}
                    </p>
                  </div>
                  {link && (
                    <a
                      href={link.href}
                      data-testid={`working-action-link-${wa.actionKey.replace(/_/g, "-")}`}
                      className="inline-flex items-center gap-1 rounded-control border border-border bg-card px-2.5 py-1 text-11 font-medium text-primary transition-colors hover:bg-muted"
                    >
                      <span>{resolveBilingualText(link.label, locale)}</span>
                      <ExternalLink aria-hidden className="h-3 w-3" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="flex flex-col gap-3 p-5" data-testid="consulting-path-summary-records">
          <h3 className="text-14 font-semibold">
            {isEn
              ? "6 Derived Client Summary Records (Zero Fake Percentages)"
              : "6 份客户摘要派生记录（如实显示已收/缺失步骤，零虚构百分比）"}
          </h3>
          <div className="space-y-2">
            {snapshot.clientSummaryRecords.map((rec) => (
              <div
                key={rec.recordKey}
                data-testid={`client-summary-record-${rec.recordKey.replace(/_/g, "-")}`}
                className="flex flex-col gap-1 rounded-card border border-border bg-background p-3 text-12"
              >
                <div className="flex items-center justify-between">
                  <strong className="font-semibold">{resolveBilingualText(rec.title, locale)}</strong>
                  <span className="rounded-sm bg-muted px-2 py-0.5 font-mono text-10">{rec.status}</span>
                </div>
                <p className="text-11 text-muted-foreground">{resolveBilingualText(rec.summary, locale)}</p>
                <p className="font-mono text-10 text-muted-foreground">
                  {isEn ? "Received:" : "已签收步骤："}{" "}
                  {rec.receivedStepCodes.length > 0 ? rec.receivedStepCodes.join(", ") : isEn ? "none" : "暂无"} |{" "}
                  {isEn ? "Missing:" : "待完成："}{" "}
                  {rec.missingStepCodes.length > 0 ? rec.missingStepCodes.join(", ") : isEn ? "none" : "无"}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* 3. Role Challenge Quiz-Before-Reveal (AT-18) */}
      <Card className="flex flex-col gap-4 p-5" data-testid="consulting-path-role-challenges">
        <div>
          <h3 className="flex items-center gap-2 text-16 font-semibold">
            <HelpCircle aria-hidden className="h-4 w-4 text-primary" />
            {isEn
              ? "10 Role Challenges — Quiz-Before-Reveal Consulting Judgment (AT-18)"
              : "10 大角色挑战 — 先作答后揭晓专家诊断与反模式 (AT-18)"}
          </h3>
          <p className="text-12 text-muted-foreground">
            {isEn
              ? "Recommended consulting ruling remains strictly hidden until you commit your own option choice."
              : "必须先提交你自己的角色裁定选项，系统才会揭晓推荐咨询诊断与现场反模式教训。"}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {challenges.map((rc) => {
            const chosen = selectedChoiceByChallenge[rc.challengeId] ?? "";
            const revealed = Boolean(revealedChallenges[rc.challengeId]);
            const recommendedOpt = rc.options.find((o) => o.isRecommended);
            const isCorrect = revealed && chosen === recommendedOpt?.optionId;
            const rcSlug = rc.challengeId.toLowerCase();

            return (
              <div
                key={rc.challengeId}
                data-testid={`role-challenge-card-${rcSlug}`}
                className="flex flex-col justify-between gap-3 rounded-card border border-border bg-background p-4 text-12"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-11">
                    <span className="font-mono font-semibold text-primary">
                      {rc.challengeId} · {resolveBilingualText(rc.role, locale)}
                    </span>
                    <span className="font-mono text-10 text-muted-foreground">step {rc.linkedStepCode}</span>
                  </div>
                  <p className="font-medium leading-relaxed">{resolveBilingualText(rc.situation, locale)}</p>

                  <div className="flex flex-col gap-1.5 pt-1">
                    {rc.options.map((opt) => {
                      const active = chosen === opt.optionId;
                      return (
                        <button
                          key={opt.optionId}
                          type="button"
                          data-testid={`role-challenge-opt-${rcSlug}-${opt.optionId.toLowerCase()}`}
                          onClick={() =>
                            setSelectedChoiceByChallenge((prev) => ({ ...prev, [rc.challengeId]: opt.optionId }))
                          }
                          className={`rounded-control border px-3 py-2 text-left text-11 transition-colors ${
                            active
                              ? "border-primary bg-muted font-semibold text-card-foreground"
                              : "border-border bg-card text-muted-foreground hover:bg-muted"
                          }`}
                        >
                          <span className="font-mono font-bold">{opt.optionId}.</span>{" "}
                          {resolveBilingualText(opt.text, locale)}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    value={userRationaleByChallenge[rc.challengeId] ?? ""}
                    onChange={(e) =>
                      setUserRationaleByChallenge((prev) => ({ ...prev, [rc.challengeId]: e.target.value }))
                    }
                    data-testid={`role-challenge-rationale-${rcSlug}`}
                    placeholder={
                      isEn ? "Optional: state your boundary rationale..." : "选填：写下一句话拍板依据..."
                    }
                    className="h-8 rounded-control border border-border bg-card px-2.5 text-11 text-card-foreground"
                  />
                </div>

                {!revealed ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={!chosen}
                    data-testid={`role-challenge-submit-${rcSlug}`}
                    onClick={() => handleRevealChallenge(rc.challengeId)}
                  >
                    {isEn ? "Commit Choice & Reveal Diagnosis" : "提交我的裁定并揭晓专家诊断"}
                  </Button>
                ) : (
                  <div
                    data-testid={`role-challenge-reveal-${rcSlug}`}
                    className="rounded-control border border-border bg-muted p-3 text-11"
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Award aria-hidden className="h-3.5 w-3.5 text-primary" />
                      <span className={isCorrect ? "text-success" : "text-warning"}>
                        {isCorrect
                          ? isEn
                            ? `Matched Recommended Option ${recommendedOpt?.optionId}`
                            : `判断命中推荐方案 ${recommendedOpt?.optionId}`
                          : isEn
                            ? `Your choice: ${chosen} · Recommended: ${recommendedOpt?.optionId}`
                            : `你的选择：${chosen} · 推荐咨询裁定：${recommendedOpt?.optionId}`}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed text-card-foreground">
                      {resolveBilingualText(rc.expertReveal, locale)}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* 4. S01 CloudIsle Lakeside H17 Shift Capacity & Net ROI Simulator (AT-19) */}
      <Card className="flex flex-col gap-4 p-5" data-testid="consulting-path-h17-simulator">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-16 font-semibold">
              <Calculator aria-hidden className="h-4 w-4 text-primary" />
              {isEn
                ? "S01 CloudIsle Lakeside H17 — Shift Capacity & D+7/30/90 Net Hours Simulator (AT-19)"
                : "S01 云屿旅宿 · 湖滨店 H17 — 班次容量与 D+7/30/90 净释放工时模拟器 (AT-19)"}
            </h3>
            <p className="text-12 text-muted-foreground">
              {isEn
                ? "118 rooms · P7 (16:00) vs R3 (14:00) conflict · models frontline slot deficit, deputy takeover, and net hours after review deductions."
                : "118 间客房 · 渠道条款 P7 (16:00) 与锁房表 R3 (14:00) 冲突 · 核算主岗槽位缺口、值班副手顶岗与扣尽复核成本后的真实净容量。"}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-control bg-muted px-2.5 py-1 font-mono text-11 text-success">
            <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
            cashBooked = false
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <label className="flex flex-col gap-1 text-11">
            <span className="text-muted-foreground">{isEn ? "Rooms" : "门店客房数"}</span>
            <Input
              type="number"
              min={20}
              max={600}
              value={roomsCount}
              data-testid="h17-sim-rooms"
              onChange={(e) => setRoomsCount(Number(e.target.value) || 118)}
            />
          </label>
          <label className="flex flex-col gap-1 text-11">
            <span className="text-muted-foreground">{isEn ? "Peak Window (m)" : "高峰窗口(分)"}</span>
            <Input
              type="number"
              min={15}
              max={180}
              value={peakWindowMinutes}
              data-testid="h17-sim-window"
              onChange={(e) => setPeakWindowMinutes(Number(e.target.value) || 40)}
            />
          </label>
          <label className="flex flex-col gap-1 text-11">
            <span className="text-muted-foreground">{isEn ? "Manual Lookup (m)" : "单均人工查表(分)"}</span>
            <Input
              type="number"
              min={1}
              max={30}
              value={minutesPerManualLookup}
              data-testid="h17-sim-lookup-min"
              onChange={(e) => setMinutesPerManualLookup(Number(e.target.value) || 5)}
            />
          </label>
          <label className="flex flex-col gap-1 text-11">
            <span className="text-muted-foreground">{isEn ? "Peak Queue" : "高峰涌入单量"}</span>
            <Input
              type="number"
              min={1}
              max={100}
              value={peakIncomingQueue}
              data-testid="h17-sim-queue"
              onChange={(e) => setPeakIncomingQueue(Number(e.target.value) || 10)}
            />
          </label>
          <label className="flex flex-col gap-1 text-11">
            <span className="text-muted-foreground">{isEn ? "Deputy Slots" : "副手兜底槽位"}</span>
            <Input
              type="number"
              min={0}
              max={20}
              value={deputySlots}
              data-testid="h17-sim-deputy"
              onChange={(e) => setDeputySlots(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
          <label className="flex flex-col gap-1 text-11">
            <span className="text-muted-foreground">{isEn ? "Copilot Speedup %" : "双引草拟提速率%"}</span>
            <Input
              type="number"
              min={0}
              max={90}
              value={aiDeflectionRatePct}
              data-testid="h17-sim-deflection"
              onChange={(e) => setAiDeflectionRatePct(Math.min(90, Math.max(0, Number(e.target.value) || 0)))}
            />
          </label>
          <label className="flex flex-col gap-1 text-11">
            <span className="text-muted-foreground">{isEn ? "Callback SLA (m)" : "人工回拨SLA(分)"}</span>
            <Input
              type="number"
              min={1}
              max={30}
              value={callbackSlaMinutes}
              data-testid="h17-sim-sla"
              onChange={(e) => setCallbackSlaMinutes(Number(e.target.value) || 5)}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4" data-testid="h17-sim-outputs">
          <div className="rounded-card border border-border bg-background p-3 text-12">
            <span className="text-11 text-muted-foreground">{isEn ? "Frontline Slot Math" : "主岗容量与峰值溢出"}</span>
            <strong className="mt-1 block font-mono text-14" data-testid="h17-sim-slot-balance">
              {primarySlotCapacity} slots + {deputySlots} deputy vs {peakIncomingQueue}
            </strong>
            <p className={`text-11 ${uncoveredAfterDeputy === 0 ? "text-success" : "text-destructive"}`}>
              {uncoveredAfterDeputy === 0
                ? isEn
                  ? `Balanced within ${callbackSlaMinutes}m callback SLA`
                  : `容量配平通过（回拨 SLA <= ${callbackSlaMinutes} 分钟）`
                : isEn
                  ? `Stranded deficit: +${uncoveredAfterDeputy} cases (05.1 r1 return risk!)`
                  : `仍有 +${uncoveredAfterDeputy} 单无副手兜底（触发 05.1 r1 退回！）`}
            </p>
          </div>

          <div className="rounded-card border border-border bg-background p-3 text-12">
            <span className="text-11 text-muted-foreground">{isEn ? "D+7 Net Weekly Hours" : "D+7 每周净释放工时"}</span>
            <strong className="mt-1 block font-mono text-16" data-testid="h17-sim-d7-net">
              {netD7Hours} h/wk
            </strong>
            <p className="text-11 text-muted-foreground">{isEn ? "Ramp-up window (14/20)" : "首周磨合期采纳 14/20"}</p>
          </div>

          <div className="rounded-card border border-border bg-background p-3 text-12">
            <span className="text-11 text-muted-foreground">{isEn ? "D+30 Net Weekly Hours" : "D+30 每周净释放工时"}</span>
            <strong className="mt-1 block font-mono text-16" data-testid="h17-sim-d30-net">
              {netD30Hours} h/wk
            </strong>
            <p className="text-11 text-muted-foreground">
              {isEn
                ? `Gross ${grossWeeklySavedHours}h - (4h rev + 3h exc + 1h maint)`
                : `毛省 ${grossWeeklySavedHours}h - (复核4h + 异常3h + 维护1h)`}
            </p>
          </div>

          <div className="rounded-card border border-border bg-background p-3 text-12">
            <span className="text-11 text-muted-foreground">{isEn ? "D+90 Retained Net Hours" : "D+90 留存净释放工时"}</span>
            <strong className="mt-1 block font-mono text-16" data-testid="h17-sim-d90-net">
              {netD90Hours} h/wk
            </strong>
            <p className="text-11 text-muted-foreground">
              {isEn ? "Operational shift capacity only" : "仅记运营班次净容量，未核销不入现金账"}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
