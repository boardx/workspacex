import {randomUUID} from 'node:crypto';
import * as C from '../../application/digest-intake/contract';
import type {DatabasePort} from '../../application/ports/database.port';
import type {ObjectStore} from '../../application/artifact/ports';
import {materializeArtifact} from '../../application/artifact/materialize-artifact';
import {computeContentHash,versionContentHash} from '../../domain/artifact/content-hash';
import {toOrgId} from '../../domain/org-id';
import {authorize} from '../../application/identity/authorize';
import {discloseDecided,isDisclosed} from '../../application/security/permission-filter';
import {PgIdentityRepository} from '../identity/pg-identity-repository';
import {PgDownloadGrantRepository} from '../files/pg-download-grant-repository';
import {PgArtifactRepository} from '../artifact/pg-artifact-repository';
/** Internal opt-in manual preparation only; not registered as W004 or official Skill. */
export class PgDigestIntakeDrafts{
 constructor(private readonly db:DatabasePort,private readonly objects:ObjectStore){}
 private async permission(org:string,user:string,project:string,write=false){
  return authorize({repo:new PgIdentityRepository(this.db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(org),userId:user,projectId:project,object:{kind:'project',id:project},action:write?'content.renameFile':'read.allHands'});
 }
 private async ownedBytes(org:string,user:string,project:string,versionId:string){
  if(!(await this.permission(org,user,project)).allowed)throw new C.DigestIntakeError();
  const author=await this.db.withTenant(toOrgId(org),async s=>(await s.query<{created_by:string;pinned_by:string}>(`SELECT a.created_by,v.pinned_by FROM artifacts a JOIN artifact_versions v ON v.org_id=a.org_id AND v.artifact_id=a.id WHERE a.org_id=$1 AND a.project_id=$2 AND v.id=$3`,[org,project,versionId])).rows[0]);
  // Native source authorship is evidence, never a fabricated business-owner approval.
  if(!author||author.created_by!==user||author.pinned_by!==user)throw new C.DigestIntakeError();
  const identity=new PgIdentityRepository(this.db),member=await identity.findOrgMembership(user,toOrgId(org));
  const found=await new PgDownloadGrantRepository(this.db).findVisibleVersion({orgId:toOrgId(org),versionId,requesterTeamId:member?.teamId??null});
  if(!found||found.projectId!==project)throw new C.DigestIntakeError();
  const decision=await authorize({repo:identity,ids:{next:()=>randomUUID()}},{orgId:toOrgId(org),userId:user,projectId:project,object:{kind:'artifact',id:found.artifactId},action:'read.allHands'});
  const visible=discloseDecided(found.version,decision);if(!isDisclosed(visible))throw new C.DigestIntakeError();
  const bytes=await this.objects.get(visible.payload.objectKey);
  if(!bytes||bytes.byteLength>262144||versionContentHash([computeContentHash(bytes)])!==visible.payload.contentHash)throw new C.DigestIntakeError();
  return {bytes,artifactId:found.artifactId,contentHash:visible.payload.contentHash};
 }
 async create(org:string,user:string,raw:unknown){
  try{
   const input=C.Input.parse(raw);
   if(!(await this.permission(org,user,input.projectId,true)).allowed)throw new C.DigestIntakeError();
   const source=await this.ownedBytes(org,user,input.projectId,input.sourceVersionId);
   const config=C.Config.parse(JSON.parse(Buffer.from(source.bytes).toString('utf8')));
   if(new Set(config.scope.projectIds).size!==config.scope.projectIds.length)throw new C.DigestIntakeError();
   const projects=[];
   for(const projectId of config.scope.projectIds)projects.push({projectId,status:(await this.permission(org,user,projectId)).allowed?'readable' as const:'unknown/access_denied' as const});
   if(!projects.some(p=>p.status==='readable'))throw new C.DigestIntakeError();
   const run=C.Run.parse({kind:'W004_MANUAL_SCOPE_PREFLIGHT_DRAFT',actorId:user,projectId:input.projectId,source:{artifactId:source.artifactId,versionId:input.sourceVersionId,contentHash:source.contentHash,authorId:user},config,projects,configurationActivated:false,reviewApproved:false,skillsExecuted:false,notified:false});
   const file=await materializeArtifact({repo:new PgArtifactRepository(this.db),store:this.objects,ids:{next:()=>randomUUID()}},{orgId:toOrgId(org),projectId:input.projectId,source:'prototype-run',title:'高管周报范围预检草稿（非正式周报）',actorId:user,versionCreatorKind:'user',versionChangeSource:'materialize',parts:{'run.json':Buffer.from(JSON.stringify(run))}});
   await this.db.withTenant(toOrgId(org),s=>s.query("INSERT INTO provenance_events(id,org_id,type,actor_id,at,target_kind,target_id,detail) VALUES($1,$2,'generated',$3,now(),'artifact',$4,$5::jsonb)",[randomUUID(),org,user,file.artifactId,JSON.stringify({action:'digest-intake-draft',versionId:file.versionId,source:run.source,contentHash:file.contentHash,configurationActivated:false})]));
   return this.read(org,user,input.projectId,file.versionId);
  }catch{throw new C.DigestIntakeError();}
 }
 async read(org:string,user:string,project:string,versionId:string){
  try{
   const saved=await this.ownedBytes(org,user,project,versionId),run=C.Run.parse(JSON.parse(Buffer.from(saved.bytes).toString('utf8')));
   if(run.actorId!==user||run.projectId!==project)throw new C.DigestIntakeError();
   const audit=await this.db.withTenant(toOrgId(org),async s=>(await s.query("SELECT 1 FROM provenance_events WHERE org_id=$1 AND target_id=$2 AND actor_id=$3 AND type='generated' AND detail->>'action'='digest-intake-draft' AND detail->>'versionId'=$4 AND detail->>'contentHash'=$5",[org,saved.artifactId,user,versionId,saved.contentHash])).rows.length);
   if(audit!==1)throw new C.DigestIntakeError();
   return {artifactId:saved.artifactId,versionId,contentHash:saved.contentHash,run};
  }catch{throw new C.DigestIntakeError();}
 }
}
