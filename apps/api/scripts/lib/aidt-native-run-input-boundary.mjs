import ts from 'typescript';
export const AIDT_NATIVE_RUN_INPUT_PATH='src/infrastructure/agent-run/pg-aidt-native-run-input-repository.ts';
/** Narrow internal lookup; raw content can only enter the run-bound stage service, not an API return. */
export function checkAidtNativeRunInput(source){
 const ast=ts.createSourceFile(AIDT_NATIVE_RUN_INPUT_PATH,source,ts.ScriptTarget.Latest,true),calls=[],returns=[],errors=[];
 const compact=n=>n?.getText(ast).replace(/\s+/g,'');
 function visit(n){if(ts.isCallExpression(n))calls.push(n);if(ts.isReturnStatement(n))returns.push(n);ts.forEachChild(n,visit);}visit(ast);
 const query=calls.filter(n=>compact(n.expression)==='s.query'),tenant=calls.filter(n=>compact(n.expression)==='this.db.withTenant');
 if(calls.length!==2||query.length!==1||tenant.length!==1||compact(tenant[0]?.arguments[0])!=='orgId')errors.push('sole tenant-bound read required');
 const literal=query[0]?.arguments[0],sql=literal&&ts.isStringLiteralLike(literal)?literal.text.replace(/\s+/g,' ').trim():'';
 const attachment="EXISTS (SELECT 1 FROM chat_message_attachments a WHERE a.org_id=m.org_id AND a.thread_id=m.thread_id AND a.message_id=m.id AND a.id=$3 AND a.cancelled_at IS NULL AND a.mime IN ('audio/wav','audio/x-wav','audio/wave','audio/mpeg') AND COALESCE(m.visibility_scope,t.visibility_scope)='plenary' AND NOT EXISTS (SELECT 1 FROM aidt_chat_privacy p WHERE p.org_id=t.org_id AND p.thread_id=t.id AND p.revoked_before >= m.created_at)) AS shared_audio";
 if(!sql.startsWith('SELECT m.author_id AS user_id,t.project_id,r.thread_id,m.id AS message_id,m.body AS message,s.selector_json AS selector,r.agent_id,r.agent_version_id, '+attachment+' FROM agent_runs r JOIN chat_threads t '))errors.push('only bound original input projection allowed');
 const required=["t.org_id=r.org_id AND t.id=r.thread_id","t.visibility_scope='plenary' AND t.ownership_layer='project' AND NOT t.agent_private AND t.group_id IS NULL",
 'JOIN aidt_run_context_snapshots s ON s.org_id=r.org_id AND s.run_id=r.id','s.selector_hash=r.aidt_selector_hash AND s.input_message_id=r.input_message_id AND s.thread_id=r.thread_id AND s.project_id=t.project_id',
 'JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id AND m.thread_id=r.thread_id',"m.author_kind='human' AND m.author_id=s.requested_by AND NOT m.raw_transcript",
 "WHERE r.org_id=$1 AND r.id=$2 AND r.status='running' AND r.runtime_profile='native-v1' AND r.cancel_requested_at IS NULL AND r.lease_expires_at>now()"];
 if(required.some(part=>!sql.includes(part))||/;|--|\/\*|\b(?:OR|UNION|INSERT|UPDATE|DELETE)\b/i.test(sql)||!sql.endsWith('r.lease_expires_at>now()')||compact(query[0]?.arguments[1])!=='[orgId,runId,attachmentId??null]')errors.push('run, actor, snapshot, shared thread and live lease binding required');
 if(returns.length!==2||returns.some(n=>!['this.db.withTenant(orgId,asyncs=>{','rows.rows[0]'].some(prefix=>compact(n.expression)?.startsWith(prefix))))errors.push('only internal first-row consumption allowed');
 return errors;
}
