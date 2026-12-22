// @global-scope-fixture table:billing_orders: catalog-replay-test / CAT001 row, rolled back in finally.
import {beforeAll,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {asOwner,asApp,ensureDatabase,migrateOnce} from "../support/db";
beforeAll(async()=>{ensureDatabase();await migrateOnce();});
it("serves the confirmed CN credit packages with exact server prices",async()=>{
 const rows=await asApp(null,async c=>(await c.query("SELECT amount_fen,base_credits,bonus_credits,total_credits,owner_type FROM credit_packages WHERE enabled AND product_kind='credit_topup' AND region='cn' ORDER BY sort_order")).rows);
 expect(rows).toEqual([[12900,10000,"both"],[59900,50000,"both"],[219900,200000,"both"],[2000,1500,"user"]].map(([amount,credits,owner])=>({amount_fen:amount,base_credits:credits,bonus_credits:0,total_credits:credits,owner_type:owner})));
});

it("keeps the ¥20 personal top-up exclusive to CN and preserves admin edits on replay", async () => {
 const sql = readFileSync(new URL("../../migrations/20261222010000_cn_personal_1500_credit_topup.sql", import.meta.url), "utf8");
 await asOwner(async c => {
  await c.query("BEGIN");
  try {
   const read = async () => (await c.query(
    "SELECT region,currency,owner_type,amount_fen,enabled FROM credit_packages WHERE package_id='credit-cn-1500-v1'",
   )).rows;
   const expected = {region:"cn",currency:"CNY",owner_type:"user",amount_fen:2000,enabled:true};
   expect(await read()).toEqual([expected]);
   await c.query("UPDATE credit_packages SET enabled=false,amount_fen=2100 WHERE package_id='credit-cn-1500-v1'");
   await c.query(sql);
   expect(await read()).toEqual([{...expected,amount_fen:2100,enabled:false}]);
  } finally { await c.query("ROLLBACK"); }
 });
});

it("replays the generated new catalog without changing a new order snapshot",async()=>{
 const sql=readFileSync(new URL("../../migrations/20261101220000_personal_credit_packages.sql",import.meta.url),"utf8");
 await asOwner(async c=>{
  await c.query("BEGIN");
  try{
   await c.query(`INSERT INTO billing_orders(order_no,owner_type,owner_id,created_by,package_id,amount_fen,base_credits,bonus_credits,currency,qr_code_url,status,expired_at)
    VALUES('bg20261022023000CAT001','user','catalog-replay-test','catalog-replay-test','credit-cn-10000-v1',12900,10000,0,'CNY','weixin://wxpay/bizpayurl?pr=fixture','PENDING',now()+interval '15 minutes')`);
   await c.query(sql);await c.query(sql);
   expect((await c.query("SELECT amount_fen,base_credits,status FROM billing_orders WHERE order_no='bg20261022023000CAT001'")).rows[0]).toEqual({amount_fen:12900,base_credits:10000,status:"PENDING"});
   expect((await c.query("SELECT count(*)::int AS n FROM credit_packages WHERE enabled AND package_id LIKE 'pkg-cn-%'")).rows[0].n).toBe(0);
  }finally{await c.query("ROLLBACK");}
 });
});

it("keeps the retired ¥1 package available for historical references", async () => {
 const rows = await asApp(null, async c => (await c.query(
  "SELECT enabled,amount_fen,total_credits FROM credit_packages WHERE package_id='credit-cn-10-v1'",
 )).rows);
 expect(rows).toEqual([{enabled:false,amount_fen:100,total_credits:10}]);
});
