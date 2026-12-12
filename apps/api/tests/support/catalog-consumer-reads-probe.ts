import { catalogRecordEnablement } from "../../src/infrastructure/ai-catalog/catalog-storage";
import assert from "node:assert/strict";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { discloseDecided, isDisclosed } from "../../src/application/security/permission-filter";
import { decideCapabilityVisibility } from "../../src/domain/identity/capability-listing";
import { PLATFORM_ORG_ID, toOrgId } from "../../src/domain/org-id";
import { PgCreateAgentRepository } from "../../src/infrastructure/agent/pg-create-agent-repository";
import { PgAgentSkillPinsRepository } from "../../src/infrastructure/agent/pg-agent-skill-pins-repository";
import { PgDigitalInterviewRepository } from "../../src/infrastructure/interview/pg-digital-interview-repository";
import { PgCanvasSegmentSkillRepository } from "../../src/infrastructure/canvas/pg-canvas-segment-skill-repository";
import { PgPortableExportRepository } from "../../src/infrastructure/localization/pg-portable-export-repository";
import { seedOrg, seedAgendaSegment } from "./db";

export async function verifyCatalogConsumerReads(app: DatabasePort, presetId: string) {
  const org = toOrgId("consumer-read-probe");
  const other = toOrgId("workflow-pin-tenant-b");
  const workshop = "consumer-read-workshop";
  const segment = "consumer-read-segment";
  await seedOrg({orgId:org,projectId:workshop});
  await seedAgendaSegment(org,workshop,segment);
  await app.withTenant(org,async s=>{
    for(const [kind,id] of [["agent",presetId],["skill","workflow-public"]]){
      const release=(await s.query<{version_id:string}>("SELECT version_id FROM ai_catalog_offers($1) WHERE entity_id=$2 ORDER BY published_at DESC LIMIT 1",[kind,id])).rows[0]!;
      await catalogRecordEnablement(s,org,kind!,id!,release.version_id,id!,release.version_id,"fixture",release.version_id);
    }
  });
  const graph = new PgCreateAgentRepository(app);
  assert.equal((await graph.findForCapabilityGraph(org,presetId))?.agentId,presetId);
  assert.equal((await new PgAgentSkillPinsRepository(app).readPins({orgId:org,agentId:presetId})).kind,"ok");
  const expert = new PgDigitalInterviewRepository(app);
  assert.equal((await expert.listVisibleExperts({orgId:org,viewerUserId:"viewer"})).length,0);
  await app.withTenant(org,s => s.query(
    `INSERT INTO capability_listings(id,org_id,kind,name,abbr,duty,scope,enabled)
     VALUES($1,$2,'agent','Probe','PR','Probe','org-wide',true)`, [presetId,org],
  ));
  assert.equal((await expert.listVisibleExperts({orgId:org,viewerUserId:"viewer"}))[0]?.agentDefinitionId,presetId);
  assert.equal((await expert.listVisibleExperts({orgId:other,viewerUserId:"viewer"})).length,0);
  const canvas = new PgCanvasSegmentSkillRepository(app);
  for (const skillKey of ["workflow-public","workflow-historical"]) {
    await canvas.upsertBinding({orgId:org,agendaSegmentId:segment,workshopId:workshop,bindingId:"b-"+skillKey,skillKey,runMode:"once"});
  }
  const decision = decideCapabilityVisibility({decisionId:"read",orgRole:"admin",requesterTeamId:null,scope:"org-wide",ownerTeamId:null});
  const bindings = (await canvas.listBindings(org,segment,workshop)).map(row => discloseDecided(row,decision)).filter(isDisclosed);
  assert.deepEqual(bindings.map(row => [row.payload.skillKey,row.payload.displayName]), [
    ["workflow-historical",null], ["workflow-public","workflow-public"],
  ]);
  const exporter = new PgPortableExportRepository(app);
  const authorized = () => decision;
  assert.equal(await exporter.get({orgId:other,kind:"agent",entityId:presetId,authorize:authorized}),null);
  const exported = await exporter.get({orgId:toOrgId(PLATFORM_ORG_ID),kind:"agent",entityId:presetId,authorize:authorized});
  assert.ok(exported && "agents" in exported && exported.agents[0]?.instructions);
}
