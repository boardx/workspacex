/**
 * WorkspaceX Local AI Runtime 2.0 — Unified Execution Layer Contract.
 *
 * Single source of truth for local, hybrid, private, and cloud capability
 * invocation schemas and deterministic egress policy evaluation shared
 * across Desktop (Rust workspacex-core) and Browser (apps/web).
 */
import { z } from "zod";

export const ExecutionModeSchema = z.enum([
  "local-only",
  "hybrid-ai",
  "private-ai",
  "cloud-only",
]);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const ExecutionTargetSchema = z.enum(["local", "cloud", "private"]);
export type ExecutionTarget = z.infer<typeof ExecutionTargetSchema>;

export const UnifiedCapabilityInvokeRequestSchema = z
  .object({
    capability: z.string().min(1),
    executionMode: ExecutionModeSchema.default("local-only"),
    cloudAuthorized: z.boolean().default(false),
    preferredModelId: z.string().min(1).optional(),
    cloudEndpoint: z.string().min(1).optional(),
    cloudModel: z.string().min(1).optional(),
    input: z.record(z.unknown()).default({}),
    traceId: z.string().min(1).optional(),
  })
  .strict();
export type UnifiedCapabilityInvokeRequest = z.infer<
  typeof UnifiedCapabilityInvokeRequestSchema
>;
export type UnifiedCapabilityInvokeRequestInput = z.input<
  typeof UnifiedCapabilityInvokeRequestSchema
>;

export const ExecutionProvenanceSchema = z
  .object({
    timestamp: z.string().min(1),
    executionMode: ExecutionModeSchema,
    actualTarget: ExecutionTargetSchema,
    fallbackTriggered: z.boolean(),
    cloudAuthorized: z.boolean(),
    modelId: z.string().min(1),
    modelVersion: z.string().min(1),
    backend: z.string().min(1),
  })
  .strict();
export type ExecutionProvenance = z.infer<typeof ExecutionProvenanceSchema>;

export const UnifiedCapabilityInvokeResponseSchema = z
  .object({
    ok: z.boolean(),
    capability: z.string().min(1),
    output: z.record(z.unknown()).optional(),
    provenance: ExecutionProvenanceSchema.optional(),
    memory: z.record(z.unknown()).optional(),
    latencyMs: z.number().nonnegative(),
    errorCode: z.string().min(1).optional(),
    errorMessage: z.string().optional(),
  })
  .strict();
export type UnifiedCapabilityInvokeResponse = z.infer<
  typeof UnifiedCapabilityInvokeResponseSchema
>;

export type ExecutionPolicyReason =
  | "LOCAL_ONLY_ZERO_EGRESS"
  | "HYBRID_LOCAL_FIRST_WITH_FALLBACK"
  | "CLOUD_AUTHORIZATION_REQUIRED"
  | "CLOUD_ENDPOINT_UNCONFIGURED"
  | "PRIVATE_AI_DIRECT"
  | "CLOUD_ONLY_DIRECT";

export interface ExecutionPolicyDecision {
  readonly mode: ExecutionMode;
  readonly primaryTarget: ExecutionTarget | null;
  readonly fallbackTarget: ExecutionTarget | null;
  readonly allowLocal: boolean;
  readonly allowCloudEgress: boolean;
  readonly allowed: boolean;
  readonly reason: ExecutionPolicyReason;
}

/**
 * Pure, deterministic policy evaluator for unified AI execution routing.
 *
 * Guarantees:
 * - `local-only` NEVER permits cloud egress even if `cloudAuthorized === true`.
 * - `hybrid-ai` tries local first; cloud fallback is permitted ONLY when
 *   `cloudAuthorized === true && hasCloudEndpoint === true`.
 * - `private-ai` routes directly to the configured private organization server.
 * - `cloud-only` routes directly to cloud only when authorized and configured.
 */
export function evaluateExecutionPolicy(
  mode: ExecutionMode,
  cloudAuthorized: boolean,
  hasCloudEndpoint: boolean,
): ExecutionPolicyDecision {
  switch (mode) {
    case "local-only":
      return {
        mode,
        primaryTarget: "local",
        fallbackTarget: null,
        allowLocal: true,
        allowCloudEgress: false,
        allowed: true,
        reason: "LOCAL_ONLY_ZERO_EGRESS",
      };

    case "hybrid-ai":
      if (!cloudAuthorized) {
        return {
          mode,
          primaryTarget: "local",
          fallbackTarget: null,
          allowLocal: true,
          allowCloudEgress: false,
          allowed: true,
          reason: "CLOUD_AUTHORIZATION_REQUIRED",
        };
      }
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: "local",
          fallbackTarget: null,
          allowLocal: true,
          allowCloudEgress: false,
          allowed: true,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "local",
        fallbackTarget: "cloud",
        allowLocal: true,
        allowCloudEgress: true,
        allowed: true,
        reason: "HYBRID_LOCAL_FIRST_WITH_FALLBACK",
      };

    case "private-ai":
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "private",
        fallbackTarget: null,
        allowLocal: false,
        allowCloudEgress: true,
        allowed: true,
        reason: "PRIVATE_AI_DIRECT",
      };

    case "cloud-only":
      if (!cloudAuthorized) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_AUTHORIZATION_REQUIRED",
        };
      }
      if (!hasCloudEndpoint) {
        return {
          mode,
          primaryTarget: null,
          fallbackTarget: null,
          allowLocal: false,
          allowCloudEgress: false,
          allowed: false,
          reason: "CLOUD_ENDPOINT_UNCONFIGURED",
        };
      }
      return {
        mode,
        primaryTarget: "cloud",
        fallbackTarget: null,
        allowLocal: false,
        allowCloudEgress: true,
        allowed: true,
        reason: "CLOUD_ONLY_DIRECT",
      };
  }
}
