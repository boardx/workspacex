// @global-scope-fixture table:platform_admins: scoped to the supplied test actor, revoked on teardown.
import { backfillPlatformOrg } from "../../scripts/backfill-platform-org";
import { PLATFORM_ORG_ID } from "../../src/domain/org-id";
import { addCredential, asOwner } from "./db";

/** Call after resetting the test tenants so their historic bindings have been removed. */
export async function cleanupCanvasPlatform(admin: string): Promise<void> {
  await asOwner(async c => {
    await c.query("DELETE FROM canvas_templates WHERE org_id = $1", [PLATFORM_ORG_ID]);
    await c.query("DELETE FROM platform_admins WHERE user_id = $1", [admin]);
    await c.query("DELETE FROM credentials WHERE user_id = $1 AND email = $2", [admin, `${admin}@canvas.test`]);
  });
}

export async function setupCanvasPlatform(admin: string): Promise<void> {
  await backfillPlatformOrg();
  await cleanupCanvasPlatform(admin);
  await addCredential(admin, `${admin}@canvas.test`, "Canvas operator");
  await asOwner(c => c.query("INSERT INTO platform_admins(user_id, granted_by) VALUES ($1, $1)", [admin]));
}
