import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { consultingIoBoard as CIB } from "@repo/contracts";
import {
  CONSULTING_IO_BOARD_SERVICE,
  ConsultingIoBoardService,
} from "../../application/project/consulting-io-board-service";
import { ConsultingIoDomainError } from "../../domain/project/consulting-io-decision-engine";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { traceIdOf } from "../middleware/trace";

const STATUS_ERROR_LABELS: Readonly<Record<number, string>> = {
  400: "bad_request",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  422: "unprocessable",
};

function sendBadRequest(req: Request, res: Response): void {
  res.status(400).json({
    error: "validation_failed",
    reasonCode: "bad_request",
    traceId: traceIdOf(req),
  });
}

function handleConsultingFailure(err: unknown, req: Request, res: Response): void {
  if (err instanceof ConsultingIoDomainError) {
    res.status(err.httpStatus).json({
      error: STATUS_ERROR_LABELS[err.httpStatus] ?? "internal_error",
      reasonCode: err.code,
      traceId: traceIdOf(req),
    });
    return;
  }
  throw err;
}

@Controller()
export class ConsultingIoBoardController {
  constructor(
    @Inject(CONSULTING_IO_BOARD_SERVICE)
    private readonly service: ConsultingIoBoardService,
  ) {}

  @Get(CIB.operations.getWorkbench.path)
  async getWorkbench(
    @CurrentPrincipal() principal: Principal | undefined,
    @Param("projectId") projectId: string,
    @Query("templateId") templateId: string | undefined,
    @Query("lens") lens: string | undefined,
    @Query("boundary") boundary: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const parsedQuery = CIB.operations.getWorkbench.in.safeParse({
      projectId,
      templateId: templateId || undefined,
      lens: lens || undefined,
      boundary: boundary || undefined,
    });
    if (!parsedQuery.success) {
      sendBadRequest(req, res);
      return;
    }
    try {
      const out = await this.service.getWorkbench(
        { orgId: principal.orgId, projectId, userId: principal.userId },
        {
          templateId: parsedQuery.data.templateId,
          lens: parsedQuery.data.lens,
          boundary: parsedQuery.data.boundary,
        },
      );
      res.status(200).json(out);
    } catch (err) {
      handleConsultingFailure(err, req, res);
    }
  }

  @Post(CIB.operations.bootstrapWorkbench.path)
  async bootstrapWorkbench(
    @CurrentPrincipal() principal: Principal | undefined,
    @Param("projectId") projectId: string,
    @Body() rawBody: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const parsed = CIB.operations.bootstrapWorkbench.in.safeParse(rawBody ?? {});
    if (!parsed.success) {
      sendBadRequest(req, res);
      return;
    }
    try {
      const out = await this.service.bootstrapWorkbench(
        { orgId: principal.orgId, projectId, userId: principal.userId },
        parsed.data,
      );
      res.status(200).json(out);
    } catch (err) {
      handleConsultingFailure(err, req, res);
    }
  }

  @Post(CIB.operations.upsertSticky.path)
  async upsertSticky(
    @CurrentPrincipal() principal: Principal | undefined,
    @Param("projectId") projectId: string,
    @Body() rawBody: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const parsed = CIB.operations.upsertSticky.in.safeParse(rawBody);
    if (!parsed.success) {
      sendBadRequest(req, res);
      return;
    }
    try {
      const out = await this.service.upsertSticky(
        { orgId: principal.orgId, projectId, userId: principal.userId },
        parsed.data,
      );
      res.status(200).json(out);
    } catch (err) {
      handleConsultingFailure(err, req, res);
    }
  }

  @Post(CIB.operations.interactSticky.path)
  async interactSticky(
    @CurrentPrincipal() principal: Principal | undefined,
    @Param("projectId") projectId: string,
    @Param("stickyId") stickyId: string,
    @Body() rawBody: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const parsed = CIB.operations.interactSticky.in.safeParse(rawBody);
    if (!parsed.success) {
      sendBadRequest(req, res);
      return;
    }
    try {
      const out = await this.service.interactSticky(
        { orgId: principal.orgId, projectId, userId: principal.userId },
        stickyId,
        parsed.data,
      );
      res.status(200).json(out);
    } catch (err) {
      handleConsultingFailure(err, req, res);
    }
  }

  @Post(CIB.operations.aiCoCreateStickies.path)
  async aiCoCreateStickies(
    @CurrentPrincipal() principal: Principal | undefined,
    @Param("projectId") projectId: string,
    @Body() rawBody: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const parsed = CIB.operations.aiCoCreateStickies.in.safeParse(rawBody);
    if (!parsed.success) {
      sendBadRequest(req, res);
      return;
    }
    try {
      const out = await this.service.aiCoCreateStickies(
        { orgId: principal.orgId, projectId, userId: principal.userId },
        parsed.data,
      );
      res.status(200).json(out);
    } catch (err) {
      handleConsultingFailure(err, req, res);
    }
  }

  @Post(CIB.operations.decideHandoff.path)
  async decideHandoff(
    @CurrentPrincipal() principal: Principal | undefined,
    @Param("projectId") projectId: string,
    @Body() rawBody: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const parsed = CIB.operations.decideHandoff.in.safeParse(rawBody);
    if (!parsed.success) {
      sendBadRequest(req, res);
      return;
    }
    try {
      const out = await this.service.decideHandoff(
        { orgId: principal.orgId, projectId, userId: principal.userId },
        parsed.data,
      );
      res.status(200).json(out);
    } catch (err) {
      handleConsultingFailure(err, req, res);
    }
  }

  @Post(CIB.operations.syncToWhiteboard.path)
  async syncToWhiteboard(
    @CurrentPrincipal() principal: Principal | undefined,
    @Param("projectId") projectId: string,
    @Body() rawBody: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const parsed = CIB.operations.syncToWhiteboard.in.safeParse(rawBody ?? {});
    if (!parsed.success) {
      sendBadRequest(req, res);
      return;
    }
    try {
      const out = await this.service.syncToWhiteboard(
        { orgId: principal.orgId, projectId, userId: principal.userId },
        parsed.data,
      );
      res.status(200).json(out);
    } catch (err) {
      handleConsultingFailure(err, req, res);
    }
  }
}
