"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Rocket, ShieldCheck, Sparkles } from "lucide-react";
import {
  COLLABORATION_BOUNDARY_SPECS,
  CollaborationBoundary,
  METHOD_PLAN_PRESETS,
  MethodPlanPresetKey,
  PROJECT_BRAIN_ERROR_MESSAGES,
  PROJECT_BRAIN_ROLE_SPECS,
  ProjectBrainRole,
  assertNaturalPersonIndependentReview,
  resolveBilingualText,
} from "@repo/contracts/project-brain";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { createProject } from "@/lib/live-projects";
import {
  bootstrapEngagement,
  buildDefaultAssignments,
  validateStepPresetClosure,
} from "@/lib/live-project-brain";
import {
  INDUSTRY_CATALOG_SPECS,
  S01_H17_BASELINE_PRESET,
} from "@/lib/project-brain/industry-catalog";
import { useOptionalSession } from "@/components/session/session-provider";

export interface ConsultingEngagementWizardProps {
  readonly orgIdOverride?: string;
  readonly createProjectAction?: typeof createProject;
  readonly onLaunched?: (projectId: string) => void;
}

type WizardStepNumber = 1 | 2 | 3 | 4;

const NATURAL_PERSON_ROLES = ProjectBrainRole.options.filter(
  (r) => r !== "ai_assistant",
);

export function ConsultingEngagementWizard({
  orgIdOverride,
  createProjectAction = createProject,
  onLaunched,
}: ConsultingEngagementWizardProps) {
  const { locale } = useI18n();
  const isEn = locale === "en";
  const router = useRouter();
  const sessionCtx = useOptionalSession();
  const orgId = orgIdOverride ?? sessionCtx?.session?.currentOrgId ?? "org-consulting-local";

  const [wizardStep, setWizardStep] = React.useState<WizardStepNumber>(1);
  const [projectName, setProjectName] = React.useState(
    isEn ? "CloudIsle Lakeside H17 AI Consulting" : "云屿旅宿 · 湖滨店 H17 AI 咨询项目",
  );
  const [industryPackCode, setIndustryPackCode] = React.useState<string>("S01");
  const [presetKey, setPresetKey] = React.useState<MethodPlanPresetKey>("full_transformation");

  const [targetMetric, setTargetMetric] = React.useState(
    isEn ? S01_H17_BASELINE_PRESET.targetMetric.en : S01_H17_BASELINE_PRESET.targetMetric.zh,
  );
  const [baselineValue, setBaselineValue] = React.useState(
    isEn ? S01_H17_BASELINE_PRESET.baselineValue.en : S01_H17_BASELINE_PRESET.baselineValue.zh,
  );
  const [denominatorFormula, setDenominatorFormula] = React.useState(
    isEn ? S01_H17_BASELINE_PRESET.denominatorFormula.en : S01_H17_BASELINE_PRESET.denominatorFormula.zh,
  );
  const [safetyGuardrails, setSafetyGuardrails] = React.useState(
    isEn ? S01_H17_BASELINE_PRESET.safetyGuardrails.en : S01_H17_BASELINE_PRESET.safetyGuardrails.zh,
  );
  const [stopAuthorityRole, setStopAuthorityRole] = React.useState<ProjectBrainRole>("client_it_data_owner");

  const [ownerUserId, setOwnerUserId] = React.useState("user-consultant-lin");
  const [ownerNaturalPersonId, setOwnerNaturalPersonId] = React.useState("np-lin-zhiyuan");
  const [reviewerUserId, setReviewerUserId] = React.useState("user-sponsor-chen");
  const [reviewerNaturalPersonId, setReviewerNaturalPersonId] = React.useState("np-chen-ya");
  const [backupReviewerUserId, setBackupReviewerUserId] = React.useState("user-deputy-zhou");
  const [clientLeadUserId, setClientLeadUserId] = React.useState("user-sponsor-chen");

  const [defaultBoundary, setDefaultBoundary] = React.useState<CollaborationBoundary>("joint_project_room");
  const [sourceGrantConfirmed, setSourceGrantConfirmed] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const presetSpec = METHOD_PLAN_PRESETS[presetKey];
  const selectedStepCodes = presetSpec.brainStepCodes;

  const antiSelfReviewCheck = React.useMemo(
    () => assertNaturalPersonIndependentReview(ownerNaturalPersonId, reviewerNaturalPersonId),
    [ownerNaturalPersonId, reviewerNaturalPersonId],
  );

  const backupConflict =
    backupReviewerUserId.trim().length === 0 || backupReviewerUserId.trim() === ownerUserId.trim();

  const assignments = React.useMemo(
    () =>
      buildDefaultAssignments(selectedStepCodes, {
        ownerUserId: ownerUserId.trim() || "user-owner",
        ownerNaturalPersonId: ownerNaturalPersonId.trim(),
        reviewerUserId: reviewerUserId.trim() || "user-reviewer",
        reviewerNaturalPersonId: reviewerNaturalPersonId.trim(),
        backupReviewerUserId: backupReviewerUserId.trim(),
      }),
    [
      selectedStepCodes,
      ownerUserId,
      ownerNaturalPersonId,
      reviewerUserId,
      reviewerNaturalPersonId,
      backupReviewerUserId,
    ],
  );

  const dagValidation = React.useMemo(
    () => validateStepPresetClosure(presetKey, assignments),
    [presetKey, assignments],
  );

  function handleLoadS01H17Baseline() {
    setIndustryPackCode("S01");
    setPresetKey("full_transformation");
    setProjectName(resolveBilingualText(S01_H17_BASELINE_PRESET.projectName, locale));
    setTargetMetric(resolveBilingualText(S01_H17_BASELINE_PRESET.targetMetric, locale));
    setBaselineValue(resolveBilingualText(S01_H17_BASELINE_PRESET.baselineValue, locale));
    setDenominatorFormula(resolveBilingualText(S01_H17_BASELINE_PRESET.denominatorFormula, locale));
    setSafetyGuardrails(resolveBilingualText(S01_H17_BASELINE_PRESET.safetyGuardrails, locale));
    setStopAuthorityRole("client_it_data_owner");
    setOwnerUserId("user-consultant-lin");
    setOwnerNaturalPersonId("np-lin-zhiyuan");
    setReviewerUserId("user-sponsor-chen");
    setReviewerNaturalPersonId("np-chen-ya");
    setBackupReviewerUserId("user-deputy-zhou");
    setClientLeadUserId("user-sponsor-chen");
  }

  const canAdvanceFromStep1 = projectName.trim().length > 0;
  const canAdvanceFromStep2 =
    targetMetric.trim().length > 0 &&
    baselineValue.trim().length > 0 &&
    denominatorFormula.trim().length > 0 &&
    safetyGuardrails.trim().length > 0;
  const canAdvanceFromStep3 =
    antiSelfReviewCheck.ok &&
    !backupConflict &&
    clientLeadUserId.trim().length > 0;
  const canLaunch =
    canAdvanceFromStep1 &&
    canAdvanceFromStep2 &&
    canAdvanceFromStep3 &&
    dagValidation.valid &&
    sourceGrantConfirmed &&
    !submitting;

  async function handleLaunch() {
    if (!canLaunch) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createProjectAction({
        orgId,
        name: projectName.trim(),
        kind: "general",
        blueprintVersionId: null,
      });

      await bootstrapEngagement(
        created.id,
        {
          idempotencyKey: `boot-${created.id}-${Date.now()}`,
          industryPackCode,
          presetKey,
          title: {
            zh: projectName.trim(),
            en: projectName.trim(),
          },
          defaultBoundary,
          initialAssignments: assignments,
        },
        {
          seedStarterNotes: false,
          engagementMeta: {
            targetMetric: targetMetric.trim(),
            baselineValue: baselineValue.trim(),
            denominatorFormula: denominatorFormula.trim(),
            safetyGuardrails: safetyGuardrails.trim(),
            stopAuthorityRole,
            ownerUserId: ownerUserId.trim(),
            ownerNaturalPersonId: ownerNaturalPersonId.trim(),
            reviewerUserId: reviewerUserId.trim(),
            reviewerNaturalPersonId: reviewerNaturalPersonId.trim(),
            backupReviewerUserId: backupReviewerUserId.trim(),
            clientLeadUserId: clientLeadUserId.trim(),
          },
        },
      );

      onLaunched?.(created.id);
      router.push(`/projects/${encodeURIComponent(created.id)}/brain`);
    } catch (err) {
      if (err instanceof ApiError && err.reasonCode) {
        const knownMsg =
          err.reasonCode in PROJECT_BRAIN_ERROR_MESSAGES
            ? resolveBilingualText(
                PROJECT_BRAIN_ERROR_MESSAGES[err.reasonCode as keyof typeof PROJECT_BRAIN_ERROR_MESSAGES],
                locale,
              )
            : err.message;
        setSubmitError(`${err.reasonCode}: ${knownMsg}`);
      } else {
        setSubmitError(isEn ? "Failed to initialize consulting engagement." : "创建咨询项目大脑失败，请重试。");
      }
      setSubmitting(false);
    }
  }

  const stepLabels = [
    { num: 1 as const, zh: "1. 行业方法包与步骤预设", en: "1. Industry Pack & Step Preset" },
    { num: 2 as const, zh: "2. 度量目标、分母与熔断权", en: "2. Outcomes, Denominator & Stop Authority" },
    { num: 3 as const, zh: "3. 协作者、自然人防自审与后备", en: "3. Collaborators & Anti-Self-Review" },
    { num: 4 as const, zh: "4. DAG 依赖与数据授权核验", en: "4. DAG Closure & Source Grant Launch" },
  ];

  return (
    <div
      className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-6 text-card-foreground"
      data-testid="consulting-engagement-wizard"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <Button asChild size="sm" variant="outline" className="self-start">
            <a href="/project/new" data-testid="consulting-wizard-back-general">
              <ChevronLeft aria-hidden className="h-3.5 w-3.5" />
              {isEn ? "Back to Quick Create" : "返回通用新建"}
            </a>
          </Button>
          <h1 className="text-20 font-semibold tracking-tight" data-testid="consulting-wizard-title">
            {isEn ? "Create AI Consulting Engagement (Project Brain v1.0)" : "新建 AI 转型咨询项目（Project Brain v1.0）"}
          </h1>
          <p className="text-12 text-muted-foreground">
            {isEn
              ? "Configure industry method pack, measurable baseline denominator, natural-person independent review, and DAG closure."
              : "配置行业方法包、可复现基线分母、自然人独立复核防自审门禁与 10 阶段 DAG 依赖闭合。"}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="consulting-wizard-load-s01-h17"
          onClick={handleLoadS01H17Baseline}
          className="transition-colors"
        >
          <Sparkles aria-hidden className="h-3.5 w-3.5" />
          {isEn ? "Load S01 CloudIsle Lakeside H17 Baseline" : "载入 S01 云屿旅宿 · 湖滨店 H17 示例基线"}
        </Button>
      </header>

      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="consulting-wizard-stepper">
        {stepLabels.map((item) => {
          const active = wizardStep === item.num;
          const passed = wizardStep > item.num;
          return (
            <li
              key={item.num}
              data-testid={`consulting-wizard-step-pill-${item.num}`}
              className={`rounded-control border px-3 py-2 text-12 font-medium ${
                active
                  ? "border-primary bg-muted text-card-foreground"
                  : passed
                    ? "border-border bg-card text-success"
                    : "border-border bg-background text-muted-foreground"
              }`}
            >
              {isEn ? item.en : item.zh}
            </li>
          );
        })}
      </ol>

      {wizardStep === 1 && (
        <Card className="flex flex-col gap-4 p-5" data-testid="consulting-wizard-panel-1">
          <label className="flex flex-col gap-1.5">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Consulting Engagement Name" : "咨询委托项目名称"}
            </span>
            <Input
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              maxLength={80}
              data-testid="consulting-wizard-project-name"
              placeholder={isEn ? "e.g. Yunyu Lakeside H17 Late-Checkout Triage" : "例如：云屿旅宿 · 湖滨店 H17 延迟退房人机协同"}
            />
          </label>

          <div className="flex flex-col gap-2">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Industry Method Pack (S00 Universal + S01..S10)" : "选择行业方法包（S00 通用 + S01..S10 行业包）"}
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="consulting-wizard-pack-grid">
              {INDUSTRY_CATALOG_SPECS.map((spec) => {
                const selected = industryPackCode === spec.code;
                return (
                  <button
                    key={spec.code}
                    type="button"
                    data-testid={`consulting-wizard-pack-${spec.code.toLowerCase()}`}
                    onClick={() => setIndustryPackCode(spec.code)}
                    className={`flex flex-col items-start gap-1 rounded-card border p-3 text-left transition-colors ${
                      selected
                        ? "border-primary bg-muted text-card-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <span className="text-12 font-semibold text-card-foreground">
                      {resolveBilingualText(spec.title, locale)}
                    </span>
                    <span className="text-11 text-primary">
                      {resolveBilingualText(spec.anchorCase, locale)}
                    </span>
                    <span className="line-clamp-2 text-11 text-muted-foreground">
                      {resolveBilingualText(spec.summary, locale)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Composable Step Preset (9 / 21 / 27 / 30 Steps)" : "裁剪步骤预设（9 步诊断 / 21 步试点 / 27 步上线移交 / 30 步全周期）"}
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="consulting-wizard-preset-grid">
              {MethodPlanPresetKey.options.map((key) => {
                const spec = METHOD_PLAN_PRESETS[key];
                const selected = presetKey === key;
                const kebab = key.replace(/_/g, "-");
                return (
                  <button
                    key={key}
                    type="button"
                    data-testid={`consulting-wizard-preset-${kebab}`}
                    onClick={() => setPresetKey(key)}
                    className={`flex flex-col items-start gap-1 rounded-card border p-3 text-left transition-colors ${
                      selected
                        ? "border-primary bg-muted text-card-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <span className="text-12 font-semibold text-card-foreground">
                      {resolveBilingualText(spec.title, locale)}
                    </span>
                    <span className="text-11 text-muted-foreground">
                      {resolveBilingualText(spec.summary, locale)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!canAdvanceFromStep1}
              data-testid="consulting-wizard-next-1"
              onClick={() => setWizardStep(2)}
            >
              {isEn ? "Next: Outcomes & Guardrails" : "下一步：度量口径与熔断权"}
              <ChevronRight aria-hidden className="h-3.5 w-3.5" />
            </Button>
          </div>
        </Card>
      )}

      {wizardStep === 2 && (
        <Card className="flex flex-col gap-4 p-5" data-testid="consulting-wizard-panel-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Target Measurable Outcome" : "目标可证伪经营指标"}
            </span>
            <Input
              value={targetMetric}
              onChange={(e) => setTargetMetric(e.target.value)}
              data-testid="consulting-wizard-target-metric"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Pre-Intervention Baseline Value" : "干预前实测基线值"}
            </span>
            <Input
              value={baselineValue}
              onChange={(e) => setBaselineValue(e.target.value)}
              data-testid="consulting-wizard-baseline-value"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Exact Denominator & Net Hour Deduction Formula" : "统计分母与净工时扣减算式"}
            </span>
            <Textarea
              value={denominatorFormula}
              onChange={(e) => setDenominatorFormula(e.target.value)}
              rows={2}
              data-testid="consulting-wizard-denominator"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Hard Safety Guardrails & Rollback SLA" : "硬禁区红线与终端回滚 SLA"}
            </span>
            <Textarea
              value={safetyGuardrails}
              onChange={(e) => setSafetyGuardrails(e.target.value)}
              rows={2}
              data-testid="consulting-wizard-guardrails"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Emergency Stop Authority Role (Human-Only)" : "紧急熔断停机授权角色（仅限自然人角色）"}
            </span>
            <select
              value={stopAuthorityRole}
              onChange={(e) => setStopAuthorityRole(e.target.value as ProjectBrainRole)}
              data-testid="consulting-wizard-stop-role"
              className="h-9 rounded-control border border-border bg-background px-3 text-12 text-card-foreground"
            >
              {NATURAL_PERSON_ROLES.map((role) => (
                <option key={role} value={role}>
                  {resolveBilingualText(PROJECT_BRAIN_ROLE_SPECS[role].label, locale)}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center justify-between pt-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setWizardStep(1)} data-testid="consulting-wizard-prev-2">
              {isEn ? "Previous" : "上一步"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!canAdvanceFromStep2}
              data-testid="consulting-wizard-next-2"
              onClick={() => setWizardStep(3)}
            >
              {isEn ? "Next: Anti-Self-Review Roster" : "下一步：协作者与防自审名册"}
              <ChevronRight aria-hidden className="h-3.5 w-3.5" />
            </Button>
          </div>
        </Card>
      )}

      {wizardStep === 3 && (
        <Card className="flex flex-col gap-4 p-5" data-testid="consulting-wizard-panel-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-12 font-medium text-card-foreground">
                {isEn ? "Primary Step Owner User ID" : "步骤主责人账号 ID (userId)"}
              </span>
              <Input
                value={ownerUserId}
                onChange={(e) => setOwnerUserId(e.target.value)}
                data-testid="consulting-wizard-owner-user"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-12 font-medium text-card-foreground">
                {isEn ? "Owner Natural-Person ID (naturalPersonId)" : "主责自然人唯一标识 (naturalPersonId)"}
              </span>
              <Input
                value={ownerNaturalPersonId}
                onChange={(e) => setOwnerNaturalPersonId(e.target.value)}
                data-testid="consulting-wizard-owner-person"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-12 font-medium text-card-foreground">
                {isEn ? "Independent Reviewer User ID" : "独立复核人账号 ID (reviewerUserId)"}
              </span>
              <Input
                value={reviewerUserId}
                onChange={(e) => setReviewerUserId(e.target.value)}
                data-testid="consulting-wizard-reviewer-user"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-12 font-medium text-card-foreground">
                {isEn ? "Reviewer Natural-Person ID (Must Differ from Owner)" : "独立复核自然人标识 (严禁与主责同一自然人)"}
              </span>
              <Input
                value={reviewerNaturalPersonId}
                onChange={(e) => setReviewerNaturalPersonId(e.target.value)}
                data-testid="consulting-wizard-reviewer-person"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-12 font-medium text-card-foreground">
                {isEn ? "Backup Reviewer / Deputy User ID" : "后备复核 / 值班副手账号 ID"}
              </span>
              <Input
                value={backupReviewerUserId}
                onChange={(e) => setBackupReviewerUserId(e.target.value)}
                data-testid="consulting-wizard-backup-user"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-12 font-medium text-card-foreground">
                {isEn ? "Client Business Lead User ID" : "客户业务负责人账号 ID"}
              </span>
              <Input
                value={clientLeadUserId}
                onChange={(e) => setClientLeadUserId(e.target.value)}
                data-testid="consulting-wizard-client-lead"
              />
            </label>
          </div>

          {!antiSelfReviewCheck.ok && (
            <div
              role="alert"
              data-testid="consulting-wizard-self-review-alert"
              className="flex items-start gap-2 rounded-card border border-destructive bg-muted p-3 text-12 text-destructive"
            >
              <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <strong className="font-semibold">SELF_REVIEW: </strong>
                <span>{resolveBilingualText(PROJECT_BRAIN_ERROR_MESSAGES.SELF_REVIEW, locale)}</span>
                <p className="mt-0.5 text-11 text-muted-foreground">
                  {isEn
                    ? "Even if using two different user accounts, identical naturalPersonId is mechanically blocked."
                    : "即便使用两个不同登录账号，只要绑定同一自然人标识（naturalPersonId 相同），防自审门禁即物理拦截。"}
                </p>
              </div>
            </div>
          )}

          {backupConflict && (
            <p role="alert" data-testid="consulting-wizard-backup-alert" className="text-12 text-warning">
              {isEn
                ? "Backup reviewer must be non-empty and distinct from the primary step owner."
                : "后备负责人不得为空，且不能与主责人相同。"}
            </p>
          )}

          <div className="flex items-center justify-between pt-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setWizardStep(2)} data-testid="consulting-wizard-prev-3">
              {isEn ? "Previous" : "上一步"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!canAdvanceFromStep3}
              data-testid="consulting-wizard-next-3"
              onClick={() => setWizardStep(4)}
            >
              {isEn ? "Next: DAG & Launch Verification" : "下一步：DAG 校验与启动"}
              <ChevronRight aria-hidden className="h-3.5 w-3.5" />
            </Button>
          </div>
        </Card>
      )}

      {wizardStep === 4 && (
        <Card className="flex flex-col gap-4 p-5" data-testid="consulting-wizard-panel-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-card border border-border bg-background p-3">
              <p className="text-11 text-muted-foreground">{isEn ? "Initial Step Progress" : "初始步骤完成进度"}</p>
              <strong className="text-16 font-semibold text-card-foreground" data-testid="consulting-wizard-zero-progress">
                0 / {selectedStepCodes.length} (0%)
              </strong>
              <p className="text-11 text-muted-foreground">
                {isEn ? "Zero fabricated pre-completed steps (AT-01)" : "零虚构预完成步骤，如实从 0% 起步 (AT-01)"}
              </p>
            </div>

            <div className="rounded-card border border-border bg-background p-3">
              <p className="text-11 text-muted-foreground">{isEn ? "DAG Prerequisite Closure" : "DAG 前置依赖闭合校验"}</p>
              <strong
                className={`flex items-center gap-1.5 text-14 font-semibold ${
                  dagValidation.valid ? "text-success" : "text-destructive"
                }`}
                data-testid="consulting-wizard-dag-status"
              >
                <CheckCircle2 aria-hidden className="h-4 w-4" />
                {dagValidation.valid
                  ? isEn
                    ? `Valid (${selectedStepCodes.length} steps closed)`
                    : `闭合通过（共 ${selectedStepCodes.length} 步）`
                  : isEn
                    ? "DAG Violation"
                    : "拓扑缺失"}
              </strong>
              <p className="text-11 text-muted-foreground">
                {resolveBilingualText(presetSpec.title, locale)}
              </p>
            </div>

            <div className="rounded-card border border-border bg-background p-3">
              <p className="text-11 text-muted-foreground">{isEn ? "Anti-Self-Review Gate" : "自然人独立复核门禁"}</p>
              <strong className="flex items-center gap-1.5 text-14 font-semibold text-success">
                <ShieldCheck aria-hidden className="h-4 w-4" />
                {ownerNaturalPersonId} ≠ {reviewerNaturalPersonId}
              </strong>
              <p className="text-11 text-muted-foreground">
                {isEn ? "09.2 / 09.3 locked to zero-AI human-only" : "09.2 / 09.3 已锁定纯人工零 AI 门禁"}
              </p>
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-12 font-medium text-card-foreground">
              {isEn ? "Default Collaboration Boundary" : "默认协作权限边界"}
            </span>
            <select
              value={defaultBoundary}
              onChange={(e) => setDefaultBoundary(e.target.value as CollaborationBoundary)}
              data-testid="consulting-wizard-boundary"
              className="h-9 rounded-control border border-border bg-background px-3 text-12 text-card-foreground"
            >
              {CollaborationBoundary.options.map((b) => (
                <option key={b} value={b}>
                  {resolveBilingualText(COLLABORATION_BOUNDARY_SPECS[b].label, locale)} —{" "}
                  {resolveBilingualText(COLLABORATION_BOUNDARY_SPECS[b].summary, locale)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-12 text-card-foreground">
            <input
              type="checkbox"
              checked={sourceGrantConfirmed}
              onChange={(e) => setSourceGrantConfirmed(e.target.checked)}
              data-testid="consulting-wizard-source-grant"
              className="h-4 w-4 rounded-sm border-border"
            />
            <span>
              {isEn
                ? "Confirm tiered data source grant (read-only snapshots, zero unauthorized PII ingestion)."
                : "确认分级数据源最小权限授权（只读快照隔离，未经客户 IT 签认不导入越权隐私数据）。"}
            </span>
          </label>

          {submitError && (
            <p role="alert" data-testid="consulting-wizard-error" className="text-12 text-destructive">
              {submitError}
            </p>
          )}

          <div className="flex items-center justify-between pt-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setWizardStep(3)} data-testid="consulting-wizard-prev-4">
              {isEn ? "Previous" : "上一步"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!canLaunch}
              data-testid="consulting-wizard-launch"
              onClick={() => void handleLaunch()}
            >
              <Rocket aria-hidden className="h-3.5 w-3.5" />
              {submitting
                ? isEn
                  ? "Bootstrapping Project Brain..."
                  : "正在初始化项目大脑..."
                : isEn
                  ? "Launch Project Brain A1 Workspace"
                  : "创建并进入 Project Brain A1 画布"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
