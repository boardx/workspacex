import ts from "typescript";

export const AIDT_NATIVE_AGENT_PATH = "src/infrastructure/agent/pg-aidt-native-agent-repository.ts";

// This adapter returns only the provisioned ID / a trust decision, never Skill
// content or arbitrary Agent configuration. Its reads are authority metadata.
export function checkAidtNativeAgent(source, controller) {
  const ast = ts.createSourceFile(AIDT_NATIVE_AGENT_PATH, source, ts.ScriptTarget.Latest, true);
  const queries = [];
  const tenantCalls = [];
  const errors = [];
  const compact = node => node?.getText(ast).replace(/\s+/gu, "");
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      if (node.expression.name.text === "query") queries.push(node);
      if (node.expression.name.text === "withTenant") tenantCalls.push(node);
      if (node.expression.name.text === "withoutTenant") errors.push("unscoped tenant read");
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (queries.length !== 2 || tenantCalls.length !== 2) errors.push("only the two metadata reads are admitted");
  if (tenantCalls.some(call => !["toOrgId(actor.orgId)", "toOrgId(orgId)"].includes(compact(call.arguments[0])))) errors.push("authenticated tenant required");
  const sql = queries.map(call => {
    const node = call.arguments[0];
    if (ts.isStringLiteralLike(node)) return node.text.replace(/\s+/gu, " ").trim();
    if (!ts.isTemplateExpression(node) || node.templateSpans.some(span =>
      !ts.isIdentifier(span.expression) || !["PUBLISHED_AGENT_IN_SCOPE", "PUBLISHED_AGENT_ENABLED", "ACTIVE_AGENT_VERSION"].includes(span.expression.text))) return "";
    return node.getText(ast).slice(1,-1).replace(/\s+/gu, " ").trim();
  });
  if (!sql[0]?.startsWith("SELECT m.version_id FROM thread_skill_mounts m JOIN skill_versions v")
    || !sql[0].includes("v.id=m.version_id AND v.org_id IS NULL AND v.published")
    || !sql[0].includes("sk.id=m.skill_id JOIN ai_catalog_publications pub ON pub.kind='skill' AND pub.entity_id=sk.id AND pub.version_id=v.id WHERE sk.status='enabled' AND m.org_id=$1 AND m.thread_id=$2 AND m.removed_at IS NULL AND sk.stable_name=$3")
    || compact(queries[0]?.arguments[1]) !== "[actor.orgId,input.threadId,step.skill]") errors.push("exact authorized thread and Skill version required");
  if (!sql[1]?.startsWith("SELECT a.stable_name,v.catalog_source,v.instruction_digest,v.skill_version_ids FROM agents a")
    || !sql[1].includes("v.agent_id=a.id AND v.org_id IS NOT DISTINCT FROM a.org_id")
    || !sql[1].includes("WHERE ${PUBLISHED_AGENT_IN_SCOPE} AND a.id=$2 AND ${PUBLISHED_AGENT_ENABLED} AND a.published_version_id IS NOT NULL")
    || !sql[1].includes("v.id=COALESCE($3,${ACTIVE_AGENT_VERSION}) AND v.published_at IS NOT NULL")
    || !sql[1].includes("m.org_id=$1 AND m.removed_at IS NULL AND m.version_id = ANY(v.skill_version_ids)")
    || compact(queries[1]?.arguments[1]) !== "[orgId,agentId,agentVersionId??null]") errors.push("published Agent identity and pinned version required");
  if (sql.some(text => /\b(?:UNION|SELECT\s+\*)\b/iu.test(text))) errors.push("no expanded row disclosure");
  const tables = sql.flatMap(text => [...text.matchAll(/\b(?<!DISTINCT )(?:FROM|JOIN)\s+(\w+)/giu)].map(match => match[1]));
  if (tables.some(table => !["ai_catalog_publications", "thread_skill_mounts", "skill_versions", "skills", "agents", "agent_versions"].includes(table))) errors.push("authority metadata tables only");
  const authorize = controller.indexOf("await this.service.entityThread(");
  const provision = controller.indexOf("await this.nativeAgents?.ensure(");
  if (authorize < 0 || provision < authorize) errors.push("project/entity authorization must precede provision");
  return errors;
}
