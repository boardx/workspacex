import { STUDIO_REPORT_GENERATOR, type StudioReportGenerator } from "../../application/interview/generate-studio-report";
import { STUDIO_SIMULATOR, type StudioSimulator } from "../../application/interview/generate-studio-answer";
import { reportRejectionReason } from "../../application/interview/workflow/interview-report-rejection";
import { traceIdOf } from "../middleware/trace";
import { updateDigitalInterviewMetadata, deleteDigitalInterview } from "../../application/interview/manage-digital-interview";
import { BadRequestException, Body, ConflictException, Controller, Delete, Patch, Get, Header, Inject, Optional, NotFoundException, Param, Post, Query, Req, Res, ServiceUnavailableException } from "@nestjs/common";
import { INTERVIEW_MARKDOWN_READER, initializeInterviewMarkdown, readInterviewMarkdown, saveInterviewMarkdownDraft, confirmInterviewMarkdownDraft, branchInterviewMarkdownRevision, type InterviewMarkdownReader } from "../../application/interview/read-interview-markdown";
import { INTERVIEW_MARKDOWN_GENERATOR, type InterviewMarkdownGenerator } from "../../application/interview/generate-interview-markdown";
import { INTERVIEW_MARKDOWN_EXECUTION, type InterviewMarkdownExecutionRuntime } from "../../application/interview/interview-markdown-execution.port";
import type { Response } from "express";
import { interview as C, interviewMarkdown } from "@repo/contracts";
import type { z } from "zod";
import {
  DIGITAL_INTERVIEW_REPOSITORY,
  DIGITAL_EXPERT_CONTEXT_API,
  type DigitalExpertContextApi,
  type DigitalInterviewRepository,
} from "../../application/interview/digital-interview-ports";
import {
  listDigitalExperts,
  listDigitalInterviews,
} from "../../application/interview/list-digital-interviews";
import type { DigitalInterviewStatusName } from "../../domain/interview/digital-interview";
import type { Principal } from "../../domain/principal";
import { assertPrincipal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { INTERVIEW_SCOPE_REPOSITORY, type InterviewScopeRepository } from "../../application/interview/ports";
import { DECISION_ID_FACTORY, type DecisionIdFactory } from "../../application/identity/ports";
import { ID_FACTORY, type IdFactory } from "../../application/artifact/ports";
import { PUBLISHED_AGENT_READER, type PublishedAgentReader } from "../../application/chat/message-command-ports";
import { AGENT_RUN_STORE, MODEL_CALL_PORT, type AgentRunStore, type ModelCallPort } from "../../application/agent-run/ports";
import { appendQuick, convertQuick, getQuick, startQuick } from "../../application/interview/quick-digital-interview";
import {
  DigitalInterviewConcurrentModificationError,
  DigitalInterviewDependencyUnavailableError,
  DigitalInterviewPermissionRevokedMidwayError,
  NoInterviewAccessError,
} from "../../application/interview/errors";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";
import { toOrgId } from "../../domain/org-id";
import {
  DIGITAL_INTERVIEW_RUNTIME,
  DigitalInterviewWorkflowError,
  type DigitalInterviewRuntime,
} from "../../application/interview/workflow/digital-interview-runtime.port";
import { DigitalReportTransportProjector } from "../../application/interview/workflow/digital-report-transport";

@Controller("/interviews/digital")
export class DigitalInterviewController {
  constructor(
    @Inject(DIGITAL_INTERVIEW_REPOSITORY) private readonly repo: DigitalInterviewRepository,
    @Inject(INTERVIEW_SCOPE_REPOSITORY) private readonly scope: InterviewScopeRepository,
    @Inject(DECISION_ID_FACTORY) private readonly decisions: DecisionIdFactory,
    @Inject(ID_FACTORY) private readonly ids: IdFactory,
    @Inject(PUBLISHED_AGENT_READER) private readonly agents: PublishedAgentReader,
    @Inject(AGENT_RUN_STORE) private readonly runs: AgentRunStore,
    @Inject(MODEL_CALL_PORT) private readonly model: ModelCallPort,
    @Inject(DIGITAL_EXPERT_CONTEXT_API) private readonly context: DigitalExpertContextApi,
    @Inject(DIGITAL_INTERVIEW_RUNTIME) private readonly workflow: DigitalInterviewRuntime,
    @Optional() @Inject(INTERVIEW_MARKDOWN_READER) private readonly markdownReader?: InterviewMarkdownReader,
    @Optional() @Inject(INTERVIEW_MARKDOWN_GENERATOR) private readonly markdownGenerator?: InterviewMarkdownGenerator,
    @Optional() @Inject(INTERVIEW_MARKDOWN_EXECUTION) private readonly markdownExecution?: InterviewMarkdownExecutionRuntime,
    @Optional() @Inject(STUDIO_SIMULATOR) private readonly studioSimulator?: StudioSimulator,
    @Optional() @Inject(STUDIO_REPORT_GENERATOR) private readonly studioReportGenerator?: StudioReportGenerator,
  ) {}

  @Post("/:interviewId/studio/simulate")
  async simulateStudioAnswers(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Body(new ZodBodyPipe(C.operations.simulateStudioAnswers.in.omit({ interviewId: true })))
    body: Omit<z.infer<typeof C.operations.simulateStudioAnswers.in>, "interviewId">,
  ) {
    assertPrincipal(principal);
    if (!this.studioSimulator) throw new ServiceUnavailableException();
    try {
      return await this.studioSimulator.simulate(principal, { ...body, interviewId });
    } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/studio/report")
  @Header("Cache-Control", "private, no-store")
  async generateStudioReport(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Body(new ZodBodyPipe(C.operations.generateStudioReport.in.omit({ interviewId: true })))
    body: Omit<z.infer<typeof C.operations.generateStudioReport.in>, "interviewId">,
  ) {
    assertPrincipal(principal);
    if (!this.studioReportGenerator) throw new ServiceUnavailableException();
    try {
      return await this.studioReportGenerator.generate(principal, { ...body, interviewId });
    } catch (error) { return this.translate(error); }
  }

  private deps() { return { repo:this.repo, ids:this.ids, agents:this.agents, runs:this.runs, model:this.model, scope:this.scope, decisions:this.decisions, context:this.context }; }

  @Post("/:interviewId/markdown/revision")
  async branchMarkdown(@CurrentPrincipal() principal: Principal,@Param("interviewId") interviewId:string,@Body() body:unknown) {
    assertPrincipal(principal);
    const input=this.parse(interviewMarkdown.BranchInterviewMarkdownRevision,body);
    if(!this.markdownReader) throw new ServiceUnavailableException();
    try { return await branchInterviewMarkdownRevision({...this.deps(),reader:this.markdownReader},{...input,orgId:toOrgId(principal.orgId),viewerUserId:principal.userId,interviewId}); }
    catch(error) {return this.translate(error);}
  }

  @Post("/:interviewId/markdown/execution")
  async executeMarkdown(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input=this.parse(interviewMarkdown.ExecuteInterviewMarkdown,body);
    if(!this.markdownExecution) throw new ServiceUnavailableException();
    try { return await this.markdownExecution.execute({...input,orgId:toOrgId(principal.orgId),actorId:principal.userId,interviewId}); }
    catch(error) {return this.translate(error);}
  }

  @Get("/:interviewId/markdown")
  async markdown(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string) {
    assertPrincipal(principal);
    if (!this.markdownReader) throw new ServiceUnavailableException();
    try {
      return await readInterviewMarkdown({ ...this.deps(), reader: this.markdownReader }, {
        orgId: toOrgId(principal.orgId), viewerUserId: principal.userId, interviewId,
      });
    } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/markdown/initialize")
  async initializeMarkdown(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(interviewMarkdown.InitializeInterviewMarkdown, body);
    if (!this.markdownReader) throw new ServiceUnavailableException();
    try {
      return await initializeInterviewMarkdown({ ...this.deps(), reader: this.markdownReader }, { ...input, orgId: toOrgId(principal.orgId), viewerUserId: principal.userId, interviewId });
    } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/markdown/virtual-expert/preview")
  async previewVirtualExpert(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(interviewMarkdown.PreviewVirtualExpertMarkdown, body);
    if (!this.markdownGenerator) throw new ServiceUnavailableException();
    try { return await this.markdownGenerator.previewVirtualExpert({ ...input, orgId: toOrgId(principal.orgId), viewerUserId: principal.userId, interviewId }); }
    catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/markdown/:step")
  async saveMarkdown(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Param("step") step: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(interviewMarkdown.SaveInterviewMarkdownDraft, body);
    const documentStep = this.parse(C.DigitalInterviewArtifactStep, step);
    if (!this.markdownReader) throw new ServiceUnavailableException();
    try {
      return await saveInterviewMarkdownDraft({ ...this.deps(), reader: this.markdownReader }, {
        ...input, step: documentStep, orgId: toOrgId(principal.orgId),
        viewerUserId: principal.userId, interviewId,
      });
    } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/markdown/report/generate-stream")
  async generateMarkdownReportStream(
    @Req() req: unknown, @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string, @Body() body: unknown,
    @Res() response: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const input = this.parse(interviewMarkdown.GenerateInterviewMarkdown, body);
    if (!this.markdownGenerator) throw new ServiceUnavailableException();
    // Authorize before opening a successful transport. Generation and storage recheck access.
    if (!this.markdownReader) throw new ServiceUnavailableException();
    try { await readInterviewMarkdown({ ...this.deps(), reader: this.markdownReader }, {
      orgId: toOrgId(principal.orgId), viewerUserId: principal.userId, interviewId,
    }); } catch (error) { this.translate(error); }
    response.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive", "X-Accel-Buffering": "no",
    });
    const write = (event: interviewMarkdown.InterviewMarkdownReportStreamEvent): void => {
      const parsed = interviewMarkdown.InterviewMarkdownReportStreamEvent.parse(event);
      if (!response.writableEnded && !response.destroyed) response.write(`${JSON.stringify(parsed)}\n`);
    };
    try {
      const source = await this.markdownGenerator.generate({ ...input, step: "report", traceId: traceIdOf(req),
        orgId: toOrgId(principal.orgId), viewerUserId: principal.userId, interviewId, onProgress: write,
      });
      write({ type: "completed", source });
    } catch (error) {
      write({ type: "failed", reasonCode: reportRejectionReason(error) ?? (error instanceof DigitalInterviewWorkflowError ? error.code
        : error instanceof NoInterviewAccessError ? "NO_INTERVIEW_ACCESS"
        : error instanceof DigitalInterviewConcurrentModificationError ? "CONCURRENT_MODIFICATION"
        : error instanceof DigitalInterviewPermissionRevokedMidwayError ? "PERMISSION_REVOKED_MIDWAY"
        : "AI_GENERATION_UNAVAILABLE") });
    } finally {
      if (!response.writableEnded && !response.destroyed) response.end();
    }
  }

  @Post("/:interviewId/markdown/:step/generate")
  async generateMarkdown(@Req() req: unknown, @CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Param("step") step: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(interviewMarkdown.GenerateInterviewMarkdown, body);
    const generationStep = this.parse(interviewMarkdown.InterviewMarkdownGenerationStep, step);
    if (!this.markdownGenerator) throw new ServiceUnavailableException();
    try {
      return await this.markdownGenerator.generate({ ...input, step: generationStep, traceId: traceIdOf(req),
        orgId: toOrgId(principal.orgId), viewerUserId: principal.userId, interviewId,
      });
    } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/markdown/:step/confirm")
  async confirmMarkdown(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Param("step") step: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(interviewMarkdown.ConfirmInterviewMarkdown, body);
    const documentStep = this.parse(C.DigitalInterviewArtifactStep, step);
    if (!this.markdownReader) throw new ServiceUnavailableException();
    try {
      return await confirmInterviewMarkdownDraft({ ...this.deps(), reader: this.markdownReader }, {
        ...input, step: documentStep, orgId: toOrgId(principal.orgId), viewerUserId: principal.userId, interviewId,
      });
    } catch (error) { return this.translate(error); }
  }

  private parse<T>(schema: z.ZodType<T>, input: unknown): T {
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw new BadRequestException();
    return parsed.data;
  }

  private withPath(body: unknown, path: Readonly<Record<string, string>>): unknown {
    return { ...(body !== null && typeof body === "object" ? body : {}), ...path };
  }

  @Patch("/:interviewId/metadata")
  async updateMetadata(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.updateDigitalInterviewMetadata.in, this.withPath(body, { interviewId }));
    try {
      return C.operations.updateDigitalInterviewMetadata.out.parse(await updateDigitalInterviewMetadata(this.repo, {
        ...input, orgId: toOrgId(principal.orgId), actorId: principal.userId,
      }));
    } catch (error) { return this.translate(error); }
  }

  @Delete("/:interviewId")
  async delete(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.deleteDigitalInterview.in, { interviewId });
    try {
      return C.operations.deleteDigitalInterview.out.parse(await deleteDigitalInterview(this.repo, {
        ...input, orgId: toOrgId(principal.orgId), actorId: principal.userId,
      }));
    } catch (error) { return this.translate(error); }
  }

  @Post()
  async createDraft(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodBodyPipe(C.operations.createDigitalInterviewDraft.in))
    body: z.infer<typeof C.operations.createDigitalInterviewDraft.in>,
  ) {
    assertPrincipal(principal);
    try {
      return C.operations.createDigitalInterviewDraft.out.parse(
        await this.workflow.createDraft({ orgId: toOrgId(principal.orgId), actorId: principal.userId, ...body }),
      );
    } catch (error) {
      return this.translate(error);
    }
  }

  @Post("/:interviewId/topic/confirm")
  async confirmTopic(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Body() body: unknown,
  ) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.confirmDigitalInterviewTopic.in, this.withPath(body, { interviewId }));
    try {
      return C.operations.confirmDigitalInterviewTopic.out.parse(await this.workflow.confirmTopic({
        orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input,
      }));
    } catch (error) {
      return this.translate(error);
    }
  }

  @Post("/:interviewId/brief/confirm")
  async confirmBrief(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.confirmDigitalInterviewBrief.in, this.withPath(body, { interviewId }));
    try { return C.operations.confirmDigitalInterviewBrief.out.parse(await this.workflow.confirmBrief({
      orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input,
    })); } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/quality/preview")
  async previewQuality(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.previewDigitalInterviewQuality.in, this.withPath(body, { interviewId }));
    try { return C.operations.previewDigitalInterviewQuality.out.parse(await this.workflow.previewQuality({
      orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input,
    })); } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/experts/confirm")
  async confirmExperts(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Body() body: unknown,
  ) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.confirmDigitalInterviewExperts.in, this.withPath(body, { interviewId }));
    try {
      return C.operations.confirmDigitalInterviewExperts.out.parse(
        await this.workflow.confirmExperts({
          orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input,
          addedExperts: input.addedExperts ?? [],
        }),
      );
    } catch (error) {
      return this.translate(error);
    }
  }

  @Post("/:interviewId/questions/confirm")
  async confirmQuestions(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Body() body: unknown,
  ) {
    assertPrincipal(principal);
    const legacyRequest = typeof body === "object" && body !== null && !("moderatorPolicy" in body);
    const compatibleBody = legacyRequest
      ? { ...body,
          questions: Array.isArray((body as { questions?: unknown }).questions)
            ? ((body as { questions: Record<string, unknown>[] }).questions).map((question, index, questions) => ({
                ...question,
                section: question.section ?? (index === questions.length - 1 ? "counterexample" : "core"),
                goalIds: Array.isArray(question.goalIds) && question.goalIds.length > 0
                  ? question.goalIds
                  : ["legacy-goal"],
              }))
            : (body as { questions?: unknown }).questions,
          moderatorPolicy: { probingDepth: "balanced", clarifyAmbiguity: true,
          seekCounterexamples: true, redirectOffTopic: true, stopWhenGoalSatisfied: true,
          maxFollowUpsPerQuestion: 2 } }
      : body;
    const input = this.parse(C.operations.confirmDigitalInterviewQuestions.in, this.withPath(compatibleBody, { interviewId }));
    try {
      const workflowInput = legacyRequest
        ? { interviewId: input.interviewId, questions: input.questions,
            expectedVersion: input.expectedVersion, requestId: input.requestId }
        : input;
      return C.operations.confirmDigitalInterviewQuestions.out.parse(
        await this.workflow.confirmQuestions({ orgId: toOrgId(principal.orgId), actorId: principal.userId, ...workflowInput }),
      );
    } catch (error) {
      return this.translate(error);
    }
  }

  @Post("/:interviewId/readiness/decide")
  async decideReadiness(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.decideDigitalInterviewReadiness.in, this.withPath(body, { interviewId }));
    try { return C.operations.decideDigitalInterviewReadiness.out.parse(await this.workflow.decideReadiness({
      orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input,
    })); } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/report/review")
  async reviewReport(@CurrentPrincipal() principal: Principal, @Param("interviewId") interviewId: string, @Body() body: unknown) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.reviewDigitalInterviewReport.in, this.withPath(body, { interviewId }));
    try { return C.operations.reviewDigitalInterviewReport.out.parse(await this.workflow.reviewReport({
      orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input,
    })); } catch (error) { return this.translate(error); }
  }

  @Post("/:interviewId/report/generate")
  async generateReport(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Body() body: unknown,
  ) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.generateDigitalInterviewReport.in, this.withPath(body, { interviewId }));
    try {
      return C.operations.generateDigitalInterviewReport.out.parse(
        await this.workflow.generateReport({ orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input }),
      );
    } catch (error) {
      return this.translate(error);
    }
  }

  /** Browser transport emits one durable snapshot followed only by append-only report deltas. */
  @Post("/:interviewId/report/generate/stream")
  async generateReportStream(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Body() body: unknown,
    @Res() response: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const input = this.parse(C.operations.generateDigitalInterviewReport.in, this.withPath(body, { interviewId }));
    response.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const projector = new DigitalReportTransportProjector();
    let terminalWritten = false;
    const write = (event: unknown): void => {
      const parsed = C.DigitalReportTransportEvent.parse(event);
      if (parsed.type === "complete" || parsed.type === "error") terminalWritten = true;
      if (!response.writableEnded && !response.destroyed) response.write(`${JSON.stringify(parsed)}\n`);
    };
    try {
      const workflow = await this.workflow.generateReport(
        { orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input },
        async (progress) => projector.project(C.DigitalInterviewWorkflowView.parse(progress)).forEach(write),
      );
      projector.project(C.DigitalInterviewWorkflowView.parse(workflow)).forEach(write);
    } catch (error) {
      if (!terminalWritten) {
        write(projector.error(error instanceof DigitalInterviewWorkflowError ? error.code : "DEPENDENCY_UNAVAILABLE"));
      }
    } finally {
      if (!response.writableEnded && !response.destroyed) response.end();
    }
  }

  /** Reconnect-only stream. It never starts a second model call. */
  @Get("/:interviewId/report/stream")
  async observeReportStream(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Res() response: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const actor = { orgId: toOrgId(principal.orgId), actorId: principal.userId, interviewId };
    let workflow = await this.workflow.get(actor);
    response.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const projector = new DigitalReportTransportProjector();
    let lastUpdatedAt = "";
    while (!response.destroyed) {
      const updatedAt = JSON.stringify([workflow.reportGeneration?.updatedAt ?? workflow.report?.generatedAt ?? "",
        workflow.reportGeneration?.status, workflow.reportGeneration?.requestId]);
      if (updatedAt !== lastUpdatedAt) {
        const events = projector.project(C.DigitalInterviewWorkflowView.parse(workflow));
        for (const event of events) {
          response.write(`${JSON.stringify(event)}\n`);
        }
        lastUpdatedAt = updatedAt;
        if (events.some((event) => event.type === "error")) break;
      }
      if (workflow.report || workflow.reportGeneration?.status === "failed" || !workflow.reportGeneration) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
      workflow = await this.workflow.get(actor);
    }
    if (!response.writableEnded && !response.destroyed) response.end();
  }

  @Post("/:interviewId/skill/messages")
  async appendSkillMessage(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Body() body: unknown,
  ) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.appendDigitalInterviewSkillMessage.in, this.withPath(body, { interviewId }));
    try {
      return C.operations.appendDigitalInterviewSkillMessage.out.parse(
        await this.workflow.appendSkillMessage({ orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input }),
      );
    } catch (error) {
      return this.translate(error);
    }
  }

  @Post("/:interviewId/skill/proposals/:proposalId/apply")
  async applySkillProposal(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Param("proposalId") proposalId: string,
    @Body() body: unknown,
  ) {
    assertPrincipal(principal);
    const input = this.parse(
      C.operations.applyDigitalInterviewSkillProposal.in,
      this.withPath(body, { interviewId, proposalId }),
    );
    try {
      return C.operations.applyDigitalInterviewSkillProposal.out.parse(
        await this.workflow.applySkillProposal({ orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input }),
      );
    } catch (error) {
      return this.translate(error);
    }
  }

  @Post("/:interviewId/skill/proposals/:proposalId/reject")
  async rejectSkillProposal(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
    @Param("proposalId") proposalId: string,
    @Body() body: unknown,
  ) {
    assertPrincipal(principal);
    const input = this.parse(
      C.operations.rejectDigitalInterviewSkillProposal.in,
      this.withPath(body, { interviewId, proposalId }),
    );
    try {
      return C.operations.rejectDigitalInterviewSkillProposal.out.parse(
        await this.workflow.rejectSkillProposal({ orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input }),
      );
    } catch (error) {
      return this.translate(error);
    }
  }

  @Post("/quick")
  async start(@CurrentPrincipal() principal: Principal, @Body(new ZodBodyPipe(C.operations.startQuickDigitalInterview.in)) body: {expertId:string;requestId:string}) {
    assertPrincipal(principal); try { return await startQuick(this.deps(),{orgId:toOrgId(principal.orgId),actorId:principal.userId,...body}); } catch(e){ return this.translate(e); }
  }

  @Get("/quick/:interviewId")
  async quick(@CurrentPrincipal() principal: Principal,@Param("interviewId") interviewId:string) {
    assertPrincipal(principal); try { return await getQuick(this.deps(),{orgId:toOrgId(principal.orgId),actorId:principal.userId,interviewId}); } catch(e){ return this.translate(e); }
  }

  @Post("/quick/:interviewId/messages")
  async message(@CurrentPrincipal() principal:Principal,@Param("interviewId") interviewId:string,@Body(new ZodBodyPipe(C.operations.appendQuickDigitalInterviewMessage.in)) body:{interviewId:string;text:string;expectedVersion:number}) {
    assertPrincipal(principal); try{return await appendQuick(this.deps(),{orgId:toOrgId(principal.orgId),actorId:principal.userId,interviewId,text:body.text,expectedVersion:body.expectedVersion});}catch(e){return this.translate(e);}
  }

  @Post("/quick/:interviewId/convert")
  async convert(@CurrentPrincipal() principal:Principal,@Param("interviewId") interviewId:string,@Body(new ZodBodyPipe(C.operations.convertQuickInterviewToBatch.in)) body:{interviewId:string;expectedVersion:number;name:string;tags:string[];topic:string}) {
    assertPrincipal(principal); try{return await convertQuick(this.deps(),{orgId:toOrgId(principal.orgId),actorId:principal.userId,interviewId,expectedVersion:body.expectedVersion,name:body.name,tags:body.tags,topic:body.topic});}catch(e){return this.translate(e);}
  }

  private translate(error:unknown):never {
    if(error instanceof DigitalInterviewWorkflowError) {
      if(error.code === "NO_INTERVIEW_ACCESS") throw new NotFoundException();
      if(error.code === "DEPENDENCY_UNAVAILABLE" || error.code === "AI_GENERATION_UNAVAILABLE") throw new ServiceUnavailableException({reasonCode:reportRejectionReason(error) ?? error.code});
      if(error.code === "DIGITAL_INTERVIEW_INPUT_INVALID" || error.code === "DIGITAL_INTERVIEW_REPORT_TOO_LARGE")
        throw new BadRequestException({reasonCode:error.code});
      throw new ConflictException({reasonCode:error.code});
    }
    if(error instanceof NoInterviewAccessError) throw new NotFoundException();
    if(error instanceof DigitalInterviewConcurrentModificationError) throw new ConflictException({reasonCode:"CONCURRENT_MODIFICATION"});
    if(error instanceof DigitalInterviewDependencyUnavailableError) throw new ServiceUnavailableException({reasonCode:"DEPENDENCY_UNAVAILABLE"});
    if(error instanceof DigitalInterviewPermissionRevokedMidwayError) throw new ConflictException({reasonCode:"PERMISSION_REVOKED_MIDWAY"});
    throw error;
  }

  @Get("/experts")
  async experts(
    @CurrentPrincipal() principal: Principal,
    @Query("domain") domain?: string,
  ) {
    assertPrincipal(principal);
    const parsed = C.operations.listDigitalExperts.in.safeParse({
      ...(domain === undefined || domain === "" ? {} : { domain }),
    });
    if (!parsed.success) throw new BadRequestException();
    return listDigitalExperts(this.repo, {
      orgId: principal.orgId,
      viewerUserId: principal.userId,
      ...parsed.data,
    });
  }

  @Get()
  async history(
    @CurrentPrincipal() principal: Principal,
    @Query("status") status?: string,
  ) {
    assertPrincipal(principal);
    const parsed = C.operations.listDigitalInterviews.in.safeParse({
      ...(status === undefined || status === "" ? {} : { status }),
    });
    if (!parsed.success) throw new BadRequestException();
    return listDigitalInterviews({ repo: this.repo, scope: this.scope, decisions: this.decisions }, {
      orgId: principal.orgId,
      viewerUserId: principal.userId,
      ...(parsed.data.status === undefined ? {} : {
        status: parsed.data.status as DigitalInterviewStatusName,
      }),
    });
  }

  @Get("/:interviewId")
  async getWorkflow(
    @CurrentPrincipal() principal: Principal,
    @Param("interviewId") interviewId: string,
  ) {
    assertPrincipal(principal);
    const input = this.parse(C.operations.getDigitalInterview.in, { interviewId });
    try {
      return C.operations.getDigitalInterview.out.parse(
        await this.workflow.get({ orgId: toOrgId(principal.orgId), actorId: principal.userId, ...input }),
      );
    } catch (error) {
      return this.translate(error);
    }
  }
}
