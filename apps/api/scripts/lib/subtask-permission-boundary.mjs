import ts from "typescript";

/** Exact WX-T042 exception checks, executed by permission lint, not a generic bypass. */
export function checkSubtaskPermissionBoundary(path, source, controller, authorization) {
  const errors = [];
  const executor = path.endsWith("subtask-run-executor.ts");
  const allowed = new Set(executor ? ["agent_runs", "agent_versions"] : ["subtask_runs", "agent_runs", "agent_run_steps", "agent_artifacts", "agent_artifact_versions"]);
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const refs = /\b(?:FROM|JOIN|INTO|UPDATE)\s+(\w+)/gi;
  let statements = 0;
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      if (node.expression.name.text === "withoutTenant") errors.push("withoutTenant is forbidden");
      if (node.expression.name.text === "query") {
        statements++;
        const sql = node.arguments[0];
        if (!sql || !ts.isStringLiteralLike(sql)) errors.push("SQL must be a static literal");
        else {
          for (const match of sql.text.replace(/\bFOR\s+UPDATE\s+SKIP\s+LOCKED\b/gi, "").matchAll(refs)) {
            if (!allowed.has(match[1])) errors.push(`unexpected table ${match[1]}`);
          }
          if (!/\bINSERT\s+INTO\b/i.test(sql.text) && !/\b(?:r\.)?org_id\s*=\s*\$1\b/i.test(sql.text)) {
            errors.push("SQL lacks explicit tenant predicate");
          }
          if (/\bINSERT\s+INTO\b/i.test(sql.text) && !/\borg_id\b/.test(sql.text)) errors.push("INSERT lacks tenant column");
          if (!executor && /\b(?:UPDATE|INTO)\s+agent_runs\b/i.test(sql.text)) {
            errors.push("child store must not write parent lifecycle");
          }
          if (!executor && /\bFROM\s+agent_runs\b/i.test(sql.text)
            && (!/\bSELECT (?:(?:id,)?cancel_requested_at|cancel_requested_at,agent_version_id,skill_version_ids,model_provider,model_id|thread_id,cancel_requested_at) FROM agent_runs/i.test(sql.text)
              || !/\bid\s*(?:=\s*\$2|IN\s*\()/i.test(sql.text))) {
            errors.push("parent read must only inspect scoped cancellation identity");
          }
          if (executor && (
            !/v\.id\s*=\s*\$3\s+AND\s+v\.id\s*=\s*r\.agent_version_id\s+AND\s+v\.agent_id\s*=\s*r\.agent_id/i.test(sql.text)
            || !/WHERE\s+r\.org_id\s*=\s*\$1\s+AND\s+r\.id\s*=\s*\$2\s+AND\s+v\.published_at\s+IS\s+NOT\s+NULL/i.test(sql.text)
            || !source.includes("run.snapshot.agentVersionId")
          )) {
            errors.push("parent version join must be pinned and tenant-matched");
          }
        }
        let ancestor = node.parent;
        let tenantBound = false;
        while (ancestor) {
          if (ts.isCallExpression(ancestor) && ts.isPropertyAccessExpression(ancestor.expression)
            && ancestor.expression.getText(ast) === "this.db.withTenant"
            && ancestor.arguments[0]?.getText(ast) === "orgId") tenantBound = true;
          ancestor = ancestor.parent;
        }
        if (!tenantBound) errors.push("query is outside withTenant(orgId)");
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  if (!statements) errors.push("expected SQL statements were not inspected");
  if (executor) {
    if (!/executionMode:\s*["']text-only["']/.test(source)) errors.push("text-only execution required");
    const checkThread = node => {
      if(ts.isPropertyAssignment(node)&&node.name.getText(ast)==='threadId'&&node.initializer.getText(ast)!=='run.id')errors.push("parent remote thread must not be inherited");
      ts.forEachChild(node,checkThread);
    };checkThread(ast);
    if(!source.includes('signal:local.signal')||!source.includes('await this.store.bindRemoteRun(orgId,run.id,remoteRunId,remoteThreadId)'))errors.push('bounded transport and persisted child remote identity required');
  }
  if(!executor){
    const methods=new Map();
    function collectStore(node){if(ts.isMethodDeclaration(node))methods.set(node.name.getText(ast),node.getText(ast));ts.forEachChild(node,collectStore);}collectStore(ast);
    if(!methods.get('finish')?.includes('await this.readExecution(orgId,id)')||!methods.get('finish')?.includes('execution?.run.cancellation'))errors.push('late result cancellation fence required');
    const cancel=methods.get('cancel')??'';
    const lock=cancel.indexOf('SELECT cancel_requested_at FROM agent_runs WHERE org_id=$1 AND id=$2 FOR UPDATE');
    if(lock<0||lock>cancel.indexOf('SELECT * FROM subtask_runs'))errors.push('parent lock must precede child cancel lock');
  }
  const controllerAst = ts.createSourceFile("controller.ts", controller, ts.ScriptTarget.Latest, true);
  const methods = new Map();
  const collect = node => {
    if (ts.isMethodDeclaration(node) && node.body) methods.set(node.name.getText(controllerAst),node.body.getText(controllerAst));
    ts.forEachChild(node,collect);
  };
  collect(controllerAst);
  for (const [name, read, write] of [["listByParentRun","this.store.listByParentRun",false],["retry","this.store.get",true]]) {
    const body = methods.get(name) ?? "";
    const compact = body.replace(/\s/g, "");
    const auth = compact.indexOf(`awaitthis.authorizeParent(principal,runId,${write});`);
    const disclosure = compact.indexOf(read);
    if (auth < 0 || disclosure < auth) errors.push(`${name} must authorize parent before reading rows`);
  }
  const authBody = methods.get("authorizeParent") ?? "";
  if (!/await\s+authorizeSubtaskParent\(/.test(authBody) || !/throw new ServiceUnavailableException/.test(authBody)) {
    errors.push("controller authorization must fail closed and call the shared parent boundary");
  }
  if (!/await\s+resolveVisibility\(/.test(authorization)
    || !/outcome\.kind\s*!==\s*["']allow["']\)\s*throw new AgentRunNotVisibleError/.test(authorization)
    || !/findLocator\(input\.orgId\s*,\s*input\.runId\)/.test(authorization)) {
    errors.push("parent authorization must use the existing tenant locator and visibility decision");
  }
  return errors;
}
