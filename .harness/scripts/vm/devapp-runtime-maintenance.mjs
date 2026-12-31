// Concatenated after the dedicated catalog module by the Devapp-only maintenance job.
// No user-selected SQL, actor, provider, model, price, account, credential or host.
import pg from "pg";
import { createHash } from "node:crypto";
import { migrationConfig, platformOrgCatalogConfig, appConfig } from "./src/infrastructure/db/pg-config.ts";
import { readBailianImageProviderConfig } from "./src/infrastructure/agent-run/bailian-image-provider.ts";
import { isDeepStrictEqual } from "node:util";
import { selectImageProvider } from "./src/infrastructure/agent-run/select-image-provider.ts";
import { readProductConfiguration } from "./src/infrastructure/billing/product-catalog-configuration.ts";
import { PgGlobalImageTariffRepository } from "./src/infrastructure/billing/pg-global-image-tariff-repository.ts";
import { GLOBAL_IMAGE_CUSTOMER_FEN } from "@repo/contracts/billing-consumption";

const { action, actor, run, expected, source, container, codeSha, sql } = maintenanceInput;
const apply = action.endsWith("-apply");
const report = { committed: false };
const clients = [];
let stage = "preflight";

function requireState(ok) {
  if (!ok) throw new Error("unexpected_state");
}
function review(state) {
  const snapshot = createHash("sha256").update(JSON.stringify({
    target: action.split("-")[0], actor, source, container, codeSha, state,
  })).digest("hex");
  stage = "snapshot";
  requireState(!apply || snapshot === expected);
  report.snapshot = snapshot;
}
async function connect(config) {
  const client = new pg.Client({ ...config, connectionTimeoutMillis: 5000, statement_timeout: 15000 });
  clients.push(client);
  await client.connect();
  return client;
}

async function catalog(owner) {
  stage = "reader";
  const config = platformOrgCatalogConfig();
  requireState(config && config.user !== migrationConfig().user);
  const reader = await connect(config);
  const identity = (await reader.query("SELECT current_user AS login, current_database() AS db")).rows[0];
  requireState(identity.login === config.user && identity.db === migrationConfig().database);
  stage = "catalog";
  const preview = await repairPlatformOrgCatalog(owner, config.user, { sql });
  requireState(preview.changed && preview.verified && preview.hasOrganizations);
  review([config.user, preview]);
  if (!apply) return;
  stage = "grant";
  const confirmed = await repairPlatformOrgCatalog(owner, config.user, { apply: true, sql });
  report.committed = confirmed.applied;
  stage = "verification";
  const result = await verifyPlatformOrgCatalog(reader);
  requireState(result.verified && result.hasOrganizations);
  report.directoryReadable = true;
}

async function pricing(owner) {
  stage = "provider";
  const selection = selectImageProvider(process.env, undefined, {});
  requireState(selection?.choice === "bailian" && selection.provider.modelRef === "qwen-image-3.0");
  const url = new URL(readBailianImageProviderConfig().baseUrl);
  requireState(url.protocol === "https:" && !url.port && !url.username && !url.password &&
    (url.hostname === "dashscope.aliyuncs.com" || /^[a-z0-9-]+[.]cn-beijing[.]maas[.]aliyuncs[.]com$/.test(url.hostname)));
  requireState(Object.keys(GLOBAL_IMAGE_CUSTOMER_FEN).length === 3 &&
    GLOBAL_IMAGE_CUSTOMER_FEN["z-image-turbo"] === "25" &&
    GLOBAL_IMAGE_CUSTOMER_FEN["qwen-image-3.0"] === "50" &&
    GLOBAL_IMAGE_CUSTOMER_FEN["qwen-image-3.0-pro"] === "100");
  // The deployment identity only establishes the transaction. All price and audit
  // access is confined to the existing NOLOGIN writer. Never change role grants.
  stage = "writer";
  const reader = await connect(appConfig());
  await owner.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await owner.query("SET LOCAL lock_timeout = '5s'");
  await owner.query("SET LOCAL search_path = pg_catalog, public, pg_temp");
  await owner.query("SET LOCAL ROLE app_billing_tariff_writer");
  const safe = await owner.query(`SELECT FROM pg_roles r
    WHERE r.rolname = current_user AND current_user = 'app_billing_tariff_writer'
    AND NOT (rolcanlogin OR rolsuper OR rolinherit OR rolbypassrls OR rolreplication OR rolcreatedb OR rolcreaterole)
    AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid)`);
  requireState(safe.rowCount === 1);
  const repository = new PgGlobalImageTariffRepository(
    { withoutTenant: fn => fn(reader) }, { withoutTenant: fn => fn(owner) });
  stage = "empty";
  requireState((await repository.list()).revision === null);
  const basis = await readProductConfiguration(owner, "cn");
  review([basis.version, selection.provider.modelRef, GLOBAL_IMAGE_CUSTOMER_FEN]);
  stage = "activation";
  const actorId = `maintenance:github-actions:${run}:${actor}:issue8967`;
  const activated = await repository.activate(actorId, { expectedRevision: null, expectedCatalogVersion: basis.version });
  stage = "audit";
  const receipt = await owner.query(`SELECT FROM credit_global_image_tariff_changes
    WHERE actor_id=$1 AND old_schedule->'revision'='null'::jsonb AND new_schedule=$2::jsonb`,
    [actorId, JSON.stringify(activated)]);
  requireState(receipt.rowCount === 1 && activated.items.length === 3);
  await owner.query(apply ? "COMMIT" : "ROLLBACK");
  report.committed = apply;
  stage = "verification";
  const current = await repository.list();
  requireState(apply ? isDeepStrictEqual(current, activated) : current.revision === null);
  report.auditVerified = true;
  report.priceVerified = apply;
}

let owner;
try {
  const env = process.env;
  requireState(env.MIGRATION_DB_USER && env.MIGRATION_DB_PASSWORD && env.MIGRATION_DB_USER !== appConfig().user);
  if (env.APP_PUBLIC_URL) requireState(new URL(env.APP_PUBLIC_URL).origin === "https://devapp.boardx.us");
  owner = await connect(migrationConfig());
  if (action.startsWith("catalog-")) await catalog(owner);
  else if (action.startsWith("prices-")) await pricing(owner);
  else throw new Error("invalid_action");
  report.status = "ok";
} catch (error) {
  if (owner) await owner.query("ROLLBACK").catch(() => {});
  report.status = stage;
  if (error instanceof CatalogError) report.catalogError = error.message;
  if (error?.code === "42501") report.permissionDenied = true;
  process.exitCode = 1;
} finally {
  await Promise.all(clients.map(client => client.end().catch(() => {})));
  process.stdout.write(JSON.stringify(report) + "\n");
}
