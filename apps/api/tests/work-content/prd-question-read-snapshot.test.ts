import {it,expect} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {ArtifactRepository,ArtifactVersionRecord,ObjectStore} from '../../src/application/artifact/ports';
import type {WorkflowStageOutputStore} from '../../src/application/workflow/workflow-runtime-ports';
import type {WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
import {FsObjectStore} from '../../src/infrastructure/storage/fs-object-store';
import {materializeArtifact} from '../../src/application/artifact/materialize-artifact';
import {prdQuestionPublicationParts} from '../../src/application/work-content/prd-question-publication';
import {resolveNativePrdReference} from '../../src/application/work-content/resolve-native-prd-reference';
import {assemblePrdArtifact,prdStageOutputsFrom} from '../../src/domain/work-content/prd-artifact';
import {toOrgId} from '../../src/domain/org-id';
it('canonical questions derive from the SAME hash-verified provenance bytes; a changed second read cannot replace approved content',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'r27-file-snapshot-'));let version:ArtifactVersionRecord|null=null,seq=0;
 try{const repo={createArtifact:async()=>{},headVersionNumber:async()=>version?.versionNumber??0,createVersion:async(v:ArtifactVersionRecord)=>{version=v;},findVersion:async()=>version} as unknown as ArtifactRepository,store=new FsObjectStore(dir),org='org-snapshot';
 const prd=assemblePrdArtifact(prdStageOutputsFrom({frame:{problemStatement:'p',evidenceRefs:['synthetic:s'],confidence:'medium'},prioritize:{ranking:[{id:'R1',priority:'must'}]},draft:{title:'t',requirements:[{id:'R1',text:'r'}]},revise:{title:'revised',requirements:[{id:'R1',text:'revised r'}]},kpi:{kpis:[{name:'k',definition:'d'}]}})),question={id:'Q1',blocking:true,text:'the approved blocker'},args={instanceId:'i',initiatorUserId:'u',prd};
 const parts=prdQuestionPublicationParts(args,[question]),file=await materializeArtifact({repo,store,ids:{next:()=>`id-${++seq}`}},{orgId:toOrgId(org),projectId:null,source:'ai-generated',title:prd.title,actorId:'u',versionCreatorKind:'user',parts});
 const snapshot={kind:'w029-prd-review',documentId:'i',reviewVersion:'a'.repeat(64),prdDigest:prd.digest,contentHash:file.contentHash,sources:['frame','prioritize','revise','kpi'].map(stageId=>({stageId,outputId:stageId,outputDigest:'b'.repeat(64),pinnedSkills:[]}))};
 let reads=0;const forged=JSON.parse(parts['provenance.json'].toString());forged.canonicalQuestions.questions=[];
 const adversarial={get:async(key:string)=>{if(key===file.materializedKeys[1]&&++reads>1)return Buffer.from(JSON.stringify(forged));return store.get(key);}} as ObjectStore;
 const result=await resolveNativePrdReference({runtime:{get:async()=>({status:'succeeded',workflowKey:'problem-to-prd',definitionVersion:4} as WorkflowInstanceProjection)},files:{repo,store:adversarial,ids:{next:()=>''}},outputs:{find:async()=>({content:{prd,file,approvedContent:snapshot,approval:{gateId:'g4',decidedBy:'u'}}})} as unknown as WorkflowStageOutputStore},org,'u',{documentId:'i',versionId:file.versionId});
 expect(result.canonicalQuestions?.record.questions).toEqual([question]);expect(reads).toBe(1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
