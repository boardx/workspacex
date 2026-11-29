import {Controller,Get,Inject,Param,ForbiddenException,ServiceUnavailableException} from '@nestjs/common';
import * as C from '@repo/contracts/project-creation-audit';
import {PROJECT_CREATION_AUDIT,type ProjectCreationAudit} from '../../application/project/creation-audit-ports';
import {IDENTITY_REPOSITORY,DECISION_ID_FACTORY,type IdentityRepository,type DecisionIdFactory} from '../../application/identity/ports';
import {authorize} from '../../application/identity/authorize';
import {discloseDecided,isDisclosed} from '../../application/security/permission-filter';
import {assertPrincipal,type Principal} from '../../domain/principal';
import {CurrentPrincipal} from '../current-principal.decorator';
@Controller() export class ProjectCreationAuditController{
 constructor(@Inject(PROJECT_CREATION_AUDIT) private readonly audit:ProjectCreationAudit,@Inject(IDENTITY_REPOSITORY) private readonly identity:IdentityRepository,@Inject(DECISION_ID_FACTORY) private readonly ids:DecisionIdFactory){}
 @Get(C.read.path) async read(@CurrentPrincipal() p:Principal,@Param('projectId') projectId:string){
  assertPrincipal(p);
  const decision=await authorize({repo:this.identity,ids:this.ids},{userId:p.userId,orgId:p.orgId,projectId,object:{kind:'project',id:projectId},action:'read.published'});
  if(!decision.allowed)throw new ForbiddenException({reasonCode:decision.reasonCode==='ADMIN_NOT_SUPERUSER'?'ADMIN_NOT_SUPERUSER':'NO_PROJECT_ROLE'});
  try{const value=discloseDecided(await this.audit.read(p.orgId,projectId),decision);if(!isDisclosed(value)||!value.payload)throw new ForbiddenException({reasonCode:'NO_PROJECT_ROLE'});return C.Output.parse(value.payload);}catch(e){if(e instanceof ForbiddenException)throw e;throw new ServiceUnavailableException({reasonCode:'DEPENDENCY_UNAVAILABLE'});}
 }
}
