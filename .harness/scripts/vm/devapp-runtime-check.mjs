// Runs inside the deployed API with its own configuration. Only allowlisted diagnostics leave the process.
import pg from 'pg';
import { appConfig, billingTariffWriterConfig, platformOrgCatalogConfig } from './src/infrastructure/db/pg-config.ts';
import { selectImageProvider } from './src/infrastructure/agent-run/select-image-provider.ts';
import { readProductConfiguration, personalConfiguredProducts } from './src/infrastructure/billing/product-catalog-configuration.ts';
import { imageFixedCnyPrice } from './src/domain/agent-run/image-activation-pricing.ts';
import { GLOBAL_IMAGE_CUSTOMER_FEN, GlobalImageTariffSchedule } from '@repo/contracts/billing-consumption';

const result = {};
const env = process.env;
async function check(key, config, query) {
  let db;
  try {
    const settings = config();
    if (!settings) { result[key] = 'not-configured'; return; }
    db = new pg.Client({...settings, connectionTimeoutMillis: 4000, statement_timeout: 5000});
    await db.connect();
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await query(db);
    result[key] = 'ok';
  } catch (error) {
    const labels = {'42501':'permission-denied','28P01':'login-failed','42P01':'schema-missing','42704':'role-missing'};
    result[key] = Object.hasOwn(labels, error?.code) ? labels[error.code] : 'unavailable';
  } finally {
    if (db) await db.end().catch(() => {});
  }
}
const selected = selectImageProvider(env, undefined, {});
const model = selected?.provider.modelRef;
result.provider = selected?.choice ?? 'none';
result.model = Object.hasOwn(GLOBAL_IMAGE_CUSTOMER_FEN, model) ? model : 'other';
result.quota = env.KERNEL_AI_PRODUCT_QUOTA_ENABLED === '1';
result.ownerConfigured = Boolean(env.MIGRATION_DB_USER && env.MIGRATION_DB_PASSWORD);
await check('application', appConfig, async db => {
  const roles = (await db.query(`SELECT
    EXISTS(SELECT FROM pg_roles WHERE rolname='app_platform_org_catalog_ro') AS "catalogGroup",
    EXISTS(SELECT FROM pg_roles WHERE rolname='app_billing_tariff_writer' AND rolcanlogin) AS "writerLogin",
    EXISTS(SELECT FROM pg_policies WHERE tablename='organizations' AND schemaname='public'
      AND policyname='platform_org_catalog_metadata') AS "catalogPolicy"`)).rows[0];
  Object.assign(result, roles);
  const row = (await db.query('SELECT revision, schedule FROM credit_global_image_schedule WHERE singleton=true')).rows[0];
  const state = GlobalImageTariffSchedule.parse({scope:'global', revision:row?.revision ?? null, items:row?.schedule ?? []});
  result.imageSchedule = !row ? 'empty' : state.items.some(item=>item.modelId===model) ? 'matched' : 'other';
});
await check('pricingBasis', appConfig, async db => {
  const cfg = await readProductConfiguration(db, 'cn');
  imageFixedCnyPrice(1n, {market:'cn',version:cfg.version,enabledProviders:[],products:personalConfiguredProducts(cfg.rows)});
});
await check('catalog', platformOrgCatalogConfig, async db => {
  result.catalogLogin = (await db.query("SELECT pg_has_role(current_user,'app_platform_org_catalog_ro','USAGE') AS ok")).rows[0].ok;
  result.ownerFunction = (await db.query("SELECT has_function_privilege(current_user,'kernel_is_table_owner_of(regclass)','EXECUTE') AS ok")).rows[0].ok;
  await db.query("SELECT EXISTS (SELECT id,name,kind FROM organizations WHERE kind='organization')");
});
await check('writer', billingTariffWriterConfig, async db => {
  result.writerReady = (await db.query(`SELECT
    has_table_privilege(current_user,'credit_global_image_schedule','INSERT') AND
    has_table_privilege(current_user,'credit_global_image_schedule','UPDATE') AND
    has_table_privilege(current_user,'credit_global_image_tariff_changes','INSERT') AS ok`)).rows[0].ok;
});
process.stdout.write(JSON.stringify(result)+'\n');
