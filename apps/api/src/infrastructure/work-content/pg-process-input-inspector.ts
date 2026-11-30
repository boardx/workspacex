import type { z } from 'zod';
import type { ProcessInspectionResult } from '@repo/contracts/process-input-inspection';
import { ProcessInspectionStale } from '../../application/work-content/process-input-inspection-port';
import {randomUUID} from 'node:crypto';
import type {DatabasePort} from '../../application/ports/database.port';
import type {ObjectStore} from '../../application/artifact/ports';
import {parseProcessInspection,processInputWarnings} from '../../application/work-content/process-input-quality';
import {authorize} from '../../application/identity/authorize';
import {toOrgId} from '../../domain/org-id';
import {discloseDecided,isDisclosed} from '../../application/security/permission-filter';
import {computeContentHash,versionContentHash} from '../../domain/artifact/content-hash';
import {PgIdentityRepository} from '../identity/pg-identity-repository';
import {PgDownloadGrantRepository} from '../files/pg-download-grant-repository';
/** Native source readability/quality inspection only: no owner binding, model, workflow or writes. */
export class PgProcessInputInspector{
 constructor(private readonly db:DatabasePort,private readonly objects:ObjectStore){}
 async inspect(org:string,user:string,raw:unknown,projectId:string,options?:{readonly requireCurrentSources:true}){
  try{
   const input=parseProcessInspection(raw),repo=new PgIdentityRepository(this.db);
   const membership=await repo.findOrgMembership(user,toOrgId(org));if(!membership)throw Error();
   const identity={repo,ids:{next:()=>randomUUID()}};
   const projectAccess=await authorize(identity,{orgId:toOrgId(org),userId:user,projectId,object:{kind:'project',id:projectId},action:'read.published'});
   if(!projectAccess.allowed)throw Error();
   const sources: z.infer<typeof ProcessInspectionResult>["sources"] = [];
   for(const source of input.evidence){
    const versionId=source.ref.slice('artifact-version:'.length);
    const found=await new PgDownloadGrantRepository(this.db).findVisibleVersion({orgId:toOrgId(org),versionId,requesterTeamId:membership.teamId??null});
    if(!found||found.projectId!==projectId)throw Error();
    const decision=await authorize(identity,{orgId:toOrgId(org),userId:user,projectId:found.projectId,object:{kind:'artifact',id:found.artifactId},action:'read.allHands'});
    const visible=discloseDecided(found.version,decision);if(!isDisclosed(visible))throw Error();
    // Preparation supports a native single-part upload, not arbitrary documents or legacy bundles.
    const uploaded=await this.db.withTenant(toOrgId(org),async s=>(await s.query("SELECT 1 FROM artifacts a JOIN artifact_versions v ON v.org_id=a.org_id AND v.artifact_id=a.id WHERE a.org_id=$1 AND a.id=$2 AND v.id=$3 AND a.source='upload'",[org,found.artifactId,versionId])).rows.length);
    if(uploaded!==1)throw Error();
    const bytes=await this.objects.get(visible.payload.objectKey);
    if(!bytes?.byteLength||bytes.byteLength>262144||versionContentHash([computeContentHash(bytes)])!==visible.payload.contentHash)throw Error();
    sources.push({ref:source.ref,declaredKind:source.kind,versionId,artifactId:found.artifactId,contentHash:visible.payload.contentHash,sizeBytes:bytes.byteLength});
   }
   if(options?.requireCurrentSources && sources.length){
    const heads=await this.db.withTenant(toOrgId(org),async session=>(await session.query<{id:string}>(
     `SELECT DISTINCT ON (av.artifact_id) av.id
        FROM artifact_versions av JOIN artifacts a ON a.org_id=av.org_id AND a.id=av.artifact_id
       WHERE av.org_id=$1 AND a.project_id=$2 AND av.artifact_id=ANY($3::text[])
       ORDER BY av.artifact_id, av.version_number DESC`,
     [org,projectId,sources.map(source=>source.artifactId)],
    )).rows);
    const currentIds=new Set(heads.map(head=>head.id));
    if(sources.some(source=>!currentIds.has(source.versionId)))throw new ProcessInspectionStale();
   }
   return {scope:'W055_READ_ONLY_INPUT_QUALITY_NOT_WORKFLOW_ADMISSION' as const,processKey:input.processKey,mode:input.mode,sources,issues:processInputWarnings(input),ownerBindingVerified:false as const,observationVerified:false as const,workflowReady:false as const,writes:false as const};
  }catch(error){
   if(error instanceof ProcessInspectionStale)throw error;
   throw Object.assign(new Error('PROCESS_INPUT_UNAVAILABLE'),{code:'PROCESS_INPUT_UNAVAILABLE'});
  }
 }
}
