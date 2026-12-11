import { Body, Controller, Inject, Param, Post, UseGuards } from "@nestjs/common";
import { PLATFORM_CATALOG_ORG_ID, legacySkillOperations as O } from "@repo/contracts/ai-catalog-admin";
import type { z } from "zod";
import {
  SKILL_CONTRACT_REPOSITORY,
  SKILL_SUBMITTER_GRANTS,
  SKILL_SECURITY_AUDIT,
  type SkillContractRepositoryFactory,
  type SubmitterGrantsPort,
  type SecurityAuditPort,
} from "../../application/skill/ports";
import type { Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { PlatformOperatorGuard } from "../guards/platform-operator.guard";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";
import { SkillReviewActions } from "./skill-review-actions";

@UseGuards(PlatformOperatorGuard)
@Controller()
export class PlatformSkillReviewController {
  private readonly actions: SkillReviewActions;

  constructor(
    @Inject(SKILL_CONTRACT_REPOSITORY) repositories: SkillContractRepositoryFactory,
    @Inject(SKILL_SUBMITTER_GRANTS) grants: SubmitterGrantsPort,
    @Inject(SKILL_SECURITY_AUDIT) audit: SecurityAuditPort,
  ) {
    this.actions = new SkillReviewActions(repositories, grants, audit);
  }

  @Post(O.scan.path)
  scan(
    @CurrentPrincipal() p: Principal,
    @Param("versionId") id: string,
    @Body(new ZodBodyPipe(O.scan.in)) body: z.infer<typeof O.scan.in>,
  ) {
    return this.actions.scan(p, id, body, PLATFORM_CATALOG_ORG_ID);
  }

  @Post(O.submit.path)
  submit(
    @CurrentPrincipal() p: Principal,
    @Param("versionId") id: string,
    @Body(new ZodBodyPipe(O.submit.in)) body: z.infer<typeof O.submit.in>,
  ) {
    return this.actions.submit(p, id, body, PLATFORM_CATALOG_ORG_ID);
  }

  @Post(O.review.path)
  review(
    @CurrentPrincipal() p: Principal,
    @Param("versionId") id: string,
    @Body(new ZodBodyPipe(O.review.in)) body: z.infer<typeof O.review.in>,
  ) {
    return this.actions.review(p, id, body, PLATFORM_CATALOG_ORG_ID);
  }
}
