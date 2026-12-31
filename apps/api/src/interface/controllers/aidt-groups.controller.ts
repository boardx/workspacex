import { Body, Controller, Get, HttpException, Inject, Param, Post, Put, Query } from "@nestjs/common";
import { operations as C, type AidtGroupError, type AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { AIDT_GROUPS_SERVICE, AidtGroupsService, AidtGroupServiceError } from "../../application/aidt-groups/service";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

const status: Record<AidtGroupError, number> = {
  AIDT_GROUP_INVALID: 400, AIDT_GROUP_FORBIDDEN: 403, AIDT_GROUP_NOT_FOUND: 404,
  AIDT_GROUP_REVISION_CONFLICT: 409, AIDT_GROUP_MEMBER_CONFLICT: 409,
  AIDT_GROUP_TOO_LARGE: 413, AIDT_GROUP_UNAVAILABLE: 503, AIDT_GROUP_MODEL_UNAVAILABLE: 503,
  AIDT_IMAGE_TARIFF_MISSING: 503, AIDT_IMAGE_QUOTA_UNSUPPORTED: 503, AIDT_IMAGE_NOT_CONFIGURED: 503,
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

// Installed clients use a strict summary schema. Only the new directory asks for creator IDs.
function clientGroup(group: AidtGroupSummary, includeCreator?: string): AidtGroupSummary {
  if (includeCreator === "1") return group;
  const { creatorId: _creatorId, ...legacy } = group;
  return legacy;
}

async function respondGroup<T extends { group: AidtGroupSummary }>(
  schema: { parse(value: unknown): T }, result: Promise<unknown>, includeCreator?: string,
) {
  const data = await respond(schema, result);
  return { ...data, group: clientGroup(data.group, includeCreator) };
}

@Controller()
export class AidtGroupsController {
  constructor(@Inject(AIDT_GROUPS_SERVICE) private readonly service: AidtGroupsService) {}

  @Get(C.list.path)
  async list(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
             @Query("includeCreator") includeCreator?: string) {
    assertPrincipal(actor);
    const { groups } = await respond(C.list.out, this.service.list({ ...actor, projectId }));
    return { groups: groups.map(group => clientGroup(group, includeCreator)) };
  }

  @Post(C.create.path)
  create(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string, @Body() body: unknown,
         @Query("includeCreator") includeCreator?: string) {
    assertPrincipal(actor);
    return respondGroup(C.create.out, this.service.create({ ...actor, projectId }, body), includeCreator);
  }

  @Get(C.read.path)
  read(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string, @Param("groupId") id: string) {
    assertPrincipal(actor);
    return respondGroup(C.read.out, this.service.read({ ...actor, projectId }, id));
  }

  @Put(C.edit.path)
  edit(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
       @Param("groupId") id: string, @Body() body: unknown, @Query("includeCreator") includeCreator?: string) {
    assertPrincipal(actor);
    return respondGroup(C.edit.out, this.service.edit({ ...actor, projectId }, id, body), includeCreator);
  }

  @Put(C.save.path)
  save(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
       @Param("groupId") id: string, @Body() body: unknown) {
    assertPrincipal(actor);
    return respondGroup(C.save.out, this.service.save({ ...actor, projectId }, id, body));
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
    return respondGroup(C.members.out, this.service.members({ ...actor, projectId }, id, body));
  }

  @Post(C.join.path)
  join(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string,
       @Param("groupId") id: string, @Body() body: unknown, @Query("includeCreator") includeCreator?: string) {
    assertPrincipal(actor);
    return respondGroup(C.join.out, this.service.join({ ...actor, projectId }, id, body), includeCreator);
  }
}
