import type {DatabasePort} from "../../application/ports/database.port";
import type {OrgId} from "../../domain/org-id";
import type {AidtNativeRunInput,AidtNativeRunInputRepository} from "../../application/agent-run/standard-aidt-tool";
/** Internal, tenant-scoped execution facts only. The callback authorizes run/lease first;
 * application orchestration rechecks managed identity, canonical thread, and stage permissions. */
export class PgAidtNativeRunInputRepository implements AidtNativeRunInputRepository {
 constructor(private db:DatabasePort){}
 read(orgId:OrgId,runId:string,attachmentId?:string):Promise<AidtNativeRunInput|undefined>{
  return this.db.withTenant(orgId,async s=>{
   const rows=await s.query<AidtNativeRunInput>(`
    SELECT m.author_id AS user_id,t.project_id,r.thread_id,m.id AS message_id,m.body AS message,s.selector_json AS selector,r.agent_id,r.agent_version_id,
      EXISTS (SELECT 1 FROM chat_message_attachments a WHERE a.org_id=m.org_id AND a.thread_id=m.thread_id AND a.message_id=m.id
        AND a.id=$3 AND a.cancelled_at IS NULL AND a.mime IN ('audio/wav','audio/x-wav','audio/wave','audio/mpeg')
        AND COALESCE(m.visibility_scope,t.visibility_scope)='plenary'
        AND NOT EXISTS (SELECT 1 FROM aidt_chat_privacy p WHERE p.org_id=t.org_id AND p.thread_id=t.id AND p.revoked_before >= m.created_at)) AS shared_audio
    FROM agent_runs r JOIN chat_threads t ON t.org_id=r.org_id AND t.id=r.thread_id
      AND t.visibility_scope='plenary' AND t.ownership_layer='project' AND NOT t.agent_private AND t.group_id IS NULL
    JOIN aidt_run_context_snapshots s ON s.org_id=r.org_id AND s.run_id=r.id
      AND s.selector_hash=r.aidt_selector_hash AND s.input_message_id=r.input_message_id AND s.thread_id=r.thread_id AND s.project_id=t.project_id
    JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id AND m.thread_id=r.thread_id
      AND m.author_kind='human' AND m.author_id=s.requested_by AND NOT m.raw_transcript
    WHERE r.org_id=$1 AND r.id=$2 AND r.status='running' AND r.runtime_profile='native-v1' AND r.cancel_requested_at IS NULL AND r.lease_expires_at>now()`,[orgId,runId,attachmentId ?? null]);
   return rows.rows[0];
  });
 }
}
