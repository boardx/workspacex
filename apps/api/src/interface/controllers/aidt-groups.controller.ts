import { Body, Controller, Get, HttpException, Inject, Param, Post, Put } from "@nestjs/common";
import { operations as C, type AidtGroupError } from "@repo/contracts/aidt-groups";
import { AIDT_GROUPS_SERVICE, AidtGroupsService, AidtGroupServiceError } from "../../application/aidt-groups/service";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

const status: Record<AidtGroupError, number> = {
  AIDT_GROUP_INVALID: 400, AIDT_GROUP_FORBIDDEN: 403, AIDT_GROUP_NOT_FOUND: 404,
  AIDT_GROUP_REVISION_CONFLICT: 409, AIDT_GROUP_MEMBER_CONFLICT: 409,
  AIDT_GROUP_TOO_LARGE: 413, AIDT_GROUP_UNAVAILABLE: 503, AIDT_GROUP_MODEL_UNAVAILABLE: 503,
  CREDIT_REQUIRED: 402, CREDIT_ACCOUNTING_UNAVAILABLE: 503,
};
async function respond<T>(schema: { parse(value: unknown): T }, result: Promise<unknown>) {
  try {
    return schema.parse(await result);
  } catch (error) {
    const reasonCode = error instanceof AidtGroupServiceError ? error.reasonCode : "AIDT_GROUP_UNAVAILABLE";
    throw new HttpException({ reasonCode }, status[reasonCode]);
  }
}

@Controller()
export class AidtGroupsController {
  constructor(@Inject(AIDT_GROUPS_SERVICE) private readonly service: AidtGroupsService) {}

  @Get(C.list.path)
  list(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string) {
    assertPrincipal(actor);
    return respond(C.list.out, this.service.list({ ...actor, projectId }));
  }

  @Post(C.create.path)
  create(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.create.out, this.service.create({ ...actor, projectId }, body));
  }

  @Get(C.read.path)
  read(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string, @Param("groupId") id: string) {
    assertPrincipal(actor);
    return respond(C.read.out, this.service.read({ ...actor, projectId }, id));
  }

  @Put(C.edit.path)
  edit(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
       @Param("groupId") id: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.edit.out, this.service.edit({ ...actor, projectId }, id, body));
  }

  @Put(C.save.path)
  save(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
       @Param("groupId") id: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.save.out, this.service.save({ ...actor, projectId }, id, body));
  }

  @Post(C.cover.path)
  cover(@CurrentPrincipal() actor: Principal, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.cover.out, this.service.cover(actor, body));
  }

  @Post(C.portrait.path)
  portrait(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
           @Param("groupId") id: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.portrait.out, this.service.portrait({ ...actor, projectId }, id, body));
  }

  @Post(C.storyboardImage.path)
  storyboardImage(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
                  @Param("groupId") id: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.storyboardImage.out, this.service.storyboardImage({ ...actor, projectId }, id, body));
  }

  @Post(C.generate.path)
  generate(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
           @Param("groupId") id: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.generate.out, this.service.generate({ ...actor, projectId }, id, body));
  }

  @Post(C.members.path)
  members(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
          @Param("groupId") id: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.members.out, this.service.members({ ...actor, projectId }, id, body));
  }

  @Post(C.join.path)
  join(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
       @Param("groupId") id: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respond(C.join.out, this.service.join({ ...actor, projectId }, id, body));
  }
}
