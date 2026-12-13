/**
 * Workflow capability grants (org-admin surface) — view / grant / revoke `workflow_capability_grants`.
 *
 * ## Why this is needed
 *
 * WF04's pre-execution permission recheck (`effect-permission-recheck.ts`) reads
 * `workflow_capability_grants` by `(org, capabilityCategory)`: no row means default read-only
 * (`read` cap, ADR-120 decision #2). Built-in workflow write stages (e.g., W029's `persist`
 * needing `artifact.write` or `notify` needing `notify.inapp`) therefore stayed in
 * `blocked_permission` with no way to configure the table. This bundle provides that admin entry
 * while preserving default read-only semantics (revoke = delete row = return to default read-only).
 *
 * ## Grant granularity
 *
 * Grants are stored per `(org, capabilityCategory)`, not per workflow: granting `write` to
 * `artifact.write` authorizes every workflow in the org that uses it. The per-workflow catalog
 * breakdown only shows admins which workflow stages are affected; it is not a second per-workflow
 * grant layer.
 *
 * Only side-effect capability categories present in the built-in workflow catalog may be granted
 * (`UNKNOWN_CAPABILITY` otherwise). Every grant/revoke writes a `provenance_events` record
 * (`capability-updated` / `capability-disabled`, target = `capability` /
 * `workflow-capability:<category>`) in the same transaction.
 */
import { z } from "zod";
import { WorkflowSideEffectClass } from "./workflow-runtime";

/** Maximum side-effect cap an admin can grant (`none` is not grantable; use DELETE to revoke back to default `read`). */
export const GrantableSideEffectCap = z.enum(["read", "write", "external_send"]);

/** Prefix for audit target IDs — shared by both read and write sides. */
export const WORKFLOW_CAPABILITY_AUDIT_TARGET_PREFIX = "workflow-capability:";

export const WorkflowCapabilityGrantError = z.enum(["NOT_ORG_ADMIN", "UNKNOWN_CAPABILITY", "DEPENDENCY_UNAVAILABLE"]);

/** Current grant status for one capability category in the organization. */
export const WorkflowCapabilityGrant = z
  .object({
    capabilityCategory: z.string().min(1),
    /** `false` = no configured row; treated as default read-only. */
    configured: z.boolean(),
    authorized: z.boolean(),
    sideEffectCap: WorkflowSideEffectClass,
    updatedAt: z.string().nullable(),
    updatedBy: z.string().nullable(),
  })
  .strict();

/** A side-effect capability required by a built-in workflow (aggregated across all its stages). */
export const WorkflowCapabilityNeed = z
  .object({
    capabilityCategory: z.string().min(1),
    /** Highest side-effect level among stages of this workflow that use this capability. */
    requiredCap: WorkflowSideEffectClass,
    stageIds: z.array(z.string()),
  })
  .strict();

export const WorkflowCapabilityCatalogEntry = z
  .object({
    workflowId: z.string(),
    workflowKey: z.string(),
    title: z.string(),
    capabilities: z.array(WorkflowCapabilityNeed),
  })
  .strict();

export const WorkflowCapabilityAuditEntry = z
  .object({
    eventId: z.string(),
    capabilityCategory: z.string(),
    action: z.enum(["granted", "revoked"]),
    fromCap: WorkflowSideEffectClass,
    toCap: WorkflowSideEffectClass,
    actorId: z.string(),
    at: z.string(),
  })
  .strict();

export const operations = {
  /** Org admin only. Built-in workflow catalog, current org grants, and recent audit entries. */
  listWorkflowCapabilityGrants: {
    method: "GET",
    path: "/workflow-capability-grants",
    in: z.object({}).strict(),
    out: z
      .object({
        workflows: z.array(WorkflowCapabilityCatalogEntry),
        grants: z.array(WorkflowCapabilityGrant),
        audit: z.array(WorkflowCapabilityAuditEntry),
      })
      .strict(),
    err: ["NOT_ORG_ADMIN", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** Org admin only. Grant or adjust the side-effect cap for a capability category. */
  setWorkflowCapabilityGrant: {
    method: "PUT",
    path: "/workflow-capability-grants/:capabilityCategory",
    in: z.object({ sideEffectCap: GrantableSideEffectCap }).strict(),
    out: WorkflowCapabilityGrant,
    err: ["NOT_ORG_ADMIN", "UNKNOWN_CAPABILITY", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** Org admin only. Revoke = delete configured row, returning to default read-only. */
  revokeWorkflowCapabilityGrant: {
    method: "DELETE",
    path: "/workflow-capability-grants/:capabilityCategory",
    in: z.object({}).strict(),
    out: WorkflowCapabilityGrant,
    err: ["NOT_ORG_ADMIN", "UNKNOWN_CAPABILITY", "DEPENDENCY_UNAVAILABLE"] as const,
  },
} as const;
