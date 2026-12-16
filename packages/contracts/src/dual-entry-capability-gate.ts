/**
 * Dual-Entry (Desktop & Browser) Unified Capability Gate Contract.
 *
 * Pure, deterministic, fail-closed gate unifying execution eligibility across:
 * - Entry surfaces: `desktop` | `browser`
 * - Product features: `skill` | `mcp` | `digital-expert` | `aidt`
 * - Execution targets: `local` | `cloud`
 *
 * Core invariants:
 * 1. `browser` + `local` ALWAYS fails closed (`BROWSER_LOCAL_EXECUTION_UNSUPPORTED`)
 *    and NEVER silently falls back to cloud.
 * 2. `desktop` + `local` requires BOTH `localRuntimeReady === true` AND
 *    `requiredModelInstalled === true` (fail closed on false/unknown, NEVER
 *    silently falls back to cloud).
 * 3. `desktop` or `browser` + `cloud` delegates strictly to
 *    `evaluateAidtCloudSelection` (enforcing A/B/C/D explicit user consent,
 *    verified authorization, structured authorization binding, privacy lock,
 *    budget fail-closed, and zero silent fallback).
 */
import { z } from "zod";
import {
  AidtCloudPolicyDecisionReasonSchema,
  AidtCloudPolicyDecisionSchema,
  AidtCloudPolicyRequestSchema,
  AidtCloudVisibilityBadgeSchema,
  evaluateAidtCloudSelection,
  type AidtCloudPolicyDecisionReason,
} from "./aidt-cloud-policy";
import type { ModelRoutingPolicy } from "./runtime-execution";

export const DualEntrySurfaceSchema = z.enum(["desktop", "browser"]);
export type DualEntrySurface = z.infer<typeof DualEntrySurfaceSchema>;

export const DualEntryFeatureSchema = z.enum([
  "skill",
  "mcp",
  "digital-expert",
  "aidt",
]);
export type DualEntryFeature = z.infer<typeof DualEntryFeatureSchema>;

export const DualEntryExecutionTargetSchema = z.enum(["local", "cloud"]);
export type DualEntryExecutionTarget = z.infer<
  typeof DualEntryExecutionTargetSchema
>;

export const DualEntryEffectiveTargetSchema = z.enum([
  "local",
  "cloud",
  "private",
  "blocked",
]);
export type DualEntryEffectiveTarget = z.infer<
  typeof DualEntryEffectiveTargetSchema
>;

export const DualEntryRecoveryActionSchema = z.enum([
  "none",
  "switch-to-desktop-or-select-cloud",
  "start-local-ollama",
  "download-local-model",
  "grant-explicit-cloud-authorization",
  "review-privacy-lock",
  "top-up-or-wait-budget",
]);
export type DualEntryRecoveryAction = z.infer<
  typeof DualEntryRecoveryActionSchema
>;

export const DualEntryGateReasonSchema = z.enum([
  "LOCAL_EXECUTION_ALLOWED",
  "BROWSER_LOCAL_EXECUTION_UNSUPPORTED",
  "LOCAL_RUNTIME_NOT_RUNNING",
  "LOCAL_MODEL_NOT_INSTALLED",
  "CLOUD_REQUEST_REQUIRED",
  ...AidtCloudPolicyDecisionReasonSchema.options,
]);
export type DualEntryGateReason = z.infer<typeof DualEntryGateReasonSchema>;

export const DualEntryFeatureAccessRequestSchema = z
  .object({
    entrySurface: DualEntrySurfaceSchema,
    feature: DualEntryFeatureSchema,
    executionTarget: DualEntryExecutionTargetSchema,
    localRuntimeReady: z.boolean().optional(),
    requiredModelInstalled: z.boolean().optional(),
    cloudRequest: AidtCloudPolicyRequestSchema.optional(),
  })
  .strict();
export type DualEntryFeatureAccessRequest = z.infer<
  typeof DualEntryFeatureAccessRequestSchema
>;

export const DualEntryFeatureAccessDecisionSchema = z
  .object({
    allowed: z.boolean(),
    entrySurface: DualEntrySurfaceSchema,
    feature: DualEntryFeatureSchema,
    requestedTarget: DualEntryExecutionTargetSchema,
    effectiveTarget: DualEntryEffectiveTargetSchema,
    reason: DualEntryGateReasonSchema,
    recoveryAction: DualEntryRecoveryActionSchema,
    visibilityBadge: AidtCloudVisibilityBadgeSchema,
    visibilityLabel: z.string().min(1),
    silentCloudFallbackBlocked: z.boolean(),
    cloudDecision: AidtCloudPolicyDecisionSchema.optional(),
  })
  .strict();
export type DualEntryFeatureAccessDecision = z.infer<
  typeof DualEntryFeatureAccessDecisionSchema
>;

function mapCloudDenialToRecoveryAction(
  reason: AidtCloudPolicyDecisionReason,
): DualEntryRecoveryAction {
  if (
    reason === "PRIVACY_LOCK_BLOCKED" ||
    reason === "PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN" ||
    reason === "PRIVACY_LOCK_SENSITIVITY_STATE_UNKNOWN"
  ) {
    return "review-privacy-lock";
  }
  if (
    reason === "BUDGET_STATE_UNKNOWN" ||
    reason === "MONTHLY_BUDGET_EXHAUSTED"
  ) {
    return "top-up-or-wait-budget";
  }
  return "grant-explicit-cloud-authorization";
}

export function evaluateDualEntryFeatureAccess(
  policy: ModelRoutingPolicy,
  input: DualEntryFeatureAccessRequest,
): DualEntryFeatureAccessDecision {
  const { entrySurface, feature, executionTarget } = input;

  // 1. Local execution target gate (NEVER silently falls back to cloud).
  if (executionTarget === "local") {
    if (entrySurface === "browser") {
      return {
        allowed: false,
        entrySurface,
        feature,
        requestedTarget: executionTarget,
        effectiveTarget: "blocked",
        reason: "BROWSER_LOCAL_EXECUTION_UNSUPPORTED",
        recoveryAction: "switch-to-desktop-or-select-cloud",
        visibilityBadge: "blocked-fail-closed",
        visibilityLabel: "浏览器端不支持本地执行（已拦截，禁静默回退云端）",
        silentCloudFallbackBlocked: true,
      };
    }

    if (input.localRuntimeReady !== true) {
      return {
        allowed: false,
        entrySurface,
        feature,
        requestedTarget: executionTarget,
        effectiveTarget: "blocked",
        reason: "LOCAL_RUNTIME_NOT_RUNNING",
        recoveryAction: "start-local-ollama",
        visibilityBadge: "blocked-fail-closed",
        visibilityLabel: "本地推理引擎未启动（已拦截，禁静默回退云端）",
        silentCloudFallbackBlocked: true,
      };
    }

    if (input.requiredModelInstalled !== true) {
      return {
        allowed: false,
        entrySurface,
        feature,
        requestedTarget: executionTarget,
        effectiveTarget: "blocked",
        reason: "LOCAL_MODEL_NOT_INSTALLED",
        recoveryAction: "download-local-model",
        visibilityBadge: "blocked-fail-closed",
        visibilityLabel: "所需本地模型未安装（已拦截，禁静默回退云端）",
        silentCloudFallbackBlocked: true,
      };
    }

    return {
      allowed: true,
      entrySurface,
      feature,
      requestedTarget: executionTarget,
      effectiveTarget: "local",
      reason: "LOCAL_EXECUTION_ALLOWED",
      recoveryAction: "none",
      visibilityBadge: "local-default",
      visibilityLabel: "本地默认（零外发）",
      silentCloudFallbackBlocked: false,
    };
  }

  // 2. Cloud execution target gate (desktop or browser): strictly delegates to evaluateAidtCloudSelection.
  if (!input.cloudRequest) {
    return {
      allowed: false,
      entrySurface,
      feature,
      requestedTarget: executionTarget,
      effectiveTarget: "blocked",
      reason: "CLOUD_REQUEST_REQUIRED",
      recoveryAction: "grant-explicit-cloud-authorization",
      visibilityBadge: "blocked-fail-closed",
      visibilityLabel: "缺少显式云端授权请求（Fail-Closed）",
      silentCloudFallbackBlocked: false,
    };
  }

  const cloudDecision = evaluateAidtCloudSelection(policy, input.cloudRequest);

  if (cloudDecision.allowed) {
    return {
      allowed: true,
      entrySurface,
      feature,
      requestedTarget: executionTarget,
      effectiveTarget: cloudDecision.target,
      reason: cloudDecision.reason,
      recoveryAction: "none",
      visibilityBadge: cloudDecision.visibilityBadge,
      visibilityLabel: cloudDecision.visibilityLabel,
      silentCloudFallbackBlocked: false,
      cloudDecision,
    };
  }

  return {
    allowed: false,
    entrySurface,
    feature,
    requestedTarget: executionTarget,
    effectiveTarget: "blocked",
    reason: cloudDecision.reason,
    recoveryAction: mapCloudDenialToRecoveryAction(cloudDecision.reason),
    visibilityBadge: cloudDecision.visibilityBadge,
    visibilityLabel: cloudDecision.visibilityLabel,
    silentCloudFallbackBlocked:
      input.cloudRequest.selectionMode === "silent-fallback",
    cloudDecision,
  };
}
