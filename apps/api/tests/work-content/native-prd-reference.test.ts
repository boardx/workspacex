import {it,expect,vi} from 'vitest';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
import type {ArtifactRepository,ArtifactVersionRecord} from '../../src/application/artifact/ports';
import type {WorkflowStageOutputStore} from '../../src/application/workflow/workflow-runtime-ports';
import {publishPrdArtifact} from '../../src/application/work-content/prd-publication';
import {resolveNativePrdReference} from '../../src/application/work-content/resolve-native-prd-reference';
import {assemblePrdArtifact,prdStageOutputsFrom} from '../../src/domain/work-content/prd-artifact';
import {FsObjectStore} from '../../src/infrastructure/storage/fs-object-store';
import {resolveObjectPath} from '../../src/infrastructure/storage/object-store-path';
const makePrd=(text:string)=>assemblePrdArtifact(prdStageOutputsFrom({frame:{problemStatement:text,evidenceRefs:['synthetic:cedar'],confidence:'low'},prioritize:{ranking:[{id:'R1',priority:'must'}]},revise:{title:text,requirements:[{id:'R1',text}]},kpi:{kpis:[{name:'Review',definition:'Synthetic definition only'}]}}));
it('native immutable reference reopens actual files, preserves distinct inputs and hides all denied evidence',async()=>{
 const root=await mkdtemp(join(tmpdir(),'r40-native-ref-'));let seq=0;
 const versions=new Map<string,ArtifactVersionRecord>();
 // Explicit in-memory metadata/authorization test ports. Real native publisher/reader/FsObjectStore/hash code.
 const repo={createArtifact:vi.fn(async()=>{}),headVersionNumber:async()=>0,createVersion:vi.fn(async(row:ArtifactVersionRecord)=>{versions.set(row.id,row);}),findVersion:vi.fn(async(_org:string,id:string)=>versions.get(id)??null)} as unknown as ArtifactRepository;
 const store=new FsObjectStore(root),files={repo,store,ids:{next:(prefix:string)=>`${prefix}-${++seq}`}};
 try{
  const rows=new Map<string,{content:{prd:ReturnType<typeof makePrd>;file:Awaited<ReturnType<typeof publishPrdArtifact>>["file"]}}>();
  for(const [id,text] of [['cedar-pdf','Synthetic PDF export request'],['cedar-csv','Synthetic CSV export request']]){
   const prd=makePrd(text!);const p=await publishPrdArtifact(files,{orgId:'org-a',instanceId:id!,initiatorUserId:'member-a',prd});rows.set(id!,{content:{prd,file:p.file}});
  }
  const find=vi.fn(async(_org:string,id:string)=>rows.get(id)??null);
  const get=vi.fn(async(org:string,user:string,id:string)=>{if(org!=='org-a'||user!=='member-a'||!rows.has(id))throw new Error('secret: rejected customer contents');return {status:'succeeded',workflowKey:'problem-to-prd',definitionVersion:2} as WorkflowInstanceProjection;});
  const deps={runtime:{get},outputs:{find} as unknown as WorkflowStageOutputStore,files:{...files,store:new FsObjectStore(root)}};
  const ref={documentId:'cedar-pdf',versionId:rows.get('cedar-pdf')!.content.file.versionId};
  const first=await resolveNativePrdReference(deps,'org-a','member-a',ref);
  expect(first.file.markdown).toContain('Synthetic PDF export request');
  expect(first.qualification).toBe('REFERENCE_READ_ONLY_NOT_SKILL_EXECUTION');expect(first.nativeFormat).toBe('W029_NATIVE_PRD_NOT_S067_1_1');
  expect(first.file).not.toHaveProperty('materializedKeys');expect(first.reference).toEqual(ref);
  expect(await resolveNativePrdReference({...deps,files:{...files,store:new FsObjectStore(root)}},'org-a','member-a',ref)).toEqual(first);
  const csv=await resolveNativePrdReference(deps,'org-a','member-a',{documentId:'cedar-csv',versionId:rows.get('cedar-csv')!.content.file.versionId});
  expect(csv.prd.digest).not.toBe(first.prd.digest);expect(csv.file.markdown).toContain('Synthetic CSV export request');
  expect(get).toHaveBeenCalledWith('org-a','member-a','cedar-pdf');
  for(const [org,user,reference] of [['org-b','member-a',ref],['org-a','other-member',ref],['org-a','member-a',{...ref,documentId:'absent'}]] as const){
   find.mockClear();vi.mocked(repo.findVersion).mockClear();
   const error=await resolveNativePrdReference(deps,org,user,reference).catch(e=>e);
   expect(error.message).toBe('PRD_REFERENCE_UNAVAILABLE');expect(JSON.stringify(error)).not.toContain('secret');expect(error.cause).toBeUndefined();
   expect(find).not.toHaveBeenCalled();expect(repo.findVersion).not.toHaveBeenCalled();
  }
  await expect(resolveNativePrdReference(deps,'org-a','member-a',{...ref,versionId:'old'})).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
  await expect(resolveNativePrdReference(deps,'org-a','member-a',{...ref,body:'caller supplied'})).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
  await writeFile(resolveObjectPath(root,rows.get('cedar-pdf')!.content.file.materializedKeys[0]!),'changed bytes');
  await expect(resolveNativePrdReference(deps,'org-a','member-a',ref)).rejects.toThrow('PRD_REFERENCE_UNAVAILABLE');
  expect(repo.createVersion).toHaveBeenCalledTimes(2); // reads never add versions
 }finally{await rm(root,{recursive:true,force:true});}
});
