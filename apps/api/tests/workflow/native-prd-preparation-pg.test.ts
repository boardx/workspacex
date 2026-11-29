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
import {FsObjectStore} from '../../src/infrastructure/storage/fs-object-store';
import {materializeArtifact} from '../../src/application/artifact/materialize-artifact';
import {prdQuestionPublicationParts} from '../../src/application/work-content/prd-question-publication';
import {assemblePrdArtifact,prdStageOutputsFrom} from '../../src/domain/work-content/prd-artifact';
import {PgWorkflowStageOutputStore} from '../../src/infrastructure/workflow/pg-workflow-event-store';
import {createWorkflowRuntime} from '../../src/infrastructure/workflow/create-workflow-runtime';
import {toOrgId} from '../../src/domain/org-id';
import {migrateOnce,resetOrgs,asOwner,asApp} from '../support/db';
import {seedWorkflowOrg} from './wf03-fixtures';
import {seedWf04Instance,setInstanceStatus} from './wf04-fixtures';
const ORG='org-r48',FOREIGN='org-r48-other',A='u-r48-a',B='u-r48-b';
let db:PgDatabase,pool:pg.Pool,root:string;
beforeAll(async()=>{await migrateOnce();db=new PgDatabase(appConfig());pool=new pg.Pool({...appConfig(),max:2});root=await mkdtemp(join(tmpdir(),'r48-prd-'));},60000);
afterAll(async()=>{await resetOrgs(ORG,FOREIGN);await db?.close();await pool?.end();if(root)await rm(root,{recursive:true,force:true});});
it('native readonly preparation and existing canonical consumer share deterministic blockers from exact PG/file versions, preserve stale/refusal and never write',async()=>{
 await resetOrgs(ORG,FOREIGN);await seedWorkflowOrg(ORG,[{userId:A},{userId:B}],'agent-r48');await seedWorkflowOrg(FOREIGN,[{userId:A}],'agent-r48-other');
 const files={repo:new PgArtifactRepository(db),store:new FsObjectStore(root),ids:{next:()=>randomUUID()}};
 const outputs=new PgWorkflowStageOutputStore(db);
 const makeService=()=>createWorkflowRuntime(db,pool,{content:{materialization:{...files,store:new FsObjectStore(root)},skills:{run:async()=>{throw Error('NO_SKILL_IN_PREPARATION_TEST');}},notifications:{publish:async()=>{throw Error('NO_NOTIFY');},supersede:async()=>{throw Error('NO_NOTIFY');}}}}).service;
 const service=makeService();
 const facts=()=>asOwner(async c=>(await c.query('SELECT (SELECT count(*)::int FROM artifact_versions WHERE org_id=$1) AS versions,(SELECT count(*)::int FROM workflow_instances WHERE org_id=$1) AS instances,(SELECT count(*)::int FROM workflow_stage_outputs WHERE org_id=$1) AS outputs,(SELECT count(*)::int FROM tasks WHERE org_id=$1) AS tasks,(SELECT count(*)::int FROM workflow_receipts WHERE org_id=$1) AS receipts',[ORG])).rows[0]);
 let artifactId:string|undefined;
 const refs=[];const results=[];
 for(let n=1;n<=3;n++){
  const id=`wi-r48-${n}`,title=`Synthetic PRD revision ${n}`;
  await seedWf04Instance(ORG,id,{key:'problem-to-prd',version:2,initiatorUserId:A,agentId:'agent-r48',agentVersionId:'agent-r48-v1'});
  const prd=assemblePrdArtifact(prdStageOutputsFrom({frame:{problemStatement:title,evidenceRefs:['synthetic:r48'],confidence:'low'},prioritize:{ranking:[{id:'R1',priority:'must'}]},revise:{title,requirements:[{id:'R1',text:title}]},kpi:{kpis:[{name:'Review',definition:'Synthetic only'}]}}));
  const questions=n<3?[{id:`Q-R48-${n}`,text:`Synthetic blocking question ${n}`,blocking:true}]:[];
  const parts=prdQuestionPublicationParts({instanceId:id,initiatorUserId:A,prd},questions);
  const file=PrdFileReceipt.parse(await materializeArtifact(files,{orgId:toOrgId(ORG),artifactId,projectId:`proj-${ORG}`,source:'ai-generated',title,actorId:A,versionCreatorKind:'user',versionChangeSource:'materialize',parts}));artifactId=file.artifactId;
  // Isolated pre-approved dependency fixture only. No human approval API, real signoff or Skill evidence.
  const approvedContent={kind:'w029-prd-review',documentId:id,reviewVersion:'a'.repeat(64),prdDigest:prd.digest,contentHash:file.contentHash,sources:['frame','prioritize','revise','kpi'].map(stageId=>({stageId,outputId:stageId+'-fixture',outputDigest:'b'.repeat(64),pinnedSkills:[]}))};
  await outputs.put(ORG,id,{stageId:'persist',attempt:1,outputId:'out-'+id,label:'ISOLATED_APPROVAL_FIXTURE_NOT_REAL_SIGNOFF',content:{prd,file,approvedContent,approval:{gateId:'synthetic-prd-review-fixture',decidedBy:B}}});await setInstanceStatus(ORG,id,'succeeded');
  const ref={documentId:id,versionId:file.versionId};refs.push(ref);
  const before=await facts(),prepared=await service.preparePrdReadiness(ORG,A,ref);
  expect(prepared.output.status).toBe(n<3?'prd_not_ready':'canonical_input_clear_not_s067');expect(prepared.output.blockers.map(b=>b.questionId)).toEqual(n<3?[`Q-R48-${n}`]:[]);
  expect(prepared).toMatchObject({sourceFormat:'W029_NATIVE_PRD_NOT_S067_1_1',requiresSemanticReview:true,publishes:false,checks:{requirements:'UNCHECKED_LEGACY_FORMAT',goals:'UNCHECKED_LEGACY_FORMAT',semanticAssessment:'NOT_EXECUTED'}});
  expect(await service.canonicalPrdQuestions(ORG,A,id,{artifactId:file.artifactId,versionId:file.versionId,contentHash:file.contentHash})).toEqual(prepared.output);
  expect(await makeService().preparePrdReadiness(ORG,A,ref)).toEqual(prepared);expect(await facts()).toEqual(before);results.push(prepared);
 }
 const before=await facts();expect(before).toEqual({versions:3,instances:3,outputs:3,tasks:0,receipts:0});
 const stale=await service.preparePrdReadiness(ORG,A,refs[0]);expect(stale.output.status).toBe('stale_prd');expect(stale.output.blockers.map(b=>b.questionId)).toEqual(['Q-R48-1']);expect(stale.checks.blockingQuestions).toBe('NOT_CURRENT_OR_UNAVAILABLE');
 for(const [org,user,ref] of [[ORG,B,refs[2]],[FOREIGN,A,refs[2]],[ORG,A,{...refs[2],versionId:'wrong-version'}]] as const){const error=await service.preparePrdReadiness(org,user,ref).catch(e=>e);expect(error.code).toBe('PRD_REFERENCE_UNAVAILABLE');expect(error.cause).toBeUndefined();expect(JSON.stringify(error)).not.toMatch(/Synthetic|Q-R48/);}
 await asApp(ORG,c=>c.query('DELETE FROM org_memberships WHERE org_id=$1 AND user_id=$2',[ORG,A]));await expect(service.preparePrdReadiness(ORG,A,refs[2])).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');expect(await facts()).toEqual(before);
 if(process.env.WORK_STACK_EVIDENCE_FILE)await writeFile(process.env.WORK_STACK_EVIDENCE_FILE,JSON.stringify({scope:'R48 real PG/runtime/file/native consumer; synthetic PRDs and explicit pre-approved fixture rows, NOT human approval or S067 execution',database:process.env.WORKSPACEX_DB,refs,results,stale,before,after:await facts(),denials:['same org other initiator','foreign org','wrong version','org membership revoked'],approvalOrigin:'ISOLATED_FIXTURE_NOT_REAL_SIGNOFF',published:false},null,2)+'\n');
},60000);
