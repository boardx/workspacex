/** Real browser acceptance for a normally enabled exact D002 binding. This
 * harness never imports, promotes, rebinds or seeds a verification record. */
import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { SkillActivityFact } from "@repo/contracts/skill-activity";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { sessionHeaders } from "./support/chat-path-coverage";
import { submitWorkbenchRun } from "./support/workbench-run-evidence";
import { assertD002S003InstalledBinding, assertD002S003SignedCoordinate, D002_S003_DIGEST } from "./support/d002-s003-activation-readiness";

const member = { id: fixture.visionCreditUserId, email: fixture.visionCreditEmail };
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(fixture.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}

test("ordinary D002 Chat invokes exact S003 and persists a protected citation", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const { stableName } = assertD002S003SignedCoordinate();
  expect(process.env.WORKSPACEX_D002_ISOLATED_ACCEPTANCE).toBe("1");
  expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);
  expect(process.env.PGHOST).toBe("127.0.0.1");
  const require = createRequire(resolve(process.cwd(), "../api/package.json"));
  const { Client } = require("pg");
  const db = new Client({
    host: process.env.PGHOST, port: Number(process.env.PGPORT), database: process.env.WORKSPACEX_DB,
    user: process.env.MIGRATION_DB_USER ?? "postgres", password: process.env.MIGRATION_DB_PASSWORD ?? "postgres_dev",
  });
  await db.connect();
  try {
    const { rows } = await db.query(`
      SELECT a.id AS agent_id,av.id AS agent_version_id,s.id AS skill_id,v.id AS skill_version_id,
             v.semantic_label,v.content_digest,v.published,c.channel,g.status
        FROM agents a
        JOIN agent_versions av ON av.org_id=a.org_id AND av.id=a.published_version_id AND av.agent_id=a.id
        JOIN skill_versions v ON v.org_id=av.org_id AND v.id=ANY(av.skill_version_ids)
        JOIN skills s ON s.org_id=v.org_id AND s.id=v.skill_id
        JOIN skill_catalog_entries c ON c.org_id=s.org_id AND c.skill_id=s.id AND c.stable_id='S003'
        LEFT JOIN skill_gate_records g ON g.org_id=s.org_id AND g.skill_id=s.id AND g.skill_version_id=v.id
       WHERE a.org_id=$1 AND a.stable_name=$2 AND a.catalog_source='official' AND a.status='enabled'
         AND s.stable_name='enterprise-search' AND v.content_digest=$3`, [fixture.orgId, stableName, D002_S003_DIGEST]);
    expect(rows).toHaveLength(1);
    const binding = assertD002S003InstalledBinding(rows[0]);
    const membership = await db.query("SELECT org_role FROM org_memberships WHERE org_id=$1 AND user_id=$2",
      [fixture.orgId, member.id]);
    expect(membership.rows).toEqual([{ org_role: "consultant" }]);

    const access = await db.query("SELECT project_role FROM project_memberships WHERE org_id=$1 AND user_id=$2 AND project_id=$3",
      [fixture.orgId, member.id, fixture.firstValueProjectId]);
    expect(access.rows, "The isolated staged fixture must normally grant the ordinary actor access to the protected corpus").toHaveLength(1);

    await login(page, member.email);
    await page.goto("/agent");
    await page.getByTestId(`agent-card-${binding.agent_id}`).click();
    await page.getByTestId("agent-card-details").getByTestId("agent-card-view-detail").click();
    await page.getByTestId("agent-detail-start-chat").click();
    await expect(page).toHaveURL(url => url.pathname.startsWith("/chat") && url.searchParams.get("agent") === binding.agent_id);
    await page.getByTestId("copilotkit-v2-input").fill(fixture.firstValueCiteTrigger);
    const observed = await submitWorkbenchRun(page, "");
    const run = (await db.query(`
      SELECT r.agent_id,r.agent_version_id,r.thread_id,r.skill_version_ids,r.status,m.author_id
        FROM agent_runs r JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id
       WHERE r.org_id=$1 AND r.id=$2`, [fixture.orgId, observed.runId])).rows[0];
    expect(run).toMatchObject({ agent_id: binding.agent_id, agent_version_id: binding.agent_version_id,
      status: "succeeded", author_id: member.id });
    expect(run.skill_version_ids).toContain(binding.skill_version_id);
    const events = (await db.query(`
      SELECT payload->'fact' AS fact FROM agent_execution_events WHERE org_id=$1 AND run_id=$2
        AND payload->>'kind'='skill_activity' AND payload->'fact'->>'stage'='execution_succeeded'`,
    [fixture.orgId, observed.runId])).rows;
    const executed = events.map((row: { fact: unknown }) => SkillActivityFact.parse(row.fact))
      .find((fact: { skillStableName: string; skillVersion: string; skillId: string }) => fact.skillStableName === "enterprise-search" &&
        fact.skillVersion === binding.skill_version_id && fact.skillId === binding.skill_id);
    expect(executed, "A mounted Skill, read-only body or generic tool alone cannot prove exact S003 execution").toBeDefined();

    const citations = (await db.query(`
      SELECT citation_id,idx,source_full_name,source_artifact_id FROM chat_citations
       WHERE org_id=$1 AND message_id=$2 ORDER BY idx`, [fixture.orgId, observed.resultMessageId])).rows;
    expect(citations).toEqual([expect.objectContaining({
      idx: 1, source_full_name: expect.stringContaining(fixture.firstValueDocFilename), source_artifact_id: expect.any(String),
    })]);
    await page.goto(`/chat/${run.thread_id}`);
    const marker = page.getByTestId("chat-citation-marker").filter({ hasText: "[1]" }).first();
    await expect(marker).toBeVisible({ timeout: 60_000 });
    const located = page.waitForResponse(response => response.request().method() === "GET" &&
      new URL(response.url()).pathname.endsWith(`/chat/citations/${citations[0].citation_id}`));
    await marker.click();
    const citationResponse = await located;
    expect(citationResponse.status()).toBe(200);
    await expect(page.getByTestId("chat-citation-anchor").first()).toBeVisible();

    const other = await browser.newPage({ baseURL: info.project.use.baseURL });
    try {
      await login(other, fixture.voiceCreditEmail);
      const denied = await other.request.get(new URL(citationResponse.url()).pathname, { headers: await sessionHeaders(other) });
      expect(denied.status()).toBe(404);
      expect(await denied.text()).not.toContain(fixture.firstValueDocFilename);
    } finally {
      await other.close();
    }
    await page.screenshot({ path: info.outputPath("protected-s003-citation-reopened.png") });
    await info.attach("d002-s003-protected-citation", { contentType: "application/json",
      body: JSON.stringify({ binding, observed, run, executed, citations }, null, 2) });
  } finally { await db.end(); }
});
