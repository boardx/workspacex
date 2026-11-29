import {it,expect,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import type {ArtifactRepository,ArtifactVersionRecord} from '../../src/application/artifact/ports';
import {publishPrdArtifact} from '../../src/application/work-content/prd-publication';
import {prdRevisionGraph} from '../../src/infrastructure/workflow/prd-revision-graph';
import {FsObjectStore} from '../../src/infrastructure/storage/fs-object-store';
import type {WorkflowInstanceRepository} from '../../src/application/workflow/workflow-ports';
import type {WorkflowStageOutputStore} from '../../src/application/workflow/workflow-runtime-ports';
import type {EffectGateway} from '../../src/application/workflow/effect-gateway';
import type {StageExecution} from '../../src/application/workflow/run-instance';
import type {WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
import {assemblePrdArtifact,prdStageOutputsFrom} from '../../src/domain/work-content/prd-artifact';
it('finalized edit effect replays after lost stage output without duplicating or rejecting its own file version',async()=>{
 const root=await mkdtemp(join(tmpdir(),'r24-replay-'));let id=0,head=0;
 const versions=new Map<string,ArtifactVersionRecord>();
 const repo={createArtifact:async()=>{},headVersionNumber:async()=>head,createVersion:vi.fn(async(row:ArtifactVersionRecord)=>{versions.set(row.id,row);head=row.versionNumber;}),findVersion:async(_o:unknown,v:string)=>versions.get(v)??null} as unknown as ArtifactRepository;
 try{
 const files={store:new FsObjectStore(root),repo,ids:{next:()=>`id-${++id}`}};
 const prd=assemblePrdArtifact(prdStageOutputsFrom({frame:{problemStatement:'Synthetic source problem',evidenceRefs:['synthetic:one'],confidence:'low'},prioritize:{ranking:[{id:'R1',priority:'must'}]},revise:{title:'Source',requirements:[{id:'R1',text:'Original text'}]},kpi:{kpis:[{name:'Metric',definition:'Declared denominator'}]}}));
 const source=await publishPrdArtifact(files,{orgId:'org',instanceId:'source',initiatorUserId:'user',prd});
 const approvedContent={kind:'w029-prd-review',documentId:'source',reviewVersion:'a'.repeat(64),prdDigest:prd.digest,contentHash:source.file.contentHash,sources:['frame','prioritize','revise','kpi'].map(stageId=>({stageId,outputId:stageId,outputDigest:'b'.repeat(64),pinnedSkills:[]}))};
 const outputs={find:async(_o:unknown,instance:string,stage:string)=>instance==='source'&&stage==='persist'?{content:{prd,file:source.file,approvedContent,approval:{gateId:'g4-source',decidedBy:'user'}}}:null} as unknown as WorkflowStageOutputStore;
 const instances={find:async(_o:unknown,instanceId:string)=>({instanceId,initiatorUserId:'user',agentId:'agent',agentVersionId:'agent-v1'})} as unknown as WorkflowInstanceRepository;
 let cached:unknown=null,calls=0;
 const gateway={execute:async(_lease:unknown,_cmd:unknown,tool:()=>Promise<unknown>)=>{if(cached)return {result:cached};calls++;cached=await tool();return {result:cached};}} as unknown as EffectGateway;
 const graph=prdRevisionGraph({files,outputs,instances,effects:()=>gateway,get:async()=>({workflowKey:'problem-to-prd',definitionVersion:2,status:'succeeded'} as WorkflowInstanceProjection)});
 const exec={instanceId:'revision',stageId:'edit',attempt:1,lease:{orgId:'org',instanceId:'revision'},pinnedSkills:[],approval:null,input:{sourceInstanceId:'source',expectedVersionId:source.file.versionId,expectedHeadVersion:1,title:'User revision',requirementTexts:[{id:'R1',text:'Human revised text'}]}} as unknown as StageExecution;
 const work=graph.stages.find(s=>s.stageId==='edit')!.work;
 const first=await work(exec);expect(head).toBe(2);
 // Deliberately do not persist the returned stage row: this is the crash boundary.
 const replayed=await work(exec);expect(replayed).toEqual(first);expect(calls).toBe(1);expect(repo.createVersion).toHaveBeenCalledTimes(2);expect(head).toBe(2);
 const freshGateway={execute:async(_lease:unknown,_cmd:unknown,tool:()=>Promise<unknown>)=>({result:await tool()})} as unknown as EffectGateway;
 const fresh=prdRevisionGraph({files,outputs,instances,effects:()=>freshGateway,get:async()=>({workflowKey:'problem-to-prd',definitionVersion:2,status:'succeeded'} as WorkflowInstanceProjection)});
 await expect(fresh.stages.find(s=>s.stageId==='edit')!.work({...exec,instanceId:'other-revision'})).rejects.toThrow('PRD_REVISION_VERSION_CHANGED');expect(repo.createVersion).toHaveBeenCalledTimes(2);
 }finally{await rm(root,{recursive:true,force:true});}
});
