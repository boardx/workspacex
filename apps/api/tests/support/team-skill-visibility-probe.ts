import assert from "node:assert/strict";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { PgPublishedAgentReader } from "../../src/infrastructure/chat/pg-chat-message-command-repository";
import { insertAgentVersionFromDraft } from "../../src/infrastructure/agent/agent-version-insert";
import * as catalog from "../../src/infrastructure/ai-catalog/catalog-storage";
import { toOrgId, type OrgId } from "../../src/domain/org-id";
import { listSkills } from "../../src/application/skill/list-skills";
import { decideCapabilityVisibility } from "../../src/domain/identity/capability-listing";
import { discloseDecided, isDisclosed } from "../../src/application/security/permission-filter";
import { PgAgentRunRepository } from "../../src/infrastructure/agent-run/pg-agent-run-repository";
import { PgThreadMountedSkillReader } from "../../src/infrastructure/chat/pg-thread-mounted-skill-reader";
import { PgEnabledSkillVersionReader } from "../../src/infrastructure/skill/pg-enabled-skill-version-reader";
import { PgSkillContractRepository } from "../../src/infrastructure/skill/pg-skill-contract-repository";

export async function assertTeamSkillVisibility(
  db: DatabasePort, org: OrgId, skill: string, version: string, insider: string, outsider: string,
) {
  const repository = new PgSkillContractRepository(db).forOrg(org);
  const mountable = await repository.loadMountableRow(skill);
  assert.ok(mountable);
  assert.deepEqual(mountable.facts, { scope: "team-only", ownerTeamId: "shared-file-team" });
  const threadId = "historical-team-mount";
  await db.withTenant(org, s => s.query(
    "INSERT INTO thread_skill_mounts(mount_id,org_id,thread_id,skill_id,version_id,mounted_at) VALUES($1,$2,$3,$4,$5,now())",
    ["team-mount",org,threadId,skill,version],
  ));
  const platform = toOrgId("org-platform");
  const agentId = await db.withTenant(platform, async s => {
    const draft = await catalog.catalogWrite(s, platform, insider, { kind: "agent",
      input: { name: "Team pin role", description: "Team pin probe", instructions: "Use the pinned skill", modelId: null },
    });
    const versionId = "team-pin-agent-version";
    await insertAgentVersionFromDraft(s, { orgId: platform, agentId: draft.id, versionId, semanticLabel: "1",
      instructionDigest: "0".repeat(64), instructions: "Use the pinned skill", skillVersionIds: [version],
      modelProvider: "deep-agent", modelId: "model", toolPolicy: [], creatorId: insider, at: new Date().toISOString() });
    await s.query("UPDATE agents SET published_version_id=$2,publish_state='运行中' WHERE id=$1", [draft.id,versionId]);
    await catalog.catalogMarkPublished(s, "agent", draft.id, versionId, insider);
    return draft.id;
  });
  await db.withTenant(org,s=>catalog.catalogRecordEnablement(s,org,"agent",agentId,"team-pin-agent-version",agentId,"team-pin-agent-version",insider,"team-pin-agent"));
  const published = new PgPublishedAgentReader(db);
  const runs = new PgAgentRunRepository(db);
  for (const [viewer, team, allowed] of [[insider, "shared-file-team", true], [outsider, "shared-file-other", false]] as const) {
    assert.equal((await published.resolvePublished(org, agentId, viewer)) !== null, allowed);
    const list = await listSkills({ orgId: org, entry: "chat-mount", orgRole: "admin", requesterTeamId: team },
      { catalog: repository, nextDecisionId: () => "team-read" });
    assert.equal(list.items.some(item => item.skillId === skill), allowed);
    const decide = (scope: "org-wide" | "team-only", ownerTeamId: string | null) => decideCapabilityVisibility({
      decisionId: "team-read", orgRole: "admin", requesterTeamId: team, scope, ownerTeamId,
    });
    assert.equal(isDisclosed(discloseDecided(mountable.row, decide(mountable.facts.scope, mountable.facts.ownerTeamId))), allowed);
    const input = { projectId: null, threadId, requesterTeamId: team };
    const enabled = await new PgEnabledSkillVersionReader(db).currentEnabledSkillVersionIds(org, input);
    const mounted = await new PgThreadMountedSkillReader(db).activeMountedSkillVersionIds(org, input);
    for (const selected of [enabled, mounted]) {
      const result = discloseDecided(selected, decide("org-wide", null));
      assert.ok(isDisclosed(result));
      assert.equal(result.payload.includes(version), allowed);
    }
    assert.equal((await runs.readPinnedSkills(org, [version], viewer)).length, allowed ? 1 : 0);
  }
  assert.equal((await runs.readPinnedSkills(org, [version])).length, 0);
  // Agent restrictions also apply when all of the caller's Skill pins are visible.
  await db.withTenant(org, s => s.query(
    `INSERT INTO capability_listings(id,org_id,kind,name,scope,owner_team_id,abbr,duty)
     VALUES($1,$2,'agent','Scoped role','team-only','shared-file-other','SR','Scope probe')`, [agentId,org],
  ));
  assert.equal(await published.resolvePublished(org, agentId, insider), null);
}
