import { assertTeamSkillVisibility } from "./team-skill-visibility-probe";
import assert from "node:assert/strict";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { toOrgId, type OrgId } from "../../src/domain/org-id";
import { FixtureAssetFileRepository } from "../../src/infrastructure/asset/fixture-asset-file-repository";
import { PgAssetFileRepository } from "../../src/infrastructure/asset/pg-asset-file-repository";
import { PgSkillFileEditRepository } from "../../src/infrastructure/skill/pg-skill-file-edit-repository";
import * as catalog from "../../src/infrastructure/ai-catalog/catalog-storage";

export async function assertSharedSkillFiles(db: DatabasePort, fixtureOwner: DatabasePort, reader: OrgId) {
  const platform = toOrgId("org-platform");
  const actorId = "shared-file-probe";
  const { id, versionId } = await db.withTenant(platform, async s => {
    const draft = await catalog.catalogWrite(s, platform, actorId, {kind:"skill", input: {
      stableName:"shared-file-probe", name:"Shared file probe", description:"Read-only files", content:"# Shared bytes",
    }});
    return catalog.catalogPublish(s, platform, actorId, "skill", draft.id);
  });
  const assets = new PgAssetFileRepository(db, new FixtureAssetFileRepository());
  const edits = new PgSkillFileEditRepository(db);
  const outsider = "shared-file-other-team";
  await db.withTenant(reader, async s => {
    await s.query("INSERT INTO teams(id,org_id,name) VALUES('shared-file-team',$1,'File owners'),('shared-file-other',$1,'Other team')", [reader]);
    await s.query("INSERT INTO org_memberships(user_id,org_id,org_role,team_id) VALUES($2,$1,'admin','shared-file-team'),($3,$1,'admin','shared-file-other')", [reader, actorId, outsider]);
  });
  const directory = () => assets.getDirectory(reader, "skill", id, actorId);
  const snapshot = () => edits.read({ orgId: reader, actorId, skillId: id, versionId });
  assert.equal(await directory(), null);
  assert.equal(await snapshot(), null);
  // Recreate the historical grants generated for the original organization during migration.
  await fixtureOwner.withoutTenant(s => s.query(
    "INSERT INTO ai_catalog_legacy_access(org_id,kind,entity_id,version_id) VALUES($1,'skill',$2,NULL),($1,'skill',$2,$3)",
    [reader,id,versionId],
  ));
  await db.withTenant(reader, s => s.query(
    "INSERT INTO capability_listings(id,org_id,kind,name,scope,owner_team_id) VALUES($1,$2,'skill','Historical team skill','team-only','shared-file-team')", [id,reader],
  ));
  assert.equal(await assets.getDirectory(reader, "skill", id), null);
  assert.equal(await assets.getDirectory(reader, "skill", id, outsider), null);
  assert.equal(await assets.readFile(reader, "skill", id, "SKILL.md", outsider), null);
  assert.equal(await edits.read({ orgId: reader, actorId: outsider, skillId:id, versionId }), null);
  assert.equal((await directory())?.readOnly, true);
  assert.equal((await snapshot())?.versionId, versionId);
  assert.equal(await assets.getDirectory(toOrgId("unrelated-reader"), "skill", id), null);
  await db.withTenant(platform, s => catalog.catalogMarkPublished(s, "skill", id, versionId, actorId));
  await db.withTenant(reader,s=>catalog.catalogRecordEnablement(s,reader,"skill",id,versionId,id,versionId,actorId,"shared-file-enabled"));
  await assertTeamSkillVisibility(db, reader, id, versionId, actorId, outsider);
  assert.equal((await directory())?.currentVersionId, versionId);
  assert.equal((await directory())?.readOnly, true);
  assert.equal((await assets.readFile(reader, "skill", id, "SKILL.md", actorId))?.body, "# Shared bytes");
  const files = await snapshot();
  assert.equal(files?.readOnly, true);
  assert.equal(files.files[0]?.contentBase64, Buffer.from("# Shared bytes").toString("base64"));
  assert.equal(await assets.writeFile(reader, "skill", id, "SKILL.md", "changed"), null);
  assert.equal(await assets.renameFile(reader, "skill", id, "SKILL.md", "moved"), null);
  assert.equal(await assets.deleteFile(reader, "skill", id, "SKILL.md"), null);
  await assert.rejects(edits.append({ orgId: reader, actorId, skillId: id, expectedVersionId: versionId, files: files.files, contentDigest: files.contentDigest }), {code:"EDIT_READ_ONLY"});
  await db.withTenant(platform, s => catalog.catalogDisable(s, platform, "skill", id));
  assert.equal(await directory(), null);
  assert.equal(await snapshot(), null);
}
