// The global worker selects opaque dispatch keys. Only its current fenced tenant
// transaction may load the snapshot. Request paths have a separate owner boundary.
import ts from 'typescript';

export const backgroundStorePath = 'src/infrastructure/report-files/background-store.ts';

const rules = {
  read: [
    ['actor.orgId', /^SELECT record FROM background_report_exports WHERE org_id=\$1 AND actor_user_id=\$2 AND \$\{column\}=\$3 \$\{reusable\}$/, '[actor.orgId,actor.userId,value]'],
  ],
  bytes: [
    ['actor.orgId', /^SELECT substring\(contents FROM \$4::int FOR \$5::int\) AS contents FROM background_report_exports WHERE org_id=\$1 AND actor_user_id=\$2 AND id=\$3 AND record #>> '\{job,status\}'='succeeded' AND octet_length\(contents\)=\$6$/, '[actor.orgId,actor.userId,id,range.start+1,range.end-range.start+1,range.sizeBytes]'],
    ['actor.orgId', /^SELECT contents FROM background_report_exports WHERE org_id=\$1 AND actor_user_id=\$2 AND id=\$3 AND record #>> '\{job,status\}'='succeeded'$/, '[actor.orgId,actor.userId,id]'],
  ],
  insert: [
    ['actor.orgId', /^INSERT INTO background_report_exports \(id, org_id, actor_user_id, request_id, reuse_key, record\) VALUES \(\$1,\$2,\$3,\$4,\$5,\$6::jsonb\) ON CONFLICT DO NOTHING RETURNING id$/, '[job.id,actor.orgId,actor.userId,record.requestId,digest,JSON.stringify(record)]'],
    ['actor.orgId', /^INSERT INTO background_report_dispatch\(job_id,tenant_key\) VALUES\(\$1,\$2\)$/, '[job.id,actor.orgId]'],
  ],
  claim: [
    [null, /^UPDATE background_report_dispatch SET lease_token=\$1, attempts=attempts\+1, available_at=now\(\)\+interval '5 minutes' WHERE job_id=\(SELECT job_id FROM background_report_dispatch WHERE available_at<=now\(\) ORDER BY available_at,job_id FOR UPDATE SKIP LOCKED LIMIT 1\) RETURNING job_id,tenant_key,lease_token,attempts$/, '[token]'],
    ['entry.tenant_key', /^UPDATE background_report_exports SET record=jsonb_set\(record,'\{job,status\}','"running"'\) WHERE org_id=\$1 AND id=\$2 AND record #>> '\{job,status\}' IN \('queued','running'\) AND EXISTS \(SELECT 1 FROM background_report_dispatch WHERE job_id=\$2 AND lease_token=\$3\) RETURNING record$/, '[entry.tenant_key,entry.job_id,token]'],
  ],
  retry: [
    ['claim.record.actor.orgId', /^UPDATE background_report_dispatch SET lease_token=NULL, available_at=now\(\)\+interval '2 seconds' WHERE job_id=\$1 AND tenant_key=\$2 AND lease_token=\$3$/, '[claim.record.job.id,claim.record.actor.orgId,claim.leaseToken]'],
  ],
  finish: [
    ['orgId', /^DELETE FROM background_report_dispatch WHERE job_id=\$1 AND tenant_key=\$2 AND lease_token=\$3 RETURNING job_id$/, '[job.id,orgId,claim.leaseToken]'],
    ['orgId', /^UPDATE background_report_exports SET record=jsonb_set\(record,'\{job\}',\$3::jsonb\), contents=\$4 WHERE org_id=\$1 AND id=\$2 RETURNING id$/, '[orgId,job.id,JSON.stringify(job),bytes?Buffer.from(bytes):null]'],
  ],
};

export function checkBackgroundReportBoundary(source) {
  const ast = ts.createSourceFile(backgroundStorePath, source, ts.ScriptTarget.Latest, true);
  const compact = node => node?.getText(ast).replace(/\s+/g, '');
  const seen = new Map();
  const errors = [];
  function inspect(node, method, transaction) {
    if (ts.isMethodDeclaration(node)) {
      method = node.name.getText(ast);
      if (method === 'read' && (!node.modifiers?.some(m => m.kind === ts.SyntaxKind.PrivateKeyword)
        || compact(node.parameters[1].type) !== "'id'|'request_id'|'reuse_key'"
        || !compact(node).includes(`constreusable=column==='reuse_key'?"ANDrecord#>>'{job,status}'IN('queued','running','succeeded')":'';`))) {
        errors.push('unsafe dynamic report lookup');
      }
      if (method === 'finish' && (!compact(node).includes('constorgId=claim.record.actor.orgId;')
        || !compact(node).includes('if(!own.rows.length)return;constsaved=awaitsession.query('))) {
        errors.push('completion must own the lease before writing');
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      if (name === 'withTenant' || name === 'withoutTenant') {
        transaction = name === 'withTenant' ? compact(node.arguments[0]) : null;
        if (name === 'withoutTenant' && method !== 'claim') errors.push('unexpected cross-tenant operation');
      }
      if (name === 'query') {
        const index = seen.get(method) ?? 0;
        seen.set(method, index + 1);
        const rule = Object.hasOwn(rules, method) && rules[method][index];
        const sql = node.arguments[0]?.getText(ast).slice(1, -1).replace(/\s+/g, ' ');
        if (!rule || compact(node.expression.expression) !== 'session' || transaction !== rule[0]
          || !rule[1].test(sql) || compact(node.arguments[1]) !== rule[2]) {
          errors.push('unexpected SQL, tenant, or actor/lease binding in ' + method);
        }
      }
    }
    ts.forEachChild(node, child => inspect(child, method, transaction));
  }
  inspect(ast);
  for (const [method, queries] of Object.entries(rules)) {
    if (seen.get(method) !== queries.length) errors.push('expected scoped queries in ' + method);
  }
  return errors;
}
