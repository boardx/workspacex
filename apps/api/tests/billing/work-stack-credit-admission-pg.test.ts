// @global-scope-fixture table:credit_wallets: one finite INSERT for an exact synthetic owner in the isolated test DB; no top-up or balance UPDATE.
import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, it } from "vitest";
import { ensureDatabase, migrateOnce, seedOrg, addOrgMember, asOwner, asApp } from "../support/db";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgCreditConsumption } from "../../src/infrastructure/billing/pg-credit-consumption";
import { creditModelGateway } from "../../src/infrastructure/billing/credit-model-gateway";
import { withCreditSubject, currentCreditSubject } from "../../src/application/billing/credit-execution-context";
import type { ModelCallInput, ModelCallPort, TokenUsageMeterPort } from "../../src/application/agent-run/ports";
import { toOrgId } from "../../src/domain/org-id";
const org = toOrgId(`ws-credit-${randomUUID()}`), empty = `${org}-empty`, funded = `${org}-funded`;
const db = new PgDatabase(appConfig()), credits = new PgCreditConsumption(db);
const calls: string[] = [];
let request = 0;
const meter: TokenUsageMeterPort = {
  startRequest: (orgId, input) => db.withTenant(orgId, s => credits.reserveInSession(s, orgId, input)),
  record: (orgId, usage) => db.withTenant(orgId, s => credits.settleInSession(s, orgId, usage)),
};
const raw: ModelCallPort = {
  registeredProviders: () => ["local-credit-fixture"], supportsRequestAccounting: () => true,
  complete: async (input: ModelCallInput) => {
    const requestId = `${org}-${++request}`, at = new Date().toISOString(), tokens = Number(input.user);
    await input.beforeProviderDispatch?.({requestId,modelProvider:input.modelProvider,modelId:input.modelId,serializedBody:'{"synthetic":true}',outputTokenLimit:4096});
    await input.onProviderRequest?.({phase:"started",requestId,startedAt:at});
    calls.push(requestId);
    await input.onProviderRequest?.({phase:"terminal",requestId,startedAt:at,endedAt:new Date().toISOString(),usage:{total:tokens,prompt:tokens,completion:0},outcome:"succeeded"});
    return {text:"synthetic",tokens};
  },
};
const model = creditModelGateway(raw, db, meter);
const invoke = (userId: string, tokens: number, orgId = org) => withCreditSubject({orgId,userId}, () => model.complete({modelProvider:"local-credit-fixture",modelId:"synthetic",system:"synthetic only",user:String(tokens)}));
beforeAll(async () => {
  ensureDatabase(); await migrateOnce(); await seedOrg({orgId:org,projectId:`${org}-project`});
  await addOrgMember(org, empty, "consultant", null); await addOrgMember(org, funded, "consultant", null);
  await asOwner(c => c.query("INSERT INTO credit_wallets(owner_type,owner_id,balance) VALUES('user',$1,2.02)",[funded]));
});
afterAll(async () => { await db.close(); });
it("binds the actual organization member to their personal payer; rejects nonmembership", async () => {
  expect(await credits.resolvePayer(org, empty)).toEqual({ownerType:"user",ownerId:empty});
  expect(await credits.resolvePayer(org, funded)).toEqual({ownerType:"user",ownerId:funded});
  await expect(credits.resolvePayer(org, `${org}-outsider`)).rejects.toMatchObject({code:"credit_accounting_unavailable",message:"credit_payer_provenance_missing"});
});
it("unfunded fixture fails normal admission before dispatch, without charging another account", async () => {
  await expect(invoke(empty,11)).rejects.toMatchObject({code:"credit_required",ownerType:"user",ownerId:empty,message:"insufficient_credit"});
  expect(calls).toHaveLength(0);
  expect(await asApp(org,async c=>(await c.query("SELECT count(*)::int AS n FROM credit_consumption_requests WHERE org_id=$1",[org])).rows[0].n)).toBe(0);
  expect(currentCreditSubject()).toBeUndefined();
});
it("finite synthetic ledger admits and debits normally, exhausts at zero and never expands payer", async () => {
  await invoke(funded,11); await invoke(funded,2000);
  const rows = await asApp(org,async c=>(await c.query("SELECT r.user_id,r.org_id,r.state,r.debited_hundredths::text,r.start_facts,w.owner_type,w.owner_id,w.balance::text FROM credit_consumption_requests r JOIN credit_wallets w USING(wallet_id) WHERE r.org_id=$1 ORDER BY r.created_at",[org])).rows);
  expect(rows).toHaveLength(2);
  for (const row of rows) expect(row).toMatchObject({user_id:funded,org_id:org,owner_type:"user",owner_id:funded,state:"settled",balance:"0.00",start_facts:{orgId:org,userId:funded,runId:null,callPurpose:"auxiliary"}});
  expect(rows.map(row=>row.debited_hundredths)).toEqual(["2","200"]);
  expect(calls).toHaveLength(2);
  await expect(invoke(funded,1)).rejects.toMatchObject({code:"credit_required",ownerType:"user",ownerId:funded});
  expect(calls).toHaveLength(2);
  expect(await asApp(org,async c=>(await c.query("SELECT count(*)::int AS n FROM credit_transactions t JOIN credit_wallets w USING(wallet_id) WHERE w.owner_type='user' AND w.owner_id=$1 AND t.type='consume'",[funded])).rows[0].n)).toBe(2);
});
