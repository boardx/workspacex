import {randomUUID} from 'node:crypto';
import type {DatabasePort} from '../../application/ports/database.port';
import {authorize} from '../../application/identity/authorize';
import {WorkflowUseCaseError} from '../../application/workflow/workflow-errors';
import {toOrgId} from '../../domain/org-id';
import {PgIdentityRepository} from '../identity/pg-identity-repository';
export async function assertSprintProject(db:DatabasePort,orgId:string,userId:string,projectId:string,write:boolean){
 const decision=await authorize({repo:new PgIdentityRepository(db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(orgId),userId,projectId,object:{kind:'project',id:projectId},action:write?'content.renameFile':'read.allHands'});
 if(!decision.allowed)throw new WorkflowUseCaseError('workflow_not_allowed','project permission required');
}
