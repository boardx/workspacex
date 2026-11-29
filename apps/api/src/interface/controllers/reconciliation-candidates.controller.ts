import {BadRequestException,Body,Controller,ForbiddenException,Get,HttpCode,Inject,NotFoundException,Param,Post,ServiceUnavailableException} from '@nestjs/common';
import * as C from '@repo/contracts/reconciliation-candidates';
import {RECONCILIATION_CANDIDATES,ReconciliationCandidateError,type ReconciliationCandidates} from '../../application/reconciliation-candidates/ports';
import {assertPrincipal,type Principal} from '../../domain/principal';
import {CurrentPrincipal} from '../current-principal.decorator';
import {ZodBodyPipe} from '../pipes/zod-body.pipe';
@Controller() export class ReconciliationCandidatesController{
 constructor(@Inject(RECONCILIATION_CANDIDATES) private readonly drafts:ReconciliationCandidates){}
 private fail(e:unknown):never{if(!(e instanceof ReconciliationCandidateError))throw e;const body={reasonCode:e.code};if(e.code==='RECONCILIATION_CANDIDATE_DENIED')throw new ForbiddenException(body);if(e.code==='RECONCILIATION_CANDIDATE_NOT_FOUND')throw new NotFoundException(body);if(e.code==='RECONCILIATION_CANDIDATE_INVALID')throw new BadRequestException(body);throw new ServiceUnavailableException(body);}
 @Post(C.operations.create.path) @HttpCode(200)
 async create(@CurrentPrincipal() p:Principal,@Param('projectId') id:string,@Body(new ZodBodyPipe(C.Input)) body:ReturnType<typeof C.Input.parse>){assertPrincipal(p);if(id!==body.projectId)throw new BadRequestException('project_id_mismatch');try{return await this.drafts.create(p.orgId,p.userId,body);}catch(e){return this.fail(e);}}
 @Get(C.operations.read.path)
 async read(@CurrentPrincipal() p:Principal,@Param('projectId') id:string,@Param('versionId') version:string){assertPrincipal(p);try{return await this.drafts.read(p.orgId,p.userId,id,version);}catch(e){return this.fail(e);}}
}
