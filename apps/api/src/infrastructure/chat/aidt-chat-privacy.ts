import type { TenantSession } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";

/** Internal aliases only. Both persisted UI messages and kernel history use this exact predicate. */
export function chatPrivacyVisible(messageAlias: string): string {
  if (!/^[a-z][a-z_]*$/u.test(messageAlias)) throw new Error("invalid internal SQL alias");
  const m = messageAlias;
  return `NOT EXISTS (SELECT 1 FROM aidt_chat_privacy privacy
    WHERE privacy.org_id=${m}.org_id AND privacy.thread_id=${m}.thread_id
      AND privacy.revoked_before IS NOT NULL AND (
        ${m}.created_at <= privacy.revoked_before OR
        (${m}.author_kind='agent' AND EXISTS (
          SELECT 1 FROM agent_runs privacy_run JOIN chat_messages privacy_input
            ON privacy_input.org_id=privacy_run.org_id AND privacy_input.id=privacy_run.input_message_id
          WHERE privacy_run.org_id=${m}.org_id AND privacy_run.id=${m}.agent_run_id
            AND privacy_input.created_at <= privacy.revoked_before))))`;
}

/** Trace taint follows the original input, including an output completed after revocation. */
export function runPrivacyVisible(runAlias: string): string {
  if (!/^[a-z][a-z_]*$/u.test(runAlias)) throw new Error("invalid internal SQL alias");
  return `NOT EXISTS (SELECT 1 FROM aidt_chat_privacy privacy
    WHERE privacy.org_id=${runAlias}.org_id AND privacy.thread_id=${runAlias}.thread_id
      AND privacy.revoked_before IS NOT NULL AND EXISTS (
        SELECT 1 FROM chat_messages privacy_input WHERE privacy_input.org_id=${runAlias}.org_id
          AND privacy_input.id=${runAlias}.input_message_id AND privacy_input.created_at <= privacy.revoked_before))`;
}

export async function chatPrivacyState(s: TenantSession, orgId: OrgId, threadId: string) {
  const row = (await s.query<{epoch:number;revoked_before:Date|string|null}>(
    "SELECT epoch,revoked_before FROM aidt_chat_privacy WHERE org_id=$1 AND thread_id=$2 FOR SHARE", [orgId,threadId])).rows[0];
  return row ? { privacyEpoch: row.epoch, privacyWatermark: row.revoked_before === null ? null : new Date(row.revoked_before).toISOString() } : {};
}
