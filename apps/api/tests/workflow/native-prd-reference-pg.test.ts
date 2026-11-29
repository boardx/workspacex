import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {PrdFileReceipt} from '@repo/contracts/work-content';
import {PgDatabase} from '../../src/infrastructure/db/pg-database';
import {appConfig} from '../../src/infrastructure/db/pg-config';
import {PgArtifactRepository} from '../../src/infrastructure/artifact/pg-artifact-repository';
import {PgWorkflowStageOutputStore} from '../../src/infrastructure/workflow/pg-workflow-event-store';
import {createWorkflowRuntime} from '../../src/infrastructure/workflow/create-workflow-runtime';
import {FsObjectStore} from '../../src/infrastructure/storage/fs-object-store';
import {materializeArtifact} from '../../src/application/artifact/materialize-artifact';
import {prdPublicationParts} from '../../src/application/work-content/prd-publication';
import {assemblePrdArtifact,prdStageOutputsFrom} from '../../src/domain/work-content/prd-artifact';
import {toOrgId} from '../../src/domain/org-id';
import {migrateOnce,resetOrgs,asApp,addProjectMember,asOwner} from '../support/db';
import {seedWorkflowOrg} from './wf03-fixtures';
import {seedWf04Instance,setInstanceStatus} from './wf04-fixtures';
const ORG='org-r41-ref',FOREIGN='org-r41-foreign',A='u-r41-a',B='u-r41-b';
let db:PgDatabase,pool:pg.Pool,root:string;
beforeAll(async()=>{await migrateOnce();db=new PgDatabase(appConfig());pool=new pg.Pool({...appConfig(),max:2});root=await mkdtemp(join(tmpdir(),'r41-ref-'));},60000);
afterAll(async()=>{await resetOrgs(ORG,FOREIGN);await db?.close();await pool?.end();if(root)await rm(root,{recursive:true,force:true});});
it('real PG native service: two project owners reopen exact bytes; peers, wrong org/version and revoked membership are refused',async()=>{
 await resetOrgs(ORG,FOREIGN);
 await seedWorkflowOrg(ORG,[{userId:A},{userId:B}],'agent-r41');
 await seedWorkflowOrg(FOREIGN,[{userId:A}],'agent-r41-foreign');
 const projects=[`proj-${ORG}`,'proj-r41-b'];
 await asApp(ORG,async c=>{await c.query("INSERT INTO projects(id,org_id,name,kind) VALUES($1,$2,'Cedar B','workshop')",[projects[1],ORG]);await c.query('INSERT INTO workshops(id,org_id) VALUES($1,$2)',[projects[1],ORG]);});
 await addProjectMember(ORG,projects[0]!,A,'member',null,false);await addProjectMember(ORG,projects[1]!,B,'member',null,false);
 const files={repo:new PgArtifactRepository(db),store:new FsObjectStore(root),ids:{next:()=>randomUUID()}};
 const outputs=new PgWorkflowStageOutputStore(db);
 const refs=[];
 for(const [i,user] of [A,B].entries()){
  const id=`wi-r41-${i}`,text=i===0?'Synthetic Cedar PDF export':'Synthetic Cedar CSV export';
  await seedWf04Instance(ORG,id,{key:'problem-to-prd',version:2,initiatorUserId:user,agentId:'agent-r41',agentVersionId:'agent-r41-v1'});
  const prd=assemblePrdArtifact(prdStageOutputsFrom({frame:{problemStatement:text,evidenceRefs:['synthetic:r41'],confidence:'low'},prioritize:{ranking:[{id:'R1',priority:'must'}]},revise:{title:text,requirements:[{id:'R1',text}]},kpi:{kpis:[{name:'Review',definition:'Synthetic only'}]}}));
  const file=PrdFileReceipt.parse(await materializeArtifact(files,{orgId:toOrgId(ORG),projectId:projects[i]!,source:'ai-generated',title:prd.title,actorId:user,versionCreatorKind:'user',versionChangeSource:'materialize',parts:prdPublicationParts({instanceId:id,initiatorUserId:user,prd})}));
  await outputs.put(ORG,id,{stageId:'persist',attempt:1,outputId:`out-${id}`,label:'Synthetic persisted fixture; no human approval',content:{prd,file}});
  await setInstanceStatus(ORG,id,'succeeded');
  refs.push({documentId:id,versionId:file.versionId});
 }
 // Fail-closed unused execution ports: this test reads, never executes a Skill/model or notification.
 const createService=()=>createWorkflowRuntime(db,pool,{content:{materialization:{...files,store:new FsObjectStore(root)},skills:{run:async()=>{throw Error('NO_SKILL_EXECUTION_IN_REFERENCE_TEST');}},notifications:{publish:async()=>{throw Error('NO_NOTIFY');},supersede:async()=>{throw Error('NO_NOTIFY');}}}}).service;
 const service=createService();
 const a=await service.nativePrdReference(ORG,A,refs[0]);const b=await service.nativePrdReference(ORG,B,refs[1]);
 expect(a.file.markdown).toContain('Synthetic Cedar PDF');expect(b.file.markdown).toContain('Synthetic Cedar CSV');expect(a.prd.digest).not.toBe(b.prd.digest);
 expect(await createService().nativePrdReference(ORG,A,refs[0])).toEqual(a);
 expect(a.approval).toBeUndefined();
 // Existing internal handoff path must not promote readable fixture bytes to approval.
 const before=await asOwner(c=>c.query('SELECT (SELECT count(*)::int FROM workflow_instances WHERE org_id=$1) AS instances,(SELECT count(*)::int FROM workflow_stage_outputs WHERE org_id=$1) AS outputs,(SELECT count(*)::int FROM tasks WHERE org_id=$1) AS tasks,(SELECT count(*)::int FROM artifact_versions WHERE org_id=$1) AS files,(SELECT count(*)::int FROM workflow_receipts WHERE org_id=$1) AS receipts',[ORG]));
 await expect(service.checkPrdHandoff(ORG,A,refs[0]!.documentId,{artifactId:a.file.artifactId,versionId:a.file.versionId,contentHash:a.file.contentHash})).rejects.toMatchObject({code:'prd_review_required'});
 const after=await asOwner(c=>c.query('SELECT (SELECT count(*)::int FROM workflow_instances WHERE org_id=$1) AS instances,(SELECT count(*)::int FROM workflow_stage_outputs WHERE org_id=$1) AS outputs,(SELECT count(*)::int FROM tasks WHERE org_id=$1) AS tasks,(SELECT count(*)::int FROM artifact_versions WHERE org_id=$1) AS files,(SELECT count(*)::int FROM workflow_receipts WHERE org_id=$1) AS receipts',[ORG]));
 expect(after.rows).toEqual(before.rows);expect(after.rows[0]).toMatchObject({instances:2,outputs:2,tasks:0,files:2,receipts:0});
expect(a.file).not.toHaveProperty('materializedKeys');
 for(const [org,user,ref] of [[ORG,B,refs[0]],[ORG,A,refs[1]],[FOREIGN,A,refs[0]],[ORG,A,{...refs[0],versionId:'absent-version'}]] as const){
  const error=await service.nativePrdReference(org,user,ref).catch(e=>e);
  expect(error.code).toBe('PRD_REFERENCE_UNAVAILABLE');expect(error.message).toBe('PRD_REFERENCE_UNAVAILABLE');expect(error.cause).toBeUndefined();expect(JSON.stringify(error)).not.toMatch(/Cedar|storage|markdown/);
 }
 await asApp(ORG,c=>c.query('DELETE FROM org_memberships WHERE org_id=$1 AND user_id=$2',[ORG,A]));
 await expect(service.nativePrdReference(ORG,A,refs[0])).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
 expect(await service.nativePrdReference(ORG,B,refs[1])).toEqual(b);
 const count=await asOwner(c=>c.query('SELECT count(*)::int AS n FROM artifact_versions WHERE org_id=$1',[ORG]));expect(count.rows[0]?.n).toBe(2);
 if(process.env.WORK_STACK_EVIDENCE_FILE){
  const stored=await asOwner(c=>c.query('SELECT a.id,a.project_id,v.id AS version_id,v.content_hash,v.pinned_by FROM artifacts a JOIN artifact_versions v ON v.artifact_id=a.id AND v.org_id=a.org_id WHERE a.org_id=$1 ORDER BY a.project_id',[ORG]));
  await writeFile(process.env.WORK_STACK_EVIDENCE_FILE,JSON.stringify({scope:'R41/R42 real isolated PostgreSQL/runtime service/FsObjectStore; fixture-generated PRDs, no Skill/model/HTTP/browser/human approval',database:process.env.WORKSPACEX_DB,orgId:ORG,members:[A,B],projectIds:projects,references:refs,stored:stored.rows,readback:{firstHash:a.file.contentHash,secondHash:b.file.contentHash,differentPrdDigests:a.prd.digest!==b.prd.digest,reopenedSame:true},denied:['same-org other initiator (both directions)','foreign org','wrong version','org membership revoked'],error:'PRD_REFERENCE_UNAVAILABLE',hasCause:false,artifactVersionCount:count.rows[0]?.n,handoffRefusedNoWrites:{before:before.rows[0],after:after.rows[0]},newReadAuditEvents:false,approvalCreated:false},null,2)+'\n');
 }

},60000);
