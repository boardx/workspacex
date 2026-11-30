import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {PgDatabase} from '../../src/infrastructure/db/pg-database';
import {appConfig} from '../../src/infrastructure/db/pg-config';
import {FsObjectStore} from '../../src/infrastructure/storage/fs-object-store';
import {PgArtifactRepository} from '../../src/infrastructure/artifact/pg-artifact-repository';
import {materializeArtifact} from '../../src/application/artifact/materialize-artifact';
import {PgProcessInputInspector} from '../../src/infrastructure/work-content/pg-process-input-inspector';
import {toOrgId} from '../../src/domain/org-id';
import {migrateOnce,seedOrg,resetOrgs,addOrgMember,addProjectMember,asOwner,asApp} from '../support/db';
const ORG='org-r47',FOREIGN='org-r47-other',PROJECT='proj-r47',A='u-r47-a',B='u-r47-b';
let db:PgDatabase,root:string;
beforeAll(async()=>{await migrateOnce();db=new PgDatabase(appConfig());root=await mkdtemp(join(tmpdir(),'r47-process-'));},60000);
afterAll(async()=>{await resetOrgs(ORG,FOREIGN);await db?.close();if(root)await rm(root,{recursive:true,force:true});});
it('native readonly source inspection distinguishes declared evidence gaps, reopens exact versions and refuses unauthorized/revoked/malformed inputs without writes',async()=>{
 await resetOrgs(ORG,FOREIGN);await seedOrg({orgId:ORG,projectId:PROJECT});await seedOrg({orgId:FOREIGN,projectId:'proj-r47-other'});
 for(const user of [A,B])await addOrgMember(ORG,user,'consultant',null);await addOrgMember(FOREIGN,A,'consultant',null);await addProjectMember(ORG,PROJECT,A,'member',null,false);
 const files={repo:new PgArtifactRepository(db),store:new FsObjectStore(root),ids:{next:()=>randomUUID()}};
 const source=await materializeArtifact(files,{orgId:toOrgId(ORG),projectId:PROJECT,source:'upload',title:'Synthetic process policy',actorId:A,parts:{original:Buffer.from('Synthetic documented handoff: review then archive')}});
 const event=await materializeArtifact(files,{orgId:toOrgId(ORG),projectId:PROJECT,source:'upload',title:'Synthetic declared process events',actorId:A,parts:{original:Buffer.from('synthetic-event-1: review 09:00; archive 09:20')}});
 const base={mode:'diagnose_and_plan',processKey:'synthetic-handoff',processName:'Synthetic handoff',processOwnerRole:'declared-owner-not-verified',policyRef:'unresolved-policy',locale:'en-US',timeZone:'UTC',trigger:{reason:'periodic-review',problemStatement:'Declared handoff delay'},evidence:[{kind:'policy-doc',ref:`artifact-version:${source.versionId}`} ]};
 const service=new PgProcessInputInspector(db,new FsObjectStore(root));
 const counts=()=>asOwner(async c=>(await c.query('SELECT (SELECT count(*)::int FROM artifact_versions WHERE org_id=$1) AS versions,(SELECT count(*)::int FROM workflow_instances WHERE org_id=$1) AS workflows,(SELECT count(*)::int FROM tasks WHERE org_id=$1) AS tasks,(SELECT count(*)::int FROM provenance_events WHERE org_id=$1) AS events',[ORG])).rows[0]);
 const before=await counts(),first=await service.inspect(ORG,A,base,PROJECT);expect(first.issues).toContain('NO_OBSERVATIONAL_SOURCE_DECLARED');expect(first.sources[0]).toMatchObject({versionId:source.versionId,contentHash:source.contentHash});
 expect(await new PgProcessInputInspector(db,new FsObjectStore(root)).inspect(ORG,A,base,PROJECT)).toEqual(first);
 const second=await service.inspect(ORG,A,{...base,evidence:[...base.evidence,{kind:'event-log',ref:`artifact-version:${event.versionId}`}]},PROJECT);
 expect(second.sources).toHaveLength(2);expect(second.issues).not.toContain('NO_OBSERVATIONAL_SOURCE_DECLARED');expect(second.observationVerified).toBe(false);expect(second.ownerBindingVerified).toBe(false);expect(second.workflowReady).toBe(false);
 const invalid=[{...base,trigger:undefined},{...base,timeZone:'Invalid/Zone'},{...base,evidence:[base.evidence[0],base.evidence[0]]},{...base,mode:'pilot_review',planInstanceRef:undefined},{...base,evidence:[{kind:'policy-doc',ref:'artifact-version:wrong-version'}]}];
 for(const raw of invalid)await expect(service.inspect(ORG,A,raw,PROJECT)).rejects.toThrow('PROCESS_INPUT_UNAVAILABLE');
 for(const [org,user] of [[ORG,B],[FOREIGN,A]]){const error=await service.inspect(org!,user!,base,PROJECT).catch(e=>e);expect(error.code).toBe('PROCESS_INPUT_UNAVAILABLE');expect(error.cause).toBeUndefined();expect(JSON.stringify(error)).not.toContain('Synthetic');}
 await asApp(ORG,c=>c.query('DELETE FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3',[ORG,PROJECT,A]));await expect(service.inspect(ORG,A,base,PROJECT)).rejects.toThrow('PROCESS_INPUT_UNAVAILABLE');
 expect(await counts()).toEqual(before);expect(before).toMatchObject({versions:2,workflows:0,tasks:0});
 if(process.env.WORK_STACK_EVIDENCE_FILE)await writeFile(process.env.WORK_STACK_EVIDENCE_FILE,JSON.stringify({scope:'R47 real PG/identity/file hash reads; synthetic uploads; no model/Skill/HTTP/browser/owner decision',database:process.env.WORKSPACEX_DB,first,second,before,after:await counts(),denied:['missing trigger','invalid timezone','duplicate exact source','pilot references absent','wrong version','same-org nonmember','foreign org','project member revoked']},null,2)+'\n');
},60000);

it('reopens pilot metric summaries using native authorized sources and rejects a revoked role', async () => {
 await resetOrgs(ORG);
 await seedOrg({orgId:ORG,projectId:PROJECT});
 for(const user of [A,B]) await addOrgMember(ORG,user,'consultant',null);
 await addProjectMember(ORG,PROJECT,A,'member',null,false);
 const files={repo:new PgArtifactRepository(db),store:new FsObjectStore(root),ids:{next:()=>randomUUID()}};
 const upload=async (title:string,role:string)=>materializeArtifact(files,{
  orgId:toOrgId(ORG),projectId:PROJECT,source:'upload',title,actorId:A,
  parts:{original:Buffer.from(JSON.stringify({
   kind:'w055-pilot-series-v1',processKey:'intake',planInstanceRef:'unverified-plan',pilotId:'pilot-one',role,
   points:[{at:'2026-02-01T01:00:00Z',value:0},{at:'2026-02-01T02:00:00Z',value:8}],
  }))},
 });
 const metric=await upload('Fixture primary series','metric');
 const counter=await upload('Fixture counter series','counter-metric');
 const base={
  mode:'pilot_review',processKey:'intake',processName:'Synthetic intake',processOwnerRole:'not-verified',
  policyRef:'not-resolved',planInstanceRef:'unverified-plan',locale:'en-US',timeZone:'UTC',
  pilotResults:[{pilotId:'pilot-one',metricSeriesRef:`artifact-version:${metric.versionId}`,
   counterMetricSeriesRef:`artifact-version:${counter.versionId}`}],
 };
 const service=new PgProcessInputInspector(db,files.store);
 const inspected=await service.inspect(ORG,A,base,PROJECT,{requireCurrentSources:true});
 expect(inspected).toMatchObject({
  pilotEvidence:[{pilotId:'pilot-one',metric:{versionId:metric.versionId,contentHash:metric.contentHash},
   counterMetric:{versionId:counter.versionId,contentHash:counter.contentHash},
   metricCheck:{status:'shape-verified',pointCount:2},counterMetricCheck:{status:'shape-verified',pointCount:2}}],
  ownerBindingVerified:false,observationVerified:false,workflowReady:false,writes:false,
 });
 expect(await new PgProcessInputInspector(db,new FsObjectStore(root)).inspect(ORG,A,base,PROJECT)).toEqual(inspected);
 expect(inspected.issues).toContain('PLAN_AND_METRIC_REFERENCES_REQUIRE_SEPARATE_RESOLVERS');
 expect(JSON.stringify(inspected)).not.toContain('"points"');
 const wrongPlan=await service.inspect(ORG,A,{...base,planInstanceRef:'another-plan'},PROJECT);
 expect(wrongPlan.pilotEvidence?.[0]?.metricCheck).toEqual({status:'invalid-series',pointCount:null});
 const wrongPilot=await service.inspect(ORG,A,{
  ...base,pilotResults:[{...base.pilotResults[0],pilotId:'other'}],
 },PROJECT);
 expect(wrongPilot.pilotEvidence?.[0]?.metricCheck).toEqual({status:'invalid-series',pointCount:null});
 await expect(service.inspect(ORG,B,base,PROJECT)).rejects.toThrow('PROCESS_INPUT_UNAVAILABLE');
 await asApp(ORG,c=>c.query('DELETE FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3',[ORG,PROJECT,A]));
 await expect(service.inspect(ORG,A,base,PROJECT)).rejects.toThrow('PROCESS_INPUT_UNAVAILABLE');
 if(process.env.W055_PILOT_EVIDENCE_FILE)await writeFile(process.env.W055_PILOT_EVIDENCE_FILE,JSON.stringify({
  scope:'isolated native PostgreSQL and object-store reread, no HTTP/browser/H4 approval',
  inspected,wrongPlan,wrongPilot,refusals:['nonmember','revoked project member'],
 },null,2)+'\n');
},60000);
