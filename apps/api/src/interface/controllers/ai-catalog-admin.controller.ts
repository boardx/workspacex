import {
  Body,
  Controller,
  ConflictException,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Inject,
  UseGuards,
} from "@nestjs/common";
import * as C from "@repo/contracts/ai-catalog-admin";
import { z } from "zod";
import type { Principal } from "../../domain/principal";
import {
  AI_CATALOG_ADMIN_SERVICE,
  type AiCatalogAdminService,
} from "../../application/ai-catalog/admin-service";
import { CurrentPrincipal } from "../current-principal.decorator";
import { PlatformOperatorGuard } from "../guards/platform-operator.guard";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

// HTTP query parameters arrive as strings. Keep defaults and bounds in the contracts.
function withHttpLimit<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(value => {
    if (value && typeof value === "object" && "limit" in value && typeof value.limit === "string")
      return { ...value, limit: Number(value.limit) };
    return value;
  }, schema);
}
export const AI_CATALOG_LIST_QUERY = withHttpLimit(C.operations.listPlatform.in);
export const AI_CATALOG_ORG_QUERY = withHttpLimit(C.operations.orgList.in);
export const AI_CATALOG_REVIEWS_QUERY = withHttpLimit(C.operations.reviews.in);
export const AI_CATALOG_PUBLIC_QUERY = withHttpLimit(C.operations.listPublic.in);

@Controller()
export class AiCatalogAdminController {
  constructor(
    @Inject(AI_CATALOG_ADMIN_SERVICE)
    private readonly service: AiCatalogAdminService,
  ) {}
  @UseGuards(PlatformOperatorGuard)
  @Get("/platform/ai-catalog")
  async list(
    @CurrentPrincipal() p: Principal,
    @Query(new ZodBodyPipe(AI_CATALOG_LIST_QUERY)) raw: z.infer<typeof C.PlatformList>,
  ) {
    return this.service.list(p, raw);
  }
  @UseGuards(PlatformOperatorGuard)
  @Get([C.operations.detail.path, C.operations.detailPlatform.path])
  async detail(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") orgId: string | undefined,
    @Param("kind", new ZodBodyPipe(C.Kind)) raw: string,
    @Param("id") id: string,
    @Query(new ZodBodyPipe(C.operations.detail.in))
    query: z.infer<typeof C.operations.detail.in>,
  ) {
    return this.service.detail(
      orgId ?? C.PLATFORM_CATALOG_ORG_ID,
      raw,
      id,
      query,
      p.userId,
    );
  }
  @UseGuards(PlatformOperatorGuard)
  @Post([C.operations.create.path, C.operations.createPlatform.path])
  async create(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") orgId: string | undefined,
    @Body(new ZodBodyPipe(C.Write)) body: z.infer<typeof C.Write>,
  ) {
    if (orgId && orgId !== C.PLATFORM_CATALOG_ORG_ID)
      throw new ConflictException({
        reasonCode: "CATALOG_PLATFORM_WRITE_REQUIRED",
      });
    return this.service.create(p, orgId ?? C.PLATFORM_CATALOG_ORG_ID, body);
  }
  @UseGuards(PlatformOperatorGuard)
  @Patch([C.operations.update.path, C.operations.updatePlatform.path])
  async update(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") orgId: string | undefined,
    @Param("kind", new ZodBodyPipe(C.Kind)) kind: string,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(C.Write)) body: z.infer<typeof C.Write>,
  ) {
    return this.service.update(
      p,
      orgId ?? C.PLATFORM_CATALOG_ORG_ID,
      kind,
      id,
      body,
    );
  }
  @UseGuards(PlatformOperatorGuard)
  @Post([C.operations.publish.path, C.operations.publishPlatform.path])
  async publish(
    @Body(new ZodBodyPipe(C.PlatformPublish))
    input: z.infer<typeof C.Publish> | undefined,
    @CurrentPrincipal() p: Principal,
    @Param("orgId") orgId: string | undefined,
    @Param("kind", new ZodBodyPipe(C.Kind)) raw: string,
    @Param("id") id: string,
  ) {
    return this.service.publish(
      p,
      orgId ?? C.PLATFORM_CATALOG_ORG_ID,
      raw,
      id,
      input,
    );
  }
  @UseGuards(PlatformOperatorGuard)
  @Post([C.operations.disable.path, C.operations.disablePlatform.path])
  async disable(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") orgId: string | undefined,
    @Param("kind", new ZodBodyPipe(C.Kind)) raw: string,
    @Param("id") id: string,
  ) {
    return this.service.disable(p, orgId ?? C.PLATFORM_CATALOG_ORG_ID, raw, id);
  }
  @Get(C.operations.orgList.path)
  async orgList(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") org: string,
    @Query(new ZodBodyPipe(AI_CATALOG_ORG_QUERY))
    query: z.infer<typeof C.operations.orgList.in>,
  ) {
    return this.service.organizationList(p, org, query);
  }
  @Get(C.operations.orgDetail.path)
  async orgDetail(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") org: string,
    @Param("kind", new ZodBodyPipe(C.Kind)) kind: string,
    @Param("id") id: string,
    @Query(new ZodBodyPipe(C.operations.orgDetail.in))
    query: z.infer<typeof C.operations.orgDetail.in>,
  ) {
    await this.service.authorizeAuthoring(p, org);
    return this.service.detail(org, kind, id, query, p.userId);
  }
  @Post(C.operations.orgCreate.path)
  async orgCreate(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") org: string,
    @Body(new ZodBodyPipe(C.Write)) body: z.infer<typeof C.Write>,
  ) {
    await this.service.authorizeAuthoring(p, org);
    return this.service.create(p, org, body);
  }
  @Patch(C.operations.orgUpdate.path)
  async orgUpdate(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") org: string,
    @Param("kind", new ZodBodyPipe(C.Kind)) kind: string,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(C.Write)) body: z.infer<typeof C.Write>,
  ) {
    await this.service.authorizeAuthoring(p, org);
    return this.service.update(p, org, kind, id, body);
  }
  @Post(C.operations.orgPublish.path)
  async orgPublish(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") org: string,
    @Param("kind", new ZodBodyPipe(C.Kind)) kind: string,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(C.Publish)) body: z.infer<typeof C.Publish>,
  ) {
    await this.service.authorizeAuthoring(p, org);
    return this.service.publish(p, org, kind, id, body);
  }
  @UseGuards(PlatformOperatorGuard)
  @Get(C.operations.reviews.path)
  async reviews(
    @Query(new ZodBodyPipe(AI_CATALOG_REVIEWS_QUERY)) query: z.infer<typeof C.operations.reviews.in>,
  ) {
    return this.service.reviews(query);
  }
  @UseGuards(PlatformOperatorGuard)
  @Post(C.operations.review.path)
  async review(
    @CurrentPrincipal() p: Principal,
    @Param("reviewId") id: string,
    @Body(new ZodBodyPipe(C.ReviewDecision))
    body: z.infer<typeof C.ReviewDecision>,
  ) {
    return this.service.review(p, id, body);
  }
  @Get("/organizations/:orgId/public-ai-catalog")
  async publicList(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") orgId: string,
    @Query(new ZodBodyPipe(AI_CATALOG_PUBLIC_QUERY))
    raw: z.infer<typeof C.operations.listPublic.in>,
  ) {
    return this.service.publicList(p, orgId, raw);
  }
  @Post(C.operations.disableTenant.path)
  async disableTenant(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") org: string,
    @Body(new ZodBodyPipe(C.DisableTenant))
    body: z.infer<typeof C.DisableTenant>,
  ) {
    return this.service.disableTenant(p, org, body);
  }
  @Post("/organizations/:orgId/public-ai-catalog/enable")
  async enable(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") orgId: string,
    @Body(new ZodBodyPipe(C.Enable)) body: z.infer<typeof C.Enable>,
  ) {
    return this.service.enable(p, orgId, body);
  }
}
