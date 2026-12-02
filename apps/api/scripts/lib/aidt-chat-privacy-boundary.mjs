import ts from 'typescript';
export const AIDT_CHAT_PRIVACY_PATH='src/infrastructure/chat/aidt-chat-privacy.ts';
/** This helper may return only SQL predicates and tenant-bound privacy metadata, never source content. */
export function checkAidtChatPrivacy(source){
 const errors=[],ast=ts.createSourceFile(AIDT_CHAT_PRIVACY_PATH,source,ts.ScriptTarget.Latest,true),queries=[];
 const compact=node=>node?.getText(ast).replace(/\s+/g,'');
 function visit(node){
  if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.name.text==='query')queries.push(node);
  ts.forEachChild(node,visit);
 }visit(ast);
 if(queries.length!==1)errors.push('privacy helper must have exactly one metadata lookup');
 const query=queries[0],literal=query?.arguments[0];
 if(!literal||!ts.isStringLiteralLike(literal)||literal.text.replace(/\s+/g,' ').trim()!=='SELECT epoch,revoked_before FROM aidt_chat_privacy WHERE org_id=$1 AND thread_id=$2 FOR SHARE'||compact(query.arguments[1])!=='[orgId,threadId]')errors.push('privacy metadata requires exact tenant/thread binding and shared lock');
 if(/\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b/u.test(source))errors.push('privacy projection must remain read-only');
 for(const name of ['chatPrivacyVisible','runPrivacyVisible','chatPrivacyState'])if(!source.includes(`export ${name==='chatPrivacyState'?'async ':''}function ${name}(`))errors.push(`missing scoped ${name}`);
 if(!source.includes('privacy_input.created_at <= privacy.revoked_before')||!source.includes('privacy_run.input_message_id'))errors.push('late output must follow original input revocation');
 const expected={
  chatPrivacyVisible:"NOT EXISTS (SELECT 1 FROM aidt_chat_privacy privacy WHERE privacy.org_id=@alias.org_id AND privacy.thread_id=@alias.thread_id AND privacy.revoked_before IS NOT NULL AND ( @alias.created_at <= privacy.revoked_before OR (@alias.author_kind='agent' AND EXISTS ( SELECT 1 FROM agent_runs privacy_run JOIN chat_messages privacy_input ON privacy_input.org_id=privacy_run.org_id AND privacy_input.id=privacy_run.input_message_id WHERE privacy_run.org_id=@alias.org_id AND privacy_run.id=@alias.agent_run_id AND privacy_input.created_at <= privacy.revoked_before))))",
  runPrivacyVisible:"NOT EXISTS (SELECT 1 FROM aidt_chat_privacy privacy WHERE privacy.org_id=@alias.org_id AND privacy.thread_id=@alias.thread_id AND privacy.revoked_before IS NOT NULL AND EXISTS ( SELECT 1 FROM chat_messages privacy_input WHERE privacy_input.org_id=@alias.org_id AND privacy_input.id=@alias.input_message_id AND privacy_input.created_at <= privacy.revoked_before))",
 };
 for(const [name,sql] of Object.entries(expected)){
  const fn=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name);
  const returns=fn?.body?.statements.filter(ts.isReturnStatement)??[];
  const value=returns[0]?.expression;
  if(returns.length!==1||!value||!ts.isTemplateExpression(value)){errors.push(name+' must return one fixed predicate');continue;}
  const allowed=name==='chatPrivacyVisible'?'m':'runAlias';
  const text=value.head.text+value.templateSpans.map(span=>'@alias'+span.literal.text).join('');
  if(value.templateSpans.some(span=>compact(span.expression)!==allowed)||text.replace(/\s+/g,' ').trim()!==sql)errors.push(name+' visibility predicate changed');
  if(!fn.getText(ast).includes('/^[a-z][a-z_]*$/u.test('))errors.push(name+' requires internal alias validation');
 }
 return errors;
}
