import { ownedRunCreditFailure } from "../../application/agent-run/run-credit-failure";
import { createResearchStreamWriter } from "./guided-research-stream-transport";
import { acceptsResearchNdjson, researchGenerationEvents } from "./guided-research-generation-stream";
import { REPORT_FILE_SERVICE, type ReportFileService } from "../../application/report-files/service";
import { Logger } from "@nestjs/common";
import { createHash } from "node:crypto";
import { runtimeProgress } from "./guided-research-progress";
import type { Request, Response } from "express";
import { traceIdOf } from "../middleware/trace";
import { fieldFingerprint, runtimeDelta, runtimePollingDelta, rememberRuntimeDelta, runtimePlanStagePatch, compactPreviousSources, compactRuntimePatch } from "./guided-research-delta";
import { GUIDED_RUNTIME_SERVICE, ResearchRuntimeError } from "../../application/research/guided-runtime-ports";
import type { GuidedRuntimeService } from "../../application/research/guided-runtime-service";
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, Post, Put, Query, Req, Res, ServiceUnavailableException } from "@nestjs/common";
import { research as C } from "@repo/contracts";
import {
  GUIDED_RESEARCH_SESSION_REPOSITORY,
  type GuidedResearchSessionRepository,
} from "../../application/research/guided-session-ports";
import type { Principal } from "../../domain/principal";
import { assertPrincipal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { DECISION_ID_FACTORY, type DecisionIdFactory } from "../../application/identity/ports";
import { discloseDecided, isDisclosed } from "../../application/security/permission-filter";
import { decideGuidedResearchVisibility } from "../../domain/research/guided-research-visibility";
import { GuidedResearchCreateReplayMismatchError, InvalidGuidedResearchCollaboratorError, type GuardedGuidedResearchSession } from "../../application/research/guided-session-ports";
import { GuidedResearchCheckpointConflictError, GuidedResearchDirectionsNotConfirmedError, GuidedResearchStageConflictError } from "../../application/research/guided-session-ports";
import { GUIDED_RESEARCH_CHECKPOINT_GENERATOR, type GuidedResearchCheckpointGenerator } from "../../domain/research/guided-research-checkpoint-generator";
import {
  GUIDED_RESEARCH_WORKFLOW_SERVICE,
  GuidedResearchWorkflowError,
  type GuidedResearchWorkflowService,
} from "../../application/research/guided-workflow-service";
import {
  GUIDED_RESEARCH_SKILL,
  GuidedResearchSkillError,
  type GuidedResearchSkill,
} from "../../application/research/guided-research-skill";

@Controller()
export class GuidedResearchController {
  constructor(
    @Inject(GUIDED_RESEARCH_SESSION_REPOSITORY)
    private readonly sessions: GuidedResearchSessionRepository,
    @Inject(DECISION_ID_FACTORY) private readonly decisions: DecisionIdFactory,
    @Inject(GUIDED_RESEARCH_CHECKPOINT_GENERATOR) private readonly generator: GuidedResearchCheckpointGenerator,
    @Inject(GUIDED_RESEARCH_WORKFLOW_SERVICE) private readonly workflow: GuidedResearchWorkflowService,
    @Inject(GUIDED_RESEARCH_SKILL) private readonly skill: GuidedResearchSkill,
    @Inject(GUIDED_RUNTIME_SERVICE) private readonly runtime: GuidedRuntimeService,
    @Inject(REPORT_FILE_SERVICE) private readonly reportFiles?: ReportFileService,
  ) {}

  private preparePdf(principal: Principal, sessionId: string) {
    const actor = { orgId: principal.orgId, userId: principal.userId };
    return async (version: number) => {
      await this.reportFiles?.prepareResearchPdf(actor, sessionId, version).catch(() => {
        Logger.warn({ event: "research_pdf_prepare_failed", sessionId, reportVersion: version }, "GuidedResearch");
      });
    };
  }

  @Get(C.operations.getGuidedResearchRuntime.path)
  async getRuntime(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Query("compactSources") compactSources?: string) {
    assertPrincipal(principal);
    const session = await this.current(principal, sessionId);
    const input = C.operations.getGuidedResearchRuntime.in.safeParse({ sessionId, compactSources });
    if (!input.success) throw new BadRequestException();
    try {
      const state = await this.runtime.get({ orgId: principal.orgId, userId: principal.userId, sessionId }, session);
      return input.data.compactSources ? compactPreviousSources(state) : state;
    }
    catch (error) { this.runtimeError(error); }
  }

  @Get(C.operations.getGuidedResearchRuntimeProgress.path)
  async getRuntimeProgress(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Query() query: unknown) {
    const input = C.operations.getGuidedResearchRuntimeProgress.in.safeParse({ ...(query as object), sessionId });
    if (!input.success) throw new BadRequestException();
    const state = await this.getRuntime(principal, sessionId);
    // Polling keeps source bodies out of transport; command/SSE snapshots use field patches.
    if (input.data.knownFields) {
      const patch = runtimePollingDelta(state!, input.data.knownFields, input.data.requestId, input.data.offset, input.data.digest, input.data.sourceCursor);
      return input.data.compactSources === "true" ? compactRuntimePatch(state!, input.data.knownFields, patch) : patch;
    }
    return runtimeProgress(state!, input.data.requestId, input.data.offset, input.data.digest, input.data.sourceCursor);
  }

  @Post(C.operations.executeGuidedResearchRuntime.path)
  async executeRuntime(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Body() raw: unknown, @Req() request: Request) {
    assertPrincipal(principal);
    const input = C.GuidedResearchRuntimeCommand.safeParse({ ...(raw as object), sessionId });
    if (!input.success) throw new BadRequestException();
    const session = await this.current(principal, sessionId);
    const { knownFields, compactSources, ...command } = input.data;
    try {
      const state = await this.runtime.execute({ orgId: principal.orgId, userId: principal.userId, sessionId }, session, command, undefined, traceIdOf(request), this.preparePdf(principal, sessionId));
      const patch = command.node === "outline" ? runtimePlanStagePatch(state) : knownFields ? runtimeDelta(state, knownFields) : undefined;
      return patch && compactSources && knownFields ? compactRuntimePatch(state, knownFields, patch) : patch ?? state;
    }
    catch (error) { this.runtimeError(error); }
  }

  @Post(C.operations.streamGuidedResearchRuntime.path)
  async streamRuntime(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Body() raw: unknown, @Res() response: Response, @Req() request: Request) {
    assertPrincipal(principal);
    const input = C.GuidedResearchRuntimeCommand.safeParse({ ...(raw as object), sessionId });
    if (!input.success) throw new BadRequestException();
    const session = await this.current(principal, sessionId);
    const { knownFields, compactSources, ...command } = input.data;
    let clientStream: import("../../application/research/guided-runtime-ports").ResearchRuntime["reportStream"];
    const unified = acceptsResearchNdjson(request.headers?.accept);
    response.setHeader("Vary", "Accept");
    response.setHeader("Content-Type", unified ? "application/x-ndjson; charset=utf-8" : "text/event-stream; charset=utf-8");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("X-Accel-Buffering", "no");
    const writer = createResearchStreamWriter(request, response);
    response.flushHeaders();
    let connected = true;
    const detach = () => { connected = false; };
    response.on("close", detach);
    let initialized = false;
    let resultSent = false;
    let sourceCursor: string | undefined;
    let cursor: { requestId?: string; text: string } = { text: "" };
    const publicSend = researchGenerationEvents(command.requestId, event => writer.write(`${JSON.stringify(event)}\n`));
    const send = (event: import("../../application/research/guided-runtime-ports").RuntimeStreamEvent) => {
      if (!connected || response.destroyed) return;
      if (event.type === "result") resultSent = true;
      if (unified) { publicSend(event); return; }
      // The writer bounds plaintext/compressed queues and handles disconnects.
      if (knownFields && (event.type === "snapshot" || event.type === "result")) {
        // During collection, publish the same source metadata as polling rather
        // than retransmitting every retained excerpt when one source changes.
        // The terminal result remains the complete field-delta authority.
        const rawPatch = event.type === "snapshot" && event.state.currentNode === "research"
          ? runtimePollingDelta(event.state, knownFields, undefined, 0, undefined, sourceCursor)
          : runtimeDelta(event.state, knownFields);
        const patch = compactSources ? compactRuntimePatch(event.state, knownFields, rawPatch) : rawPatch;
        if (patch.research) {
          sourceCursor = patch.research.cursor;
          // Metadata may remove/change a baseline source then restore it.
          // It is not a complete-source fingerprint: force the next full
          // result/report snapshot to hydrate authoritative contents.
          delete knownFields.sources;
        }
        rememberRuntimeDelta(knownFields, patch);
        if (patch.previousSourceIds) knownFields.reportPrevious = fieldFingerprint(event.state.reportPrevious);
        if (Object.hasOwn(patch.changes, "reportStream")) clientStream = patch.changes.reportStream;
        else if (!clientStream) clientStream = event.state.reportStream;
        writer.write(`data: ${JSON.stringify({ type: event.type === "result" ? "result_patch" : "patch", state: patch })}\n\n`);
        return;
      }
      if (knownFields && event.type === "report_delta" && clientStream && clientStream.requestId === event.requestId && event.sequence === clientStream.sequence + 1) {
        clientStream = { ...clientStream, sequence: event.sequence, text: clientStream.text + event.delta };
        knownFields.reportStream = fieldFingerprint(clientStream);
      }
      if (event.type === "snapshot" && !initialized) {
        initialized = true;
        cursor = { requestId: event.state.reportStream?.requestId, text: event.state.reportStream?.text ?? "" };
        writer.write(`data: ${JSON.stringify(event)}\n\n`);
      } else if (event.type === "snapshot") {
        const state = runtimeProgress(event.state, cursor.requestId, cursor.text.length, createHash("sha256").update(cursor.text).digest("hex"));
        if (state.stream) cursor = { requestId: state.stream.requestId, text: (state.stream.offset ? cursor.text : "") + state.stream.delta };
        writer.write(`data: ${JSON.stringify({ type: "progress", state })}\n\n`);
      } else {
        if (event.type === "report_delta") cursor = { requestId: event.requestId, text: cursor.text + event.delta };
        writer.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    };
    const heartbeat = setInterval(() => { if (connected && !response.destroyed) writer.write(unified ? "\n" : ": keepalive\n\n"); }, 15000);
    try {
      await this.runtime.execute({ orgId: principal.orgId, userId: principal.userId, sessionId }, session, command, send, traceIdOf(request), this.preparePdf(principal, sessionId));
    }
    catch (error) {
      if (!resultSent) send({ type: "error", reasonCode: ownedRunCreditFailure(error, principal.userId, principal.orgId)?.code ?? (error instanceof ResearchRuntimeError ? error.reasonCode : "RESEARCH_WORKFLOW_UNAVAILABLE") });
    }
    finally { clearInterval(heartbeat); response.off("close", detach); await writer.end(); }
  }

  private runtimeError(error: unknown): never {
    if (error instanceof ResearchRuntimeError) {
      if (error.reasonCode === "RESEARCH_NOT_FOUND") throw new NotFoundException({ reasonCode: error.reasonCode });
      throw new ConflictException({ reasonCode: error.reasonCode });
    }
    throw error;
  }

  @Post(C.operations.runGuidedResearchSkillTurn.path)
  async runSkillTurn(@CurrentPrincipal() principal: Principal, @Body() raw: unknown) {
    assertPrincipal(principal);
    const input = C.operations.runGuidedResearchSkillTurn.in.safeParse(raw);
    if (!input.success) throw new BadRequestException();
    try {
      return await this.skill.turn(input.data);
    } catch (error) {
      if (error instanceof GuidedResearchSkillError) {
        if (error.reasonCode === "RESEARCH_WORKFLOW_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: error.reasonCode });
        }
        throw new BadRequestException({ reasonCode: error.reasonCode });
      }
      throw error;
    }
  }

  private disclose(row: GuardedGuidedResearchSession, viewerUserId: string) {
    const disclosed = discloseDecided(row.item, decideGuidedResearchVisibility({
      decisionId: this.decisions.next(), ownerUserId: row.ownerUserId, viewerUserId,
      isExplicitCollaborator: row.isExplicitCollaborator,
    }));
    return isDisclosed(disclosed) ? disclosed.payload : null;
  }

  @Post(C.operations.createGuidedResearchSession.path)
  async create(@CurrentPrincipal() principal: Principal, @Body() raw: unknown) {
    assertPrincipal(principal);
    const input = C.operations.createGuidedResearchSession.in.safeParse(raw);
    if (!input.success) throw new BadRequestException();
    let row: GuardedGuidedResearchSession;
    try {
      row = await this.sessions.create({ orgId: principal.orgId, ownerUserId: principal.userId, ...input.data });
    } catch (error) {
      if (error instanceof InvalidGuidedResearchCollaboratorError) {
        throw new BadRequestException({ reasonCode: error.reasonCode });
      }
      if (error instanceof GuidedResearchCreateReplayMismatchError) {
        throw new ConflictException({ reasonCode: error.reasonCode });
      }
      throw error;
    }
    const visible = this.disclose(row, principal.userId);
    if (!visible) throw new NotFoundException();
    return visible;
  }

  @Put(C.operations.updateGuidedResearchMetadata.path)
  async updateMetadata(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Body() raw: unknown) {
    assertPrincipal(principal);
    const input = C.operations.updateGuidedResearchMetadata.in.safeParse({ ...(raw as object), sessionId });
    if (!input.success) throw new BadRequestException();
    const updated = await this.sessions.updateMetadata({ orgId: principal.orgId, viewerUserId: principal.userId, ...input.data });
    const visible = updated && this.disclose(updated, principal.userId);
    if (!visible) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
    return visible;
  }

  @Delete(C.operations.deleteGuidedResearchSession.path)
  async archive(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string) {
    assertPrincipal(principal);
    const input = C.operations.deleteGuidedResearchSession.in.safeParse({ sessionId });
    if (!input.success) throw new BadRequestException();
    await this.current(principal, input.data.sessionId);
    const archived = await this.sessions.archiveVisible(principal.orgId, principal.userId, input.data.sessionId);
    if (!archived) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
    return { archived: true as const };
  }

  @Get(C.operations.listGuidedResearchSessions.path)
  async list(@CurrentPrincipal() principal: Principal) {
    assertPrincipal(principal);
    const rows = await this.sessions.listVisible(principal.orgId, principal.userId);
    return { items: rows.flatMap((row) => {
      const visible = this.disclose(row, principal.userId);
      return visible ? [visible] : [];
    }) };
  }

  @Get(C.operations.getGuidedResearchSession.path)
  async get(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string) {
    assertPrincipal(principal);
    const input = C.operations.getGuidedResearchSession.in.safeParse({ sessionId });
    if (!input.success) throw new BadRequestException();
    const found = await this.sessions.findVisible(principal.orgId, principal.userId, input.data.sessionId);
    if (!found) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
    const visible = this.disclose(found, principal.userId);
    if (!visible) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
    return visible;
  }

  private async current(principal: Principal, sessionId: string) {
    const found = await this.sessions.findVisible(principal.orgId, principal.userId, sessionId);
    if (!found) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
    const visible = this.disclose(found, principal.userId);
    if (!visible) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
    return visible;
  }

  private checkpointError(error: unknown): never {
    if (error instanceof GuidedResearchCheckpointConflictError || error instanceof GuidedResearchDirectionsNotConfirmedError || error instanceof GuidedResearchStageConflictError) {
      throw new ConflictException({ reasonCode: error.reasonCode });
    }
    throw error;
  }

  private workflowError(error: unknown): never {
    if (error instanceof GuidedResearchWorkflowError) {
      if (error.reasonCode === "RESEARCH_NOT_FOUND") {
        throw new NotFoundException({ reasonCode: error.reasonCode });
      }
      if (error.reasonCode === "RESEARCH_WORKFLOW_UNAVAILABLE") {
        throw new ServiceUnavailableException({ reasonCode: error.reasonCode });
      }
      throw new ConflictException({
        reasonCode: error.reasonCode,
        ...(error.latestProjection ? { latestProjection: error.latestProjection } : {}),
      });
    }
    throw error;
  }

  @Get(C.operations.getGuidedResearchWorkflow.path)
  async getWorkflow(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string) {
    assertPrincipal(principal);
    const input = C.operations.getGuidedResearchWorkflow.in.safeParse({ sessionId });
    if (!input.success) throw new BadRequestException();
    const session = await this.current(principal, input.data.sessionId);
    try {
      return await this.workflow.getWorkflow(session);
    } catch (error) { this.workflowError(error); }
  }

  @Post(C.operations.executeGuidedResearchNode.path)
  async executeNode(
    @CurrentPrincipal() principal: Principal,
    @Param("sessionId") sessionId: string,
    @Param("node") node: string,
    @Body() raw: unknown,
  ) {
    assertPrincipal(principal);
    const input = C.operations.executeGuidedResearchNode.in.safeParse({ ...(raw as object), sessionId, node });
    if (!input.success) throw new BadRequestException();
    const session = await this.current(principal, input.data.sessionId);
    try {
      return await this.workflow.execute({ orgId: principal.orgId, session, command: input.data });
    } catch (error) { this.workflowError(error); }
  }

  @Put(C.operations.confirmResearchBrief.path)
  async confirmBrief(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Body() raw: unknown) {
    assertPrincipal(principal);
    const input = C.operations.confirmResearchBrief.in.safeParse({ ...(raw as object), sessionId });
    if (!input.success) throw new BadRequestException();
    try {
      const updated = await this.sessions.confirmBrief({
        orgId: principal.orgId,
        viewerUserId: principal.userId,
        sessionId: input.data.sessionId,
        briefVersion: input.data.briefVersion,
        brief: input.data.brief,
      });
      if (!updated) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
      return this.disclose(updated, principal.userId);
    } catch (error) { this.checkpointError(error); }
  }

  @Post(C.operations.generateResearchDirections.path)
  async generateDirections(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string) {
    assertPrincipal(principal);
    const input = C.operations.generateResearchDirections.in.safeParse({ sessionId });
    if (!input.success) throw new BadRequestException();
    const current = await this.current(principal, input.data.sessionId);
    const items = await this.generator.generateDirections(current.brief);
    try {
      const updated = await this.sessions.generateDirections({ orgId: principal.orgId, viewerUserId: principal.userId, sessionId, items });
      if (!updated) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
      return this.disclose(updated, principal.userId);
    } catch (error) { this.checkpointError(error); }
  }

  @Put(C.operations.confirmResearchDirections.path)
  async confirmDirections(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Body() raw: unknown) {
    assertPrincipal(principal);
    const input = C.operations.confirmResearchDirections.in.safeParse({ ...(raw as object), sessionId });
    if (!input.success) throw new BadRequestException();
    try {
      const updated = await this.sessions.confirmDirections({ orgId: principal.orgId, viewerUserId: principal.userId, sessionId, candidateVersion: input.data.candidateVersion, items: input.data.directions });
      if (!updated) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
      return this.disclose(updated, principal.userId);
    } catch (error) { this.checkpointError(error); }
  }

  @Post(C.operations.generateResearchOutline.path)
  async generateOutline(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string) {
    assertPrincipal(principal);
    const current = await this.current(principal, sessionId);
    const confirmed = current.directions.versions.find((version) => version.version === current.directions.confirmedVersion);
    if (!confirmed) throw new ConflictException({ reasonCode: "RESEARCH_DIRECTIONS_NOT_CONFIRMED" });
    const items = await this.generator.generateOutline(confirmed.items);
    try {
      const updated = await this.sessions.generateOutline({ orgId: principal.orgId, viewerUserId: principal.userId, sessionId, items });
      if (!updated) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
      return this.disclose(updated, principal.userId);
    } catch (error) { this.checkpointError(error); }
  }

  @Put(C.operations.confirmResearchOutline.path)
  async confirmOutline(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Body() raw: unknown) {
    assertPrincipal(principal);
    const input = C.operations.confirmResearchOutline.in.safeParse({ ...(raw as object), sessionId });
    if (!input.success) throw new BadRequestException();
    try {
      const updated = await this.sessions.confirmOutline({ orgId: principal.orgId, viewerUserId: principal.userId, sessionId, candidateVersion: input.data.candidateVersion, items: input.data.outline });
      if (!updated) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
      return this.disclose(updated, principal.userId);
    } catch (error) { this.checkpointError(error); }
  }

  @Post(C.operations.finishGuidedResearchCollection.path)
  async finishCollection(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Body() raw: unknown) {
    assertPrincipal(principal);
    const input = C.operations.finishGuidedResearchCollection.in.safeParse({ ...(raw as object), sessionId });
    if (!input.success) throw new BadRequestException();
    try {
      const updated = await this.sessions.finishCollection({
        orgId: principal.orgId, viewerUserId: principal.userId, sessionId, sourceCount: input.data.sourceCount,
      });
      if (!updated) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
      return this.disclose(updated, principal.userId);
    } catch (error) { this.checkpointError(error); }
  }

  @Post(C.operations.completeGuidedResearchSession.path)
  async complete(@CurrentPrincipal() principal: Principal, @Param("sessionId") sessionId: string, @Body() raw: unknown) {
    assertPrincipal(principal);
    const input = C.operations.completeGuidedResearchSession.in.safeParse({ ...(raw as object), sessionId });
    if (!input.success) throw new BadRequestException();
    try {
      const updated = await this.sessions.complete({ orgId: principal.orgId, viewerUserId: principal.userId, sessionId });
      if (!updated) throw new NotFoundException({ reasonCode: "RESEARCH_NOT_FOUND" });
      return this.disclose(updated, principal.userId);
    } catch (error) { this.checkpointError(error); }
  }
}
