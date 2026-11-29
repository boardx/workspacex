import {createHash,randomUUID} from 'node:crypto';
import * as C from '@repo/contracts/reconciliation-candidates';
import type {z} from 'zod';
import {ReconciliationCandidateError,type ReconciliationCandidates} from '../../application/reconciliation-candidates/ports';
import type {DatabasePort} from '../../application/ports/database.port';
import type {ObjectStore} from '../../application/artifact/ports';
import {materializeArtifact} from '../../application/artifact/materialize-artifact';
import {computeContentHash,versionContentHash} from '../../domain/artifact/content-hash';
import {authorize} from '../../application/identity/authorize';
import {guard,discloseDecided,isDisclosed} from '../../application/security/permission-filter';
import {draftReconciliation} from '../../domain/work-content/reconciliation-draft';
import {toOrgId} from '../../domain/org-id';
import {PgIdentityRepository} from '../identity/pg-identity-repository';
import {PgArtifactRepository} from '../artifact/pg-artifact-repository';
import {PgDownloadGrantRepository} from '../files/pg-download-grant-repository';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
/** Uses the same project read/write matrix and native artifact visibility predicate as Files. */
export class PgReconciliationCandidates implements ReconciliationCandidates{
 constructor(private readonly db:DatabasePort,private readonly objects:ObjectStore){}
 private async permission(orgId:string,actorId:string,projectId:string,write=false){
  const decision=await authorize({repo:new PgIdentityRepository(this.db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(orgId),userId:actorId,projectId,object:{kind:'project',id:projectId},action:write?'content.renameFile':'read.allHands'});
  if(!decision.allowed)throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_DENIED');return decision;
 }
 async create(orgId:string,actorId:string,raw:z.infer<typeof C.Input>){
  const input=C.Input.parse(raw);await this.permission(orgId,actorId,input.projectId,true);
  const expected=C.executor;
  if(input.executorVersion!==expected.version||input.executorDigest!==expected.sourceDigest)throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_INVALID');
  if(input.sourceProjectId!==input.projectId||[...input.ledger,...input.statement].some(line=>line.projectId!==input.projectId))throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_DENIED');
  let output:{markdown:string;contentHash:string};
  try{output=draftReconciliation({projectId:input.projectId,syntheticOnly:true,ledger:input.ledger,statement:input.statement});}catch{throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_INVALID');}
  const run=C.Run.parse({schemaVersion:1,roleRef:input.roleRef,originalId:'human/32',qualification:'CANDIDATE_NOT_INSTALLED_OR_QUALIFIED',executor:expected,projectId:input.projectId,actorId,input,inputDigest:hash(JSON.stringify(input)),markdown:output.markdown,markdownDigest:output.contentHash,reviewRequired:true,sourceVerification:'DECLARED_SYNTHETIC_FIELDS_ONLY',createdAt:new Date().toISOString()});
  // Recheck immediately before committing content. No AgentRun or Skill PASS is invented.
  await this.permission(orgId,actorId,input.projectId,true);
  let file;
  try{file=await materializeArtifact({store:this.objects,repo:new PgArtifactRepository(this.db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(orgId),projectId:input.projectId,source:'prototype-run',title:`账簿与对单对账（合成试运行） ${input.projectId}`,actorId,versionCreatorKind:'user',versionChangeSource:'materialize',parts:{'run.json':Buffer.from(JSON.stringify(run)+'\n')}});}catch{throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_STORAGE_UNAVAILABLE');}
  await this.db.withTenant(toOrgId(orgId),s=>s.query("INSERT INTO provenance_events(id,org_id,type,actor_id,at,target_kind,target_id,detail) VALUES($1,$2,'generated',$3,now(),'artifact',$4,$5::jsonb)",[randomUUID(),orgId,actorId,file.artifactId,JSON.stringify({action:'reconciliation-candidate-computed',roleRef:input.roleRef,executor:expected,projectId:input.projectId,versionId:file.versionId,inputDigest:run.inputDigest,contentHash:file.contentHash,sourceVerification:run.sourceVerification,officialRoleEnabled:false})]));
  return this.read(orgId,actorId,input.projectId,file.versionId);
 }
 async read(orgId:string,actorId:string,projectId:string,versionId:string){
  await this.permission(orgId,actorId,projectId);
  const repo=new PgIdentityRepository(this.db),member=await repo.findOrgMembership(actorId,toOrgId(orgId));
  const found=await new PgDownloadGrantRepository(this.db).findVisibleVersion({orgId:toOrgId(orgId),versionId,requesterTeamId:member?.teamId??null});
  if(!found||found.projectId!==projectId)throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_NOT_FOUND');
  const decision=await authorize({repo,ids:{next:()=>randomUUID()}},{orgId:toOrgId(orgId),userId:actorId,projectId,object:{kind:'artifact',id:found.artifactId},action:'read.allHands'});
  const visible=discloseDecided(found.version,decision);if(!isDisclosed(visible))throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_DENIED');
  const version=await new PgArtifactRepository(this.db).findVersion(toOrgId(orgId),versionId);if(!version)throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_NOT_FOUND');
  let bytes:Uint8Array|null;try{bytes=await this.objects.get(visible.payload.objectKey);}catch{throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_STORAGE_UNAVAILABLE');}
  if(!bytes||versionContentHash([computeContentHash(bytes)])!==visible.payload.contentHash)throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_STORAGE_UNAVAILABLE');
  let run:z.infer<typeof C.Run>;try{run=C.Run.parse(JSON.parse(Buffer.from(bytes).toString('utf8')));}catch{throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_NOT_FOUND');}
  if(run.projectId!==projectId||run.markdownDigest!==hash(run.markdown)||run.inputDigest!==hash(JSON.stringify(run.input)))throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_STORAGE_UNAVAILABLE');
  // A copied/uploaded JSON envelope is not an execution receipt. Bind the
  // native immutable version to the server's generated event and actual actor.
  const recorded=await this.db.withTenant(toOrgId(orgId),async s=>(await s.query(`SELECT 1 FROM provenance_events e JOIN artifacts a ON a.org_id=e.org_id AND a.id=e.target_id JOIN artifact_versions v ON v.org_id=a.org_id AND v.artifact_id=a.id AND v.id=$3 WHERE e.org_id=$1 AND e.target_id=$2 AND e.type='generated' AND e.detail->>'action'='reconciliation-candidate-computed' AND e.detail->>'versionId'=$3 AND e.actor_id=$4 AND a.created_by=$4 AND a.source='prototype-run' AND v.creator_kind='user' AND v.agent_run_id IS NULL AND e.detail->>'inputDigest'=$5 AND e.detail->>'contentHash'=v.content_hash AND e.detail->'executor'=$6::jsonb`,[orgId,found.artifactId,versionId,run.actorId,run.inputDigest,JSON.stringify(run.executor)])).rows.length===1);
  if(!recorded)throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_NOT_FOUND');
  const result=discloseDecided(guard({kind:'artifact',id:found.artifactId},C.Receipt.parse({artifactId:found.artifactId,versionId,versionNumber:version.versionNumber,contentHash:version.contentHash,run})),decision);
  if(!isDisclosed(result))throw new ReconciliationCandidateError('RECONCILIATION_CANDIDATE_DENIED');return result.payload;
 }
}
