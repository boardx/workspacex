import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { backgroundStorePath, checkBackgroundReportBoundary } from '../lib/background-report-boundary.mjs';

const store = readFileSync(new URL('../../' + backgroundStorePath, import.meta.url), 'utf8');
test('background report store binds the requester or a current tenant lease to every query', () => {
  assert.deepEqual(checkBackgroundReportBoundary(store), []);
});
for (const [name, from, to] of [
  ['cross-tenant snapshot', 'withTenant(entry.tenant_key', 'withoutTenant(entry.tenant_key'],
  ['cross-owner byte read', 'actor_user_id=$2 AND id=$3', 'id=$3'],
  ['request lookup for another actor', '[actor.orgId, actor.userId, value]', '[actor.orgId, value, value]'],
  ['additional scheduler payload', 'RETURNING job_id,tenant_key,lease_token,attempts', 'RETURNING *'],
  ['unfenced retry', 'tenant_key=$2 AND lease_token=$3', 'tenant_key=$2'],
  ['unfenced finalization', 'if (!own.rows.length) return;', ''],
  ['open-ended lookup field', "'id' | 'request_id' | 'reuse_key'", 'string'],
  ['unscoped content read', 'if (!own.rows.length) return;', "await session.query('SELECT record FROM background_report_exports'); if (!own.rows.length) return;"],
]) {
  test(name + ' is rejected', () => {
    const unsafe = store.replace(from, to);
    assert.notEqual(unsafe, store);
    assert.ok(checkBackgroundReportBoundary(unsafe).length);
  });
}
