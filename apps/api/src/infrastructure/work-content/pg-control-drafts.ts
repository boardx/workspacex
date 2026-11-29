import {createHash,randomUUID} from 'node:crypto';
import * as C from '@repo/contracts/control-drafts';
import type {z} from 'zod';
import {ControlDraftError,type ControlDrafts} from '../../application/control-drafts/ports';
import type {DatabasePort} from '../../application/ports/database.port';
import type {ObjectStore} from '../../application/artifact/ports';
import {materializeArtifact} from '../../application/artifact/materialize-artifact';
import {computeContentHash,versionContentHash} from '../../domain/artifact/content-hash';
import {authorize} from '../../application/identity/authorize';
import {guard,discloseDecided,isDisclosed} from '../../application/security/permission-filter';
import {draftControlWorkpaper} from '../../domain/work-content/governance-drafts';
import {toOrgId} from '../../domain/org-id';
import {PgIdentityRepository} from '../identity/pg-identity-repository';
import {PgArtifactRepository} from '../artifact/pg-artifact-repository';
import {PgDownloadGrantRepository} from '../files/pg-download-grant-repository';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
/** Uses the same project read/write matrix and native artifact visibility predicate as Files. */
export class PgControlDrafts implements ControlDrafts{
 constructor(private readonly db:DatabasePort,private readonly objects:ObjectStore){}
 private async permission(orgId:string,actorId:string,projectId:string,write=false){
  const decision=await authorize({repo:new PgIdentityRepository(this.db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(orgId),userId:actorId,projectId,object:{kind:'project',id:projectId},action:write?'content.renameFile':'read.allHands'});
  if(!decision.allowed)throw new ControlDraftError('CONTROL_DRAFT_DENIED');return decision;
 }
 async create(orgId:string,actorId:string,raw:z.infer<typeof C.Input>){
  const input=C.Input.parse(raw);await this.permission(orgId,actorId,input.projectId,true);
  if(input.samples.some(s=>s.sourceProjectId!==input.projectId))throw new ControlDraftError('CONTROL_DRAFT_DENIED');
  let output:ReturnType<typeof draftControlWorkpaper>;
  try{output=draftControlWorkpaper({workspaceId:input.projectId,engagementRef:input.engagementRef,controls:[{controlId:input.controlId,requiredFields:['approver','reviewDate']}],samples:input.samples.map(s=>({sampleId:s.sampleId,controlId:input.controlId,evidence:s.evidencePresent?{workspaceId:input.projectId,sourceRef:s.sourceRef,contentHash:hash(JSON.stringify({approver:s.approver,reviewDate:s.reviewDate})),fields:{approver:s.approver,reviewDate:s.reviewDate}}:null}))});}catch{throw new ControlDraftError('CONTROL_DRAFT_INVALID');}
  const run=C.Run.parse({schemaVersion:1,roleRef:'D063',originalId:'human/63',qualification:'CANDIDATE_NOT_INSTALLED_OR_QUALIFIED',executor:C.executor,projectId:input.projectId,actorId,input,inputDigest:hash(JSON.stringify(input)),markdown:output.markdown,markdownDigest:output.contentHash,reviewRequired:true,sourceVerification:'DECLARED_SYNTHETIC_FIELDS_ONLY',createdAt:new Date().toISOString()});
  // Recheck immediately before committing content. No AgentRun or Skill PASS is invented.
  await this.permission(orgId,actorId,input.projectId,true);
  let file;
  try{file=await materializeArtifact({store:this.objects,repo:new PgArtifactRepository(this.db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(orgId),projectId:input.projectId,source:'prototype-run',title:`控制测试底稿（合成试运行） ${input.engagementRef}`,actorId,versionCreatorKind:'user',versionChangeSource:'materialize',parts:{'run.json':Buffer.from(JSON.stringify(run)+'\n')}});}catch{throw new ControlDraftError('CONTROL_DRAFT_STORAGE_UNAVAILABLE');}
  await this.db.withTenant(toOrgId(orgId),s=>s.query("INSERT INTO provenance_events(id,org_id,type,actor_id,at,target_kind,target_id,detail) VALUES($1,$2,'generated',$3,now(),'artifact',$4,$5::jsonb)",[randomUUID(),orgId,actorId,file.artifactId,JSON.stringify({action:'control-draft-computed',roleRef:'D063',executor:C.executor,projectId:input.projectId,versionId:file.versionId,inputDigest:run.inputDigest,contentHash:file.contentHash,sourceVerification:run.sourceVerification,officialRoleEnabled:false})]));
  return this.read(orgId,actorId,input.projectId,file.versionId);
 }
 async read(orgId:string,actorId:string,projectId:string,versionId:string){
  await this.permission(orgId,actorId,projectId);
  const repo=new PgIdentityRepository(this.db),member=await repo.findOrgMembership(actorId,toOrgId(orgId));
  const found=await new PgDownloadGrantRepository(this.db).findVisibleVersion({orgId:toOrgId(orgId),versionId,requesterTeamId:member?.teamId??null});
  if(!found||found.projectId!==projectId)throw new ControlDraftError('CONTROL_DRAFT_NOT_FOUND');
  const decision=await authorize({repo,ids:{next:()=>randomUUID()}},{orgId:toOrgId(orgId),userId:actorId,projectId,object:{kind:'artifact',id:found.artifactId},action:'read.allHands'});
  const visible=discloseDecided(found.version,decision);if(!isDisclosed(visible))throw new ControlDraftError('CONTROL_DRAFT_DENIED');
  const version=await new PgArtifactRepository(this.db).findVersion(toOrgId(orgId),versionId);if(!version)throw new ControlDraftError('CONTROL_DRAFT_NOT_FOUND');
  let bytes:Uint8Array|null;try{bytes=await this.objects.get(visible.payload.objectKey);}catch{throw new ControlDraftError('CONTROL_DRAFT_STORAGE_UNAVAILABLE');}
  if(!bytes||versionContentHash([computeContentHash(bytes)])!==visible.payload.contentHash)throw new ControlDraftError('CONTROL_DRAFT_STORAGE_UNAVAILABLE');
  let run:z.infer<typeof C.Run>;try{run=C.Run.parse(JSON.parse(Buffer.from(bytes).toString('utf8')));}catch{throw new ControlDraftError('CONTROL_DRAFT_NOT_FOUND');}
  if(run.projectId!==projectId||run.markdownDigest!==hash(run.markdown)||run.inputDigest!==hash(JSON.stringify(run.input)))throw new ControlDraftError('CONTROL_DRAFT_STORAGE_UNAVAILABLE');
  const result=discloseDecided(guard({kind:'artifact',id:found.artifactId},C.Receipt.parse({artifactId:found.artifactId,versionId,versionNumber:version.versionNumber,contentHash:version.contentHash,run})),decision);
  if(!isDisclosed(result))throw new ControlDraftError('CONTROL_DRAFT_DENIED');return result.payload;
 }
}
