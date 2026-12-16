"use client";

import * as React from "react";
import {
  Download,
  ExternalLink,
  FileCheck2,
  FilePlus,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  PROJECT_BRAIN_ERROR_MESSAGES,
  resolveBilingualText,
  type BlankMethodTemplate,
  type BrainStepCode,
  type ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import { ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type {
  BrainActorContext,
  LocalBrainArtifactRecord,
  LocalBrainSubmissionRecord,
  LocalRegisteredEvidence,
} from "@/lib/live-project-brain";
import {
  WORKSPACEX_EVIDENCE_MODULES,
} from "@/lib/project-brain/industry-catalog";

export interface DeliverablesViewProps {
  readonly snapshot: ProjectBrainReadModel;
  readonly actor: BrainActorContext;
  readonly isEn: boolean;
  readonly evidenceRegistry: readonly LocalRegisteredEvidence[];
  readonly artifacts: readonly LocalBrainArtifactRecord[];
  readonly submissions: readonly LocalBrainSubmissionRecord[];
  readonly onPickWorkspaceModuleEvidence: (moduleKey: string, linkedStepCode: BrainStepCode) => void;
  readonly onToggleSourceRevocation: (assetId: string, revoked: boolean) => void;
  readonly onCreateAndSubmitStep: (brainStepCode: BrainStepCode, markdown: string) => Promise<void>;
  readonly onDecideSubmission: (
    submissionId: string,
    decision: "accept" | "return",
    deliverableDigest: string,
  ) => Promise<void>;
  readonly onExportBlankTemplate: () => Promise<BlankMethodTemplate>;
}

export function BrainDeliverablesView({
  snapshot,
  actor,
  isEn,
  evidenceRegistry,
  artifacts,
  submissions,
  onPickWorkspaceModuleEvidence,
  onToggleSourceRevocation,
  onCreateAndSubmitStep,
  onDecideSubmission,
  onExportBlankTemplate,
}: DeliverablesViewProps) {
  const locale = isEn ? "en" : "zh-CN";
  const [targetStepCode, setTargetStepCode] = React.useState<BrainStepCode>(
    snapshot.selectedStepCodes[0] ?? "01.1",
  );
  const [deliverableMarkdown, setDeliverableMarkdown] = React.useState(
    "## Verified Engagement Mandate & Dual-Citation Charter\n- Scope locked to H17 Gold late-checkout P7 vs R3 conflict.",
  );
  const [reviewAlert, setReviewAlert] = React.useState<string | null>(null);
  const [exportedTemplate, setExportedTemplate] = React.useState<BlankMethodTemplate | null>(null);

  async function handleSubmitStep() {
    setReviewAlert(null);
    try {
      await onCreateAndSubmitStep(targetStepCode, deliverableMarkdown);
    } catch (err) {
      if (err instanceof ApiError && err.reasonCode) {
        const msg =
          err.reasonCode in PROJECT_BRAIN_ERROR_MESSAGES
            ? resolveBilingualText(
                PROJECT_BRAIN_ERROR_MESSAGES[err.reasonCode as keyof typeof PROJECT_BRAIN_ERROR_MESSAGES],
                locale,
              )
            : err.message;
        setReviewAlert(`${err.reasonCode}: ${msg}`);
      } else {
        setReviewAlert(err instanceof Error ? err.message : "Submission failed");
      }
    }
  }

  async function handleReviewDecision(
    submissionId: string,
    decision: "accept" | "return",
    deliverableDigest: string,
  ) {
    setReviewAlert(null);
    try {
      await onDecideSubmission(submissionId, decision, deliverableDigest);
    } catch (err) {
      if (err instanceof ApiError && err.reasonCode) {
        const msg =
          err.reasonCode in PROJECT_BRAIN_ERROR_MESSAGES
            ? resolveBilingualText(
                PROJECT_BRAIN_ERROR_MESSAGES[err.reasonCode as keyof typeof PROJECT_BRAIN_ERROR_MESSAGES],
                locale,
              )
            : err.message;
        setReviewAlert(`${err.reasonCode}: ${msg}`);
      } else {
        setReviewAlert(err instanceof Error ? err.message : "Review failed");
      }
    }
  }

  async function handleExportBlankClick() {
    const tpl = await onExportBlankTemplate();
    setExportedTemplate(tpl);
    if (typeof window !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      try {
        const blob = new Blob([JSON.stringify(tpl, null, 2)], { type: "application/json" });
        const href = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.download = `${tpl.industryPackCode}-blank-method-template.json`;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(href);
      } catch {
        // Ignore download anchor side-effects inside jsdom.
      }
    }
  }

  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-6 text-card-foreground"
      data-testid="brain-view-deliverables"
    >
      {/* 1. Cross-Module WorkspaceX Evidence Picker & Revocation Cascade */}
      <Card className="flex flex-col gap-4 p-5" data-testid="deliverables-evidence-picker">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-16 font-semibold">
              {isEn
                ? "WorkspaceX Cross-Module Evidence Picker & Source Revocation Cascade (AT-11)"
                : "WorkspaceX 跨模块证据拾取器与撤回级联重审 (AT-11)"}
            </h2>
            <p className="text-12 text-muted-foreground">
              {isEn
                ? "Bridge immutable SHA-256 citations from Research, Interview, Survey, Transcription, Whiteboard, Files, and AIDT. Revoking any source immediately marks dependent steps & artifacts needs_review."
                : "从深度研究、访谈、问卷、实时转录、白板、文件与 AIDT 挂载带 SHA-256 校验的证据引用；撤回任一来源立即触发下游步骤与产物 needs_review 级联。"}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {WORKSPACEX_EVIDENCE_MODULES.map((mod) => (
            <div
              key={mod.key}
              className="flex flex-col justify-between gap-2 rounded-card border border-border bg-background p-3 text-12"
            >
              <div>
                <div className="flex items-center justify-between">
                  <strong className="text-12 font-semibold">{resolveBilingualText(mod.label, locale)}</strong>
                  <a
                    href={mod.href}
                    className="text-primary transition-colors hover:text-card-foreground"
                    aria-label={mod.href}
                  >
                    <ExternalLink aria-hidden className="h-3.5 w-3.5" />
                  </a>
                </div>
                <p className="mt-1 line-clamp-2 text-11 text-muted-foreground">
                  {resolveBilingualText(mod.sampleTitle, locale)}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid={`evidence-pick-module-${mod.key}`}
                onClick={() => onPickWorkspaceModuleEvidence(mod.key, targetStepCode)}
              >
                <FilePlus aria-hidden className="h-3.5 w-3.5" />
                {isEn ? `Attach to ${targetStepCode}` : `挂载至 ${targetStepCode}`}
              </Button>
            </div>
          ))}
        </div>

        <div className="space-y-2 pt-2" data-testid="deliverables-evidence-list">
          {evidenceRegistry.map((ev) => {
            const isRevoked = ev.ref.revokedAt !== null;
            return (
              <div
                key={ev.id}
                data-testid="deliverables-evidence-row"
                className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-background px-3 py-2 text-12"
              >
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-11 text-primary">{ev.ref.assetId}</span>
                    <strong>{resolveBilingualText(ev.title, locale)}</strong>
                    <span className="font-mono text-10 text-muted-foreground">
                      steps: {ev.linkedStepCodes.join(", ")}
                    </span>
                    {isRevoked && (
                      <span
                        data-testid="evidence-revoked-badge"
                        className="rounded-sm bg-muted px-1.5 py-0.5 text-10 font-semibold text-warning"
                      >
                        {isEn ? "REVOKED -> needs_review" : "来源已撤回 -> 触发 needs_review"}
                      </span>
                    )}
                  </div>
                  <p className="text-11 text-muted-foreground">{ev.ref.excerptPreview}</p>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant={isRevoked ? "outline" : "ghost"}
                  data-testid={`evidence-revoke-btn-${ev.ref.assetId.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`}
                  onClick={() => onToggleSourceRevocation(ev.ref.assetId, !isRevoked)}
                >
                  {isRevoked
                    ? isEn
                      ? "Restore Source"
                      : "恢复证据源"
                    : isEn
                      ? "Revoke Source (Cascade)"
                      : "撤回来源（触发级联重审）"}
                </Button>
              </div>
            );
          })}
        </div>
      </Card>

      {/* 2. Deliverable Submission & Natural-Person Independent Review (AT-06) */}
      <Card className="flex flex-col gap-4 p-5" data-testid="deliverables-submission-gate">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-16 font-semibold">
              <ShieldCheck aria-hidden className="h-4 w-4 text-primary" />
              {isEn
                ? "Step Submission & Natural-Person Anti-Self-Review Gate (AT-06)"
                : "步骤交付物提交与自然人独立复核防自审门禁 (AT-06)"}
            </h3>
            <p className="text-12 text-muted-foreground">
              {isEn
                ? `Current actor: ${actor.displayName} (naturalPersonId: ${actor.naturalPersonId}). Approving your own submission returns 403 SELF_REVIEW.`
                : `当前操作人：${actor.displayName}（自然人标识 ${actor.naturalPersonId}）。同一自然人自审将物理触发 403 SELF_REVIEW 拒绝。`}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="flex flex-col gap-1 text-12">
            <span className="text-muted-foreground">{isEn ? "Target Brain Step" : "选择提交步骤"}</span>
            <select
              value={targetStepCode}
              onChange={(e) => setTargetStepCode(e.target.value as BrainStepCode)}
              data-testid="deliverables-step-select"
              className="h-9 rounded-control border border-border bg-background px-2.5 font-mono text-12 text-card-foreground"
            >
              {snapshot.selectedStepCodes.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-12 md:col-span-2">
            <span className="text-muted-foreground">{isEn ? "Deliverable Markdown Summary" : "交付物正文摘要"}</span>
            <div className="flex gap-2">
              <Input
                value={deliverableMarkdown}
                onChange={(e) => setDeliverableMarkdown(e.target.value)}
                data-testid="deliverables-markdown-input"
              />
              <Button
                type="button"
                size="sm"
                variant="primary"
                data-testid="deliverables-submit-step-btn"
                onClick={() => void handleSubmitStep()}
              >
                <FileCheck2 aria-hidden className="h-3.5 w-3.5" />
                {isEn ? "Package & Submit" : "封装并提交复核"}
              </Button>
            </div>
          </label>
        </div>

        {reviewAlert && (
          <div
            role="alert"
            data-testid="deliverables-review-error"
            className="flex items-center gap-2 rounded-card border border-destructive bg-muted p-3 text-12 text-destructive"
          >
            <ShieldAlert aria-hidden className="h-4 w-4 shrink-0" />
            <span>{reviewAlert}</span>
          </div>
        )}

        {artifacts.length > 0 && (
          <div className="space-y-1.5" data-testid="deliverables-artifacts-list">
            {artifacts.map((art) => (
              <div
                key={art.artifactId}
                data-testid="deliverables-artifact-row"
                className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-background px-3 py-2 text-12"
              >
                <div>
                  <span className="font-mono text-11 text-primary">
                    {art.artifactId} (r{art.artifactRev})
                  </span>{" "}
                  · <strong>{resolveBilingualText(art.title, locale)}</strong>
                </div>
                {art.needsReview && (
                  <span
                    data-testid="artifact-needs-review-badge"
                    className="rounded-sm bg-muted px-2 py-0.5 text-10 font-semibold text-warning"
                  >
                    needs_review
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2" data-testid="deliverables-submissions-list">
          {submissions.map((sub) => (
            <div
              key={sub.submissionId}
              data-testid="deliverables-submission-row"
              className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-background p-3 text-12"
            >
              <div>
                <strong className="font-mono">
                  {sub.brainStepCode} · attempt #{sub.attempt} · {sub.status}
                </strong>
                <p className="text-11 text-muted-foreground">
                  {isEn
                    ? `Submitter NP: ${sub.submitterNaturalPersonId} · Digest: ${sub.deliverableDigest.slice(0, 14)}...`
                    : `提交自然人：${sub.submitterNaturalPersonId} · 校验摘要：${sub.deliverableDigest.slice(0, 14)}...`}
                </p>
              </div>
              {sub.status === "submitted" && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    data-testid="deliverables-accept-submission-btn"
                    onClick={() => void handleReviewDecision(sub.submissionId, "accept", sub.deliverableDigest)}
                  >
                    {isEn ? "Independent Accept" : "独立复核通过"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="deliverables-return-submission-btn"
                    onClick={() => void handleReviewDecision(sub.submissionId, "return", sub.deliverableDigest)}
                  >
                    {isEn ? "Return for Revision" : "退回修订"}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* 3. Zero-Leak Blank Method Template Export (AT-16) */}
      <Card className="flex flex-col gap-3 p-5" data-testid="deliverables-blank-template-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-16 font-semibold">
              {isEn
                ? "Zero-Leak Blank Method Template Sanitizer & Export (AT-16)"
                : "零客户信息泄漏空白咨询方法模板导出 (AT-16)"}
            </h3>
            <p className="text-12 text-muted-foreground">
              {isEn
                ? "Strips all client names, member IDs, sticky notes, quotes, evidence, and progress — keeping only topological steps & role slots."
                : "物理剥离全部客户名称、项目成员账号、便利贴原文、访谈引语与证据，仅导出方法拓扑步骤与角色槽位。"}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="deliverables-export-blank-template-btn"
            onClick={() => void handleExportBlankClick()}
          >
            <Download aria-hidden className="h-3.5 w-3.5" />
            {isEn ? "Export Sanitized Blank JSON" : "导出脱敏空白方法模板 JSON"}
          </Button>
        </div>

        {exportedTemplate && (
          <pre
            data-testid="deliverables-blank-template-json"
            className="max-h-56 overflow-auto rounded-control border border-border bg-muted p-3 font-mono text-11 text-card-foreground"
          >
            {JSON.stringify(exportedTemplate, null, 2)}
          </pre>
        )}
      </Card>
    </div>
  );
}

export { BrainDecisionsView, type DecisionsViewProps } from "./decisions-view";
