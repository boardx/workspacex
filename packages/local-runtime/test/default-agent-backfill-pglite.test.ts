import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { tsxLaunch } from "../src/node-launch";
import { runToCompletion } from "../src/processes";
import { withServer } from "./fixtures/roundtrip-db";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function runBackfillCli(port: number): Promise<string> {
  const launch = tsxLaunch(REPO_ROOT, ["scripts/backfill-default-agents.ts"]);
  const r = await runToCompletion({
    name: "backfill-default-agents",
    command: launch.command,
    args: launch.args,
    cwd: join(REPO_ROOT, "apps", "api"),
    env: {
      PGHOST: "127.0.0.1",
      PGPORT: String(port),
      PGDATABASE: "workspacex",
      APP_DB_USER: "postgres",
      APP_DB_PASSWORD: "local",
      MIGRATION_DB_USER: "postgres",
      MIGRATION_DB_PASSWORD: "local",
      PGSSLMODE: "disable",
    },
  });
  if (r.code !== 0) {
    throw new Error(`backfill-default-agents exited ${String(r.code)}:\n${r.stdout}\n${r.stderr}`);
  }
  return r.stdout;
}

describe("backfillDefaultAgents against PGlite catalog schema (Refs #8293)", () => {
  it("enables shared default agent for upgraded orgs, stays idempotent, and repairs NULL-org stale providers", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wsx-backfill-pglite-"));
    dirs.push(dir);

    await withServer(dir, async (h) => {
      const client = new pg.Client({ host: "127.0.0.1", port: h.port, user: "postgres", database: "workspacex" });
      await client.connect();
      try {
        await client.query(`
          CREATE TABLE organizations (id text PRIMARY KEY, name text NOT NULL, kind text NOT NULL DEFAULT 'organization');
          CREATE TABLE org_memberships (user_id text NOT NULL, org_id text NOT NULL, org_role text NOT NULL, team_id text);
          CREATE TABLE agents (
            id text PRIMARY KEY, org_id text, stable_name text NOT NULL, name text NOT NULL,
            status text NOT NULL DEFAULT 'enabled', creator_id text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
            published_version_id text, role_label text, role_label_needs_confirmation boolean DEFAULT false,
            catalog_source text DEFAULT 'official', initials text, role text, visibility text DEFAULT '全组织可用',
            instructions text, model_id text, source text DEFAULT 'self', publish_state text DEFAULT '运行中',
            avatar jsonb, role_category text, workflow_allowlist text[] DEFAULT '{}',
            delegation_policy jsonb DEFAULT '{}', escalation_policy jsonb DEFAULT '{}', kpi jsonb DEFAULT '{}',
            tags text[] DEFAULT '{}'
          );
          CREATE TABLE agent_versions (
            id text PRIMARY KEY, org_id text, agent_id text NOT NULL, semantic_label text NOT NULL,
            instruction_digest text NOT NULL, instructions text NOT NULL, skill_version_ids text[] NOT NULL DEFAULT '{}',
            model_provider text NOT NULL, model_id text NOT NULL, tool_policy jsonb NOT NULL DEFAULT '[]',
            creator_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz,
            avatar jsonb, role_category text, catalog_source text DEFAULT 'official',
            workflow_allowlist text[] DEFAULT '{}', delegation_policy jsonb DEFAULT '{}',
            escalation_policy jsonb DEFAULT '{}', kpi jsonb DEFAULT '{}', tags text[] DEFAULT '{}',
            pending_skill_bindings jsonb DEFAULT '[]'
          );
          CREATE TABLE capability_listings (
            id text PRIMARY KEY, org_id text NOT NULL, kind text NOT NULL, name text NOT NULL, enabled boolean NOT NULL DEFAULT true
          );
          CREATE TABLE ai_catalog_managed (kind text NOT NULL, entity_id text NOT NULL, PRIMARY KEY (kind, entity_id));
          CREATE TABLE ai_catalog_publications (
            org_id text NOT NULL DEFAULT 'org-platform',
            kind text NOT NULL, entity_id text NOT NULL, version_id text NOT NULL,
            published_by text NOT NULL, publisher_org_id text NOT NULL DEFAULT 'org-platform',
            audience text NOT NULL DEFAULT 'all', target_org_ids text[] NOT NULL DEFAULT '{}',
            published_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (kind, entity_id, version_id, publisher_org_id)
          );
          CREATE TABLE ai_catalog_enablements (
            org_id text NOT NULL, kind text NOT NULL, origin_id text NOT NULL, origin_version_id text NOT NULL,
            local_id text NOT NULL, local_version_id text NOT NULL, enabled_by text NOT NULL, idempotency_key text NOT NULL,
            enabled_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (org_id, kind, origin_id, origin_version_id)
          );
          CREATE TABLE ai_catalog_enablement_receipts (
            org_id text NOT NULL, kind text NOT NULL, origin_id text NOT NULL, origin_version_id text NOT NULL,
            local_id text NOT NULL, local_version_id text NOT NULL, enabled_by text NOT NULL, idempotency_key text NOT NULL,
            enabled_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (org_id, idempotency_key)
          );
          CREATE TABLE ai_catalog_legacy_access (
            org_id text NOT NULL, kind text NOT NULL, entity_id text NOT NULL, version_id text
          );
          CREATE TABLE skills (id text PRIMARY KEY, status text NOT NULL DEFAULT 'enabled');
          CREATE TABLE skill_versions (id text PRIMARY KEY, skill_id text NOT NULL, published boolean NOT NULL DEFAULT true, manifest jsonb, content_digest text);
          CREATE OR REPLACE FUNCTION ai_catalog_work_skill_is_verified(text, text, text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
          CREATE OR REPLACE FUNCTION catalog_release_enabled(k text, entity text, version text)
          RETURNS boolean LANGUAGE sql STABLE AS $$
            SELECT EXISTS(
              SELECT 1 FROM ai_catalog_publications p
              WHERE p.kind = k AND p.entity_id = entity AND p.version_id = version
                AND (p.publisher_org_id = current_setting('app.current_org', true)
                  OR EXISTS(SELECT 1 FROM ai_catalog_enablements e
                    WHERE e.org_id = current_setting('app.current_org', true)
                      AND e.kind = k AND e.origin_id = entity AND e.origin_version_id = version))
            )
          $$;
          CREATE OR REPLACE FUNCTION ai_catalog_offers(request_kind text)
          RETURNS TABLE(entity_id text, version_id text, name text, description text, work_skill_id text, published_at timestamptz, available boolean)
          LANGUAGE sql STABLE AS $$
            SELECT p.entity_id, p.version_id, a.name, COALESCE(a.role, ''), NULL::text, p.published_at, true
              FROM ai_catalog_publications p
              JOIN agents a ON a.id = p.entity_id
              JOIN agent_versions v ON v.id = p.version_id AND v.agent_id = a.id
             WHERE request_kind = 'agent' AND p.kind = 'agent' AND p.publisher_org_id = 'org-platform'
               AND v.published_at IS NOT NULL AND a.status = 'enabled' AND a.publish_state = '运行中'
          $$;

          INSERT INTO organizations (id, name, kind) VALUES
            ('org-platform', 'Platform', 'platform'),
            ('org-local-user', '我的本地工作区', 'organization');
          INSERT INTO org_memberships (user_id, org_id, org_role, team_id) VALUES
            ('u-local-admin', 'org-local-user', 'admin', NULL);
        `);

        // 1) First pass: org has no default agent yet -> creates shared default agent + enables it for org-local-user.
        const firstOut = await runBackfillCli(h.port);
        expect(firstOut).toContain("done: 1 created, 0 already existed");

        const enablements = await client.query<{ org_id: string; origin_id: string }>(
          "SELECT org_id, origin_id FROM ai_catalog_enablements WHERE org_id = 'org-local-user' AND kind = 'agent'",
        );
        expect(enablements.rows).toHaveLength(1);

        // 2) Second pass: truly idempotent (every org already has a default agent).
        const secondOut = await runBackfillCli(h.port);
        expect(secondOut).toContain("nothing to create -- every org already has a default agent");

        // 3) Simulate a stale model_provider on the platform-owned (org_id IS NULL) default agent version:
        //    previously repairStaleModelProvider crashed on toOrgId(null).
        await client.query("UPDATE agent_versions SET model_provider = 'dashscope' WHERE agent_id = $1", [enablements.rows[0]!.origin_id]);
        const thirdOut = await runBackfillCli(h.port);
        expect(thirdOut).toContain("repaired stale provider: org=org-platform");

        const repaired = await client.query<{ model_provider: string; org_id: string | null }>(
          `SELECT av.model_provider, av.org_id FROM agent_versions av
             JOIN agents a ON a.id = av.agent_id AND a.published_version_id = av.id
            WHERE a.id = $1`,
          [enablements.rows[0]!.origin_id],
        );
        expect(repaired.rows).toEqual([{ model_provider: "deep-agent", org_id: null }]);
      } finally {
        await client.end();
      }
    });
  }, 30_000);
});
