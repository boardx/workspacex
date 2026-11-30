import {it,expect,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {ArtifactRepository,ArtifactVersionRecord} from '../../src/application/artifact/ports';
import type {WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
import type {WorkflowStageOutputStore} from '../../src/application/workflow/workflow-runtime-ports';
import {publishPrdArtifact,prdPublicationParts} from '../../src/application/work-content/prd-publication';
import {materializeArtifact} from '../../src/application/artifact/materialize-artifact';
import {toOrgId} from '../../src/domain/org-id';
import {getContentInstanceOutput} from '../../src/application/work-content/get-content-instance-output';
import {loadCurrentApprovedPrd} from '../../src/application/work-content/approved-prd-handoff';
import {assemblePrdArtifact,prdArtifactDigest,prdStageOutputsFrom} from '../../src/domain/work-content/prd-artifact';
import {computeContentHash,versionContentHash} from '../../src/domain/artifact/content-hash';
import {FsObjectStore} from '../../src/infrastructure/storage/fs-object-store';
const prd=assemblePrdArtifact(prdStageOutputsFrom({frame:{problemStatement:'Synthetic problem',evidenceRefs:['synthetic:one'],confidence:'low'},prioritize:{ranking:[{id:'R1',priority:'must'}]},revise:{title:'Reviewed revision',requirements:[{id:'R1',text:'Distinct revision'}]},kpi:{kpis:[{name:'KPI',definition:'declared numerator / denominator'}]}}));
it('approved immutable bytes reopen; later version head makes old approval explicitly stale; P0 denies historical/mismatched/unauthorized references',async()=>{
 const root=await mkdtemp(join(tmpdir(),'r23-review-'));let version:ArtifactVersionRecord|null=null,seq=0,head=0;
 try{
 const repo={createArtifact:async()=>{},headVersionNumber:async()=>head,createVersion:async(row:ArtifactVersionRecord)=>{version=row;head=row.versionNumber;},findVersion:vi.fn(async()=>version)} as unknown as ArtifactRepository;
 const args={orgId:'org-review',instanceId:'review-instance',initiatorUserId:'synthetic-member',prd};
 const files={store:new FsObjectStore(root),repo,ids:{next:()=>`id-${++seq}`}};
 const published=await publishPrdArtifact(files,args);
 const snapshot={kind:'w029-prd-review',documentId:args.instanceId,reviewVersion:'a'.repeat(64),prdDigest:prd.digest,contentHash:versionContentHash(Object.values(prdPublicationParts(args)).map(computeContentHash)),sources:['frame','prioritize','revise','kpi'].map(stageId=>({stageId,outputId:stageId+'-version',outputDigest:'b'.repeat(64),pinnedSkills:[]}))};
 expect(published.file.contentHash).toBe(snapshot.contentHash);
 const content={prd,file:published.file,approvedContent:snapshot,approval:{gateId:'prd-review',decidedBy:'synthetic-reviewer'}};
 const deps={files,outputs:{find:async()=>({content})} as unknown as WorkflowStageOutputStore,runtime:{get:async()=>({status:'succeeded',workflowKey:'problem-to-prd',definitionVersion:2} as WorkflowInstanceProjection)}};
 const ref={artifactId:published.file.artifactId,versionId:published.file.versionId,contentHash:published.file.contentHash};
 const first=await getContentInstanceOutput(deps,args.orgId,'synthetic-member',args.instanceId);
 expect(first.prdApproval?.status).toBe('approved_current');expect((await loadCurrentApprovedPrd(deps,args.orgId,'synthetic-member',args.instanceId,ref)).prd).toEqual(prd);
 await expect(loadCurrentApprovedPrd(deps,args.orgId,'synthetic-member',args.instanceId,{...ref,versionId:'wrong-version'})).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
 const spoofedBody={...prd,requirements:prd.requirements.map(r=>({...r,text:'Different unapproved scope'}))};
 const withStoredPrd=(stored:typeof prd,approvedDigest:string)=>({...deps,outputs:{find:async()=>({
  content:{...content,prd:stored,approvedContent:{...snapshot,prdDigest:approvedDigest}},
 })} as unknown as WorkflowStageOutputStore});
 await expect(loadCurrentApprovedPrd(withStoredPrd(spoofedBody,prd.digest),args.orgId,'synthetic-member',args.instanceId,ref)).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
 const changedDigest=prdArtifactDigest(spoofedBody);
 await expect(loadCurrentApprovedPrd(withStoredPrd({...spoofedBody,digest:changedDigest},changedDigest),args.orgId,'synthetic-member',args.instanceId,ref)).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
 const changedClaim={...prd,problem:{...prd.problem,claimId:'different-claim-coordinate'}};
 const changedClaimDigest=prdArtifactDigest(changedClaim);
 await expect(loadCurrentApprovedPrd(withStoredPrd({...changedClaim,digest:changedClaimDigest},changedClaimDigest),args.orgId,'synthetic-member',args.instanceId,ref)).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
 // Unit port fault/scenario, not a normal product file-upload journey or a new human approval.
 head=2;const stale=await getContentInstanceOutput(deps,args.orgId,'synthetic-member',args.instanceId);
 expect(stale.prdApproval).toMatchObject({status:'superseded_requires_reapproval',currentHeadVersion:2,versionNumber:1});expect(stale.file).toEqual(first.file);
 await expect(loadCurrentApprovedPrd(deps,args.orgId,'synthetic-member',args.instanceId,ref)).rejects.toThrow('W030_PRD_REVIEW_REQUIRED');
 const old={...deps,outputs:{find:async()=>({content:{prd,file:published.file}})} as unknown as WorkflowStageOutputStore};expect((await getContentInstanceOutput(old,args.orgId,'synthetic-member',args.instanceId)).prdApproval).toBeUndefined();await expect(loadCurrentApprovedPrd(old,args.orgId,'synthetic-member',args.instanceId,ref)).rejects.toThrow('W030_PRD_REVIEW_REQUIRED');
 vi.mocked(repo.findVersion).mockClear();await expect(loadCurrentApprovedPrd({...deps,runtime:{get:async()=>{throw Error('workflow_not_found');}}},args.orgId,'other',args.instanceId,ref)).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');expect(repo.findVersion).not.toHaveBeenCalled();
 head=0;
 const parts=prdPublicationParts(args);
 const mismatchedBody=await materializeArtifact(files,{orgId:toOrgId(args.orgId),projectId:null,source:'ai-generated',title:prd.title,actorId:args.initiatorUserId,versionCreatorKind:'user',
  parts:{...parts,'content.md':Buffer.from('Different reviewed presentation\n')}});
 const mismatchedRef={artifactId:mismatchedBody.artifactId,versionId:mismatchedBody.versionId,contentHash:mismatchedBody.contentHash};
 const mismatchedDeps={...deps,outputs:{find:async()=>({content:{...content,file:mismatchedBody,approvedContent:{...snapshot,contentHash:mismatchedBody.contentHash}}})} as unknown as WorkflowStageOutputStore};
 await expect(loadCurrentApprovedPrd(mismatchedDeps,args.orgId,'synthetic-member',args.instanceId,mismatchedRef)).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
 }finally{await rm(root,{recursive:true,force:true});}
});
