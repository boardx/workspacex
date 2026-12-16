/**
 * NestJS HTTP interface adapter for Project Brain v1.0 (all 11 contracted operations).
 *
 * Onion architecture (interface layer):
 *   - Depends exclusively on @repo/contracts, domain/*, application/*, and interface/*.
 *   - Never imports infrastructure/*.
 *   - Never leaks raw exception messages, stack traces, or stringified error objects;
 *     maps closed ProjectBrainErrorCode values to structured { error, reasonCode, traceId }
 *     responses across 403, 404, 409, 412, 422, 429, and 503 status codes.
 */
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { projectBrain as PB } from "@repo/contracts";
import {
  PROJECT_BRAIN_SERVICE,
  ProjectBrainDomainError,
  ProjectBrainService,
  type ProjectBrainRequestScope,
} from "../../application/project/project-brain-service";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { traceIdOf } from "../middleware/trace";

const ERROR_LABEL_BY_STATUS: Readonly<Record<number, string>> = {
  400: "bad_request",
  401: "unauthenticated",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  412: "precondition_failed",
  422: "unprocessable",
  429: "rate_limited",
  503: "dependency_unavailable",
};

function mergeHeaderIdempotencyKey(
  rawBody: unknown,
  headerKey: string | undefined,
): unknown {
  if (
    headerKey &&
    headerKey.trim().length > 0 &&
    rawBody !== null &&
    typeof rawBody === "object" &&
    !Array.isArray(rawBody)
  ) {
    const obj = rawBody as Record<string, unknown>;
    if (obj.idempotencyKey === undefined) {
      return { ...obj, idempotencyKey: headerKey.trim() };
    }
  }
  return rawBody;
}

function parseRequestedRole(rawRoleHeader: string | undefined): PB.ProjectBrainRole | undefined {
  if (!rawRoleHeader) return undefined;
  const parsed = PB.ProjectBrainRole.safeParse(rawRoleHeader.trim());
  return parsed.success ? parsed.data : undefined;
}

function parseOptionalNonNegativeInt(raw: unknown): unknown {
  if (raw === undefined || raw === "") return undefined;
  if (typeof raw === "number") return raw;
  if (typeof raw === "string" && /^[0-9]+$/.test(raw.trim())) {
    return Number(raw.trim());
  }
  return raw;
}

function sendInvalidInput(req: Request, res: Response): void {
  const traceId = traceIdOf(req);
  res.status(400).json({
    error: "validation_failed",
    reasonCode: "bad_request",
    traceId,
  });
}

function handleDomainFailure(failure: unknown, req: Request, res: Response): void {
  if (failure instanceof ProjectBrainDomainError) {
    const traceId = traceIdOf(req);
    res.status(failure.httpStatus).json({
      error: ERROR_LABEL_BY_STATUS[failure.httpStatus] ?? "internal_error",
      reasonCode: failure.code,
      traceId,
    });
    return;
  }
  throw failure;
}

function buildScope(input: {
  readonly principal: Principal;
  readonly projectId: string;
  readonly headerIdempotencyKey?: string;
  readonly clientId?: string;
  readonly gestureId?: string;
  readonly rawRoleHeader?: string;
}): ProjectBrainRequestScope {
  return {
    orgId: input.principal.orgId,
    projectId: input.projectId,
    userId: input.principal.userId,
    headerIdempotencyKey: input.headerIdempotencyKey?.trim() || undefined,
    clientId: input.clientId?.trim() || undefined,
    gestureId: input.gestureId?.trim() || undefined,
    requestedRole: parseRequestedRole(input.rawRoleHeader),
  };
}

@Controller()
export class ProjectBrainController {
  constructor(
    @Inject(PROJECT_BRAIN_SERVICE)
    private readonly brainService: ProjectBrainService,
  ) {}

  @Post(PB.operations.bootstrapEngagement.path)
  async bootstrapEngagement(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.bootstrapEngagement.params.safeParse(rawParams);
    const body = PB.operations.bootstrapEngagement.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.bootstrapEngagement(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          rawRoleHeader,
        }),
        body.data,
      );
      res.status(201).json(PB.operations.bootstrapEngagement.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Post(PB.operations.publishPlanRevision.path)
  async publishPlanRevision(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.publishPlanRevision.params.safeParse(rawParams);
    const body = PB.operations.publishPlanRevision.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.publishPlanRevision(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          rawRoleHeader,
        }),
        params.data,
        body.data,
      );
      res.status(200).json(PB.operations.publishPlanRevision.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Get(PB.operations.getBrain.path)
  @Header("Cache-Control", "private, no-store")
  async getBrain(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Query() rawQuery: Record<string, unknown>,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.getBrain.params.safeParse(rawParams);
    const query = PB.operations.getBrain.in.safeParse({
      ...(rawQuery?.atSeq !== undefined && rawQuery.atSeq !== ""
        ? { atSeq: parseOptionalNonNegativeInt(rawQuery.atSeq) }
        : {}),
      ...(rawQuery?.focus !== undefined && rawQuery.focus !== ""
        ? { focus: rawQuery.focus }
        : {}),
      ...(rawQuery?.cursor !== undefined && rawQuery.cursor !== ""
        ? { cursor: rawQuery.cursor }
        : {}),
    });
    if (!params.success || !query.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.getBrain(
        buildScope({
          principal,
          projectId: params.data.projectId,
          rawRoleHeader,
        }),
        query.data,
      );
      res.status(200).json(PB.operations.getBrain.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Get(PB.operations.listEvents.path)
  @Header("Cache-Control", "private, no-store")
  async listEvents(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Query() rawQuery: Record<string, unknown>,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.listEvents.params.safeParse(rawParams);
    const query = PB.operations.listEvents.in.safeParse({
      ...(rawQuery?.afterSeq !== undefined && rawQuery.afterSeq !== ""
        ? { afterSeq: parseOptionalNonNegativeInt(rawQuery.afterSeq) }
        : {}),
      ...(rawQuery?.limit !== undefined && rawQuery.limit !== ""
        ? { limit: parseOptionalNonNegativeInt(rawQuery.limit) }
        : {}),
    });
    if (!params.success || !query.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.listEvents(
        buildScope({
          principal,
          projectId: params.data.projectId,
          rawRoleHeader,
        }),
        query.data,
      );
      res.status(200).json(PB.operations.listEvents.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Post(PB.operations.executeBoardCommands.path)
  async executeBoardCommands(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-client-id") clientId: string | undefined,
    @Headers("x-gesture-id") gestureId: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.executeBoardCommands.params.safeParse(rawParams);
    const body = PB.operations.executeBoardCommands.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.executeBoardCommands(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          clientId,
          gestureId,
          rawRoleHeader,
        }),
        params.data,
        body.data,
      );
      res.status(200).json(PB.operations.executeBoardCommands.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Post(PB.operations.createAiRun.path)
  async createAiRun(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.createAiRun.params.safeParse(rawParams);
    const body = PB.operations.createAiRun.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.createAiRun(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          rawRoleHeader,
        }),
        body.data,
      );
      res.status(201).json(PB.operations.createAiRun.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Post(PB.operations.createArtifact.path)
  async createArtifact(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.createArtifact.params.safeParse(rawParams);
    const body = PB.operations.createArtifact.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.createArtifact(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          rawRoleHeader,
        }),
        body.data,
      );
      res.status(201).json(PB.operations.createArtifact.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Post(PB.operations.submitBrainStep.path)
  async submitBrainStep(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.submitBrainStep.params.safeParse(rawParams);
    const body = PB.operations.submitBrainStep.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.submitBrainStep(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          rawRoleHeader,
        }),
        params.data,
        body.data,
      );
      res.status(200).json(PB.operations.submitBrainStep.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Post(PB.operations.decideSubmission.path)
  async decideSubmission(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.decideSubmission.params.safeParse(rawParams);
    const body = PB.operations.decideSubmission.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.decideSubmission(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          rawRoleHeader,
        }),
        params.data,
        body.data,
      );
      res.status(200).json(PB.operations.decideSubmission.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Post(PB.operations.executeRelease.path)
  async executeRelease(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.executeRelease.params.safeParse(rawParams);
    const body = PB.operations.executeRelease.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.executeRelease(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          rawRoleHeader,
        }),
        params.data,
        body.data,
      );
      res.status(200).json(PB.operations.executeRelease.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }

  @Post(PB.operations.completeHandover.path)
  async completeHandover(
    @CurrentPrincipal() principal: Principal,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown,
    @Headers("idempotency-key") headerIdempotencyKey: string | undefined,
    @Headers("x-brain-role") rawRoleHeader: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const params = PB.operations.completeHandover.params.safeParse(rawParams);
    const body = PB.operations.completeHandover.in.safeParse(
      mergeHeaderIdempotencyKey(rawBody, headerIdempotencyKey),
    );
    if (!params.success || !body.success) {
      sendInvalidInput(req, res);
      return;
    }
    try {
      const out = await this.brainService.completeHandover(
        buildScope({
          principal,
          projectId: params.data.projectId,
          headerIdempotencyKey,
          rawRoleHeader,
        }),
        params.data,
        body.data,
      );
      res.status(200).json(PB.operations.completeHandover.out.parse(out));
    } catch (failure) {
      handleDomainFailure(failure, req, res);
    }
  }
}
