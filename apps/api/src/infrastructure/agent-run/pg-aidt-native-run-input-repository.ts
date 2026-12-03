import type {DatabasePort} from "../../application/ports/database.port";
import type {OrgId} from "../../domain/org-id";
import type {AidtNativeRunInput,AidtNativeRunInputRepository} from "../../application/agent-run/standard-aidt-tool";
/** Internal, tenant-scoped execution facts only. The callback authorizes run/lease first;
 * application orchestration rechecks managed identity, canonical thread, and stage permissions. */
export class PgAidtNativeRunInputRepository implements AidtNativeRunInputRepository {
 constructor(private db:DatabasePort){}
 hasSharedAudio(orgId:OrgId, runId:string, attachmentId:string) {
  return this.db.withTenant(orgId, async s => {
   const result = await s.query(`SELECT 1 FROM agent_runs r
    JOIN chat_message_attachments a ON (a.org_id,a.thread_id,a.message_id)=(r.org_id,r.thread_id,r.input_message_id)
    JOIN chat_messages m ON (m.org_id,m.thread_id,m.id)=(a.org_id,a.thread_id,a.message_id)
    JOIN chat_threads t ON (t.org_id,t.id)=(m.org_id,m.thread_id)
    WHERE r.org_id=$1 AND r.id=$2 AND a.id=$3 AND a.cancelled_at IS NULL
      AND t.ownership_layer='project' AND NOT t.agent_private AND t.group_id IS NULL
      AND t.visibility_scope='plenary' AND COALESCE(m.visibility_scope,t.visibility_scope)='plenary'
      AND m.author_kind='human' AND NOT m.raw_transcript`,[orgId,runId,attachmentId]);
   return result.rows.length > 0;
  });
 }
 read(orgId:OrgId,runId:string):Promise<AidtNativeRunInput|undefined>{
  return this.db.withTenant(orgId,async s=>{
   const rows=await s.query<AidtNativeRunInput>(`
    SELECT m.author_id AS user_id,t.project_id,r.thread_id,m.id AS message_id,m.body AS message,s.selector_json AS selector,r.agent_id,r.agent_version_id
    FROM agent_runs r JOIN chat_threads t ON t.org_id=r.org_id AND t.id=r.thread_id
      AND t.visibility_scope='plenary' AND t.ownership_layer='project' AND NOT t.agent_private AND t.group_id IS NULL
    JOIN aidt_run_context_snapshots s ON s.org_id=r.org_id AND s.run_id=r.id
      AND s.selector_hash=r.aidt_selector_hash AND s.input_message_id=r.input_message_id AND s.thread_id=r.thread_id AND s.project_id=t.project_id
    JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id AND m.thread_id=r.thread_id
      AND m.author_kind='human' AND m.author_id=s.requested_by AND NOT m.raw_transcript
    WHERE r.org_id=$1 AND r.id=$2 AND r.status='running' AND r.runtime_profile='native-v1' AND r.cancel_requested_at IS NULL AND r.lease_expires_at>now()`,[orgId,runId]);
   return rows.rows[0];
  });
 }
}
