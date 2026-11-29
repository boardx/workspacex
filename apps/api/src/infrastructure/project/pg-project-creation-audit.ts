import type {DatabasePort} from '../../application/ports/database.port';
import type {OrgId} from '../../domain/org-id';
import {guard} from '../../application/security/permission-filter';
import * as C from '@repo/contracts/project-creation-audit';
/** Metadata only; returned guarded for the existing read.published project decision. No writes/backfill. */
export class PgProjectCreationAudit {
 constructor(private readonly db:DatabasePort){}
 async read(org:OrgId,projectId:string){
 return this.db.withTenant(org,async s=>{
  const project=await s.query('SELECT id FROM projects WHERE org_id=$1 AND id=$2',[org,projectId]);
  const rows=await s.query<{id:string;at:Date}>("SELECT id,at FROM provenance_events WHERE org_id=$1 AND target_kind='project' AND target_id=$2 AND type='project-created' ORDER BY at,id LIMIT 2",[org,projectId]);
  const value=!project.rows.length?null:rows.rows.length===1?C.Output.parse({projectId,status:'recorded',eventId:rows.rows[0]!.id,recordedAt:new Date(rows.rows[0]!.at).toISOString()}):C.Output.parse({projectId,status:rows.rows.length?'ambiguous':'missing',eventId:null,recordedAt:null});
  return guard({kind:'project',id:projectId},value);
 });
}
}
