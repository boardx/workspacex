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

const HttpLimit = z.preprocess(
  (value) => (typeof value === "string" ? Number(value) : value),
  C.List.shape.limit,
);
export const AI_CATALOG_LIST_QUERY = C.List.extend({ limit: HttpLimit });
export const AI_CATALOG_PUBLIC_QUERY = C.operations.listPublic.in.extend({
  limit: HttpLimit,
});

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
    @Query(new ZodBodyPipe(AI_CATALOG_LIST_QUERY)) raw: z.infer<typeof C.List>,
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
    @Body(
      new ZodBodyPipe(
        z.preprocess(
          (value) =>
            typeof value === "object" &&
            value !== null &&
            !Object.keys(value).length
              ? undefined
              : value,
          C.Publish.optional(),
        ),
      ),
    )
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
    @Query(new ZodBodyPipe(AI_CATALOG_PUBLIC_QUERY))
    query: z.infer<typeof C.operations.listPublic.in>,
  ) {
    await this.service.authorizeAuthoring(p, org);
    return this.service.list(p, { ...query, orgId: org });
  }
  @Get(C.operations.orgDetail.path)
  async orgDetail(
    @CurrentPrincipal() p: Principal,
    @Param("orgId") org: string,
    @Param("kind", new ZodBodyPipe(C.Kind)) kind: string,
    @Param("id") id: string,
  ) {
    await this.service.authorizeAuthoring(p, org);
    return this.service.detail(org, kind, id, {}, p.userId);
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
  async reviews() {
    return this.service.reviews();
  }
  @UseGuards(PlatformOperatorGuard)
  @Post(C.operations.review.path)
  async review(
    @CurrentPrincipal() p: Principal,
    @Param("reviewId") id: string,
    @Body(new ZodBodyPipe(C.ReviewDecision))
    body: z.infer<typeof C.ReviewDecision>,
  ) {
    return this.service.review(p, id, body.decision);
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
