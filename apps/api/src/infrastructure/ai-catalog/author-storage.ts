import type { TenantSession } from "../../application/ports/database.port";
import type { z } from "zod";
import * as C from "@repo/contracts/ai-catalog-admin";
import { randomUUID } from "node:crypto";

export async function catalogSetActor(s: TenantSession, actor: string) {
  await s.query("SELECT set_config('app.current_user_id',$1,true)", [actor]);
}
export async function catalogRequireAuthor(
  s: TenantSession,
  org: string,
  kind: string,
  id: string,
  actor: string,
) {
  const table = kind === "agent" ? "agents" : "skills";
  const rows = await s.query(
    `SELECT id FROM ${table} WHERE org_id IS NOT DISTINCT FROM NULLIF($1,'org-platform') AND id=$2
      AND (creator_id=$3 OR (creator_id IS NULL AND $1='org-platform')) FOR UPDATE`,
    [org, id, actor],
  );
  if (!rows.rows.length) throw new Error("CATALOG_ENTRY_NOT_FOUND");
}
// JSON timestamp serialization preserves timezone offsets for API clients.
export const reviewAuditSql = `jsonb_build_object('submittedAt',submitted_at,'reviewedAt',reviewed_at,'reviewedBy',reviewed_by,'rejectionReason',rejection_reason)`;
const fields =
  'id,org_id AS "orgId",kind,entity_id AS "entityId",version_id AS "versionId",submitted_by AS "submittedBy",status,definition, to_jsonb(submitted_at) AS "submittedAt",to_jsonb(reviewed_at) AS "reviewedAt",reviewed_by AS "reviewedBy",rejection_reason AS "rejectionReason"';
export async function catalogSubmit(
  s: TenantSession,
  org: string,
  kind: string,
  id: string,
  version: string,
  actor: string,
  definition: z.infer<typeof C.Write>,
) {
  const submitted = await s.query(
    `INSERT INTO ai_catalog_submissions(id,org_id,kind,entity_id,version_id,submitted_by,status,definition)
    VALUES($1,$2,$3,$4,$5,$6,'pending',$7::jsonb) ON CONFLICT(org_id,kind,entity_id,version_id) DO NOTHING RETURNING id`,
    [randomUUID(), org, kind, id, version, actor, JSON.stringify(definition)],
  );
  if (!submitted.rows.length) {
    const previous = await s.query<{ status: string }>(
      "SELECT status FROM ai_catalog_submissions WHERE org_id=$1 AND kind=$2 AND entity_id=$3 AND version_id=$4",
      [org, kind, id, version],
    );
    if (previous.rows[0]?.status !== "pending")
      throw new Error("CATALOG_VERSION_CONFLICT");
  }
}
export async function catalogReviews(s: TenantSession) {
  return (
    await s.query<z.infer<typeof C.Review>>(
      `SELECT ${fields} FROM ai_catalog_submissions ORDER BY (status='pending') DESC,submitted_at DESC,id`,
    )
  ).rows;
}
export async function catalogDecide(
  s: TenantSession,
  id: string,
  actor: string,
  decision: z.infer<typeof C.ReviewDecision>,
) {
  const row = (
    await s.query<z.infer<typeof C.Review>>(
      `UPDATE ai_catalog_submissions SET reviewed_at=now(),reviewed_by=$2,status=$3,rejection_reason=$4
    WHERE id=$1 AND status='pending' RETURNING ${fields}`,
      [
        id,
        actor,
        decision.decision === "approve" ? "approved" : "rejected",
        decision.decision === "return" ? decision.reason : null,
      ],
    )
  ).rows[0];
  if (!row) throw new Error("CATALOG_VERSION_CONFLICT");
  return row;
}
