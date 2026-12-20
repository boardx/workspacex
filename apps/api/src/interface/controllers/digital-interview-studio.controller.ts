import {
  Body, ConflictException, Controller, Get, Header, HttpCode, Inject, NotFoundException,
  Param, Post, Put, Res, ServiceUnavailableException,
} from "@nestjs/common";
import type { Response } from "express";
import { interview } from "@repo/contracts";
import { DECISION_ID_FACTORY, type DecisionIdFactory } from "../../application/identity/ports";
import {
  DIGITAL_INTERVIEW_STUDIO, discloseStudio, type DigitalInterviewStudioStore, type StudioSave,
} from "../../application/interview/digital-interview-studio";
import { DigitalInterviewConcurrentModificationError, NoInterviewAccessError } from "../../application/interview/errors";
import {
  INTERVIEW_NAME_SUGGESTER, type InterviewNameSuggester, type SuggestNamesInput,
} from "../../application/interview/suggest-interview-names";
import { DigitalInterviewWorkflowError } from "../../application/interview/workflow/digital-interview-runtime.port";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

@Controller()
export class DigitalInterviewStudioController {
  constructor(
    @Inject(DIGITAL_INTERVIEW_STUDIO) private readonly store: DigitalInterviewStudioStore,
    @Inject(DECISION_ID_FACTORY) private readonly decisions: DecisionIdFactory,
    @Inject(INTERVIEW_NAME_SUGGESTER) private readonly names: InterviewNameSuggester,
  ) {}

  @Post(interview.operations.suggestInterviewNames.path)
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async suggestNames(
    @CurrentPrincipal() actor: Principal,
    @Body(new ZodBodyPipe(interview.operations.suggestInterviewNames.in)) input: SuggestNamesInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    assertPrincipal(actor);
    const disconnect = new AbortController();
    const cancel = () => disconnect.abort();
    response.once("close", cancel);
    try {
      return await this.names.suggest(actor, input, disconnect.signal);
    } catch (error) {
      if (error instanceof DigitalInterviewWorkflowError && error.code === "AI_GENERATION_UNAVAILABLE") {
        throw new ServiceUnavailableException({ reasonCode: error.code });
      }
      this.fail(error);
    } finally {
      response.off("close", cancel);
    }
  }

  @Get(interview.operations.listDigitalInterviewStudios.path)
  @Header("Cache-Control", "private, no-store")
  async list(@CurrentPrincipal() actor: Principal) {
    assertPrincipal(actor);
    try {
      const rows = await this.store.list(actor);
      return { items: rows.map(row => discloseStudio(actor, this.decisions, row)) };
    } catch (error) { this.fail(error); }
  }

  @Get(interview.operations.getDigitalInterviewStudio.path)
  @Header("Cache-Control", "private, no-store")
  async get(@CurrentPrincipal() actor: Principal, @Param("interviewId") id: string) {
    assertPrincipal(actor);
    try {
      return discloseStudio(actor, this.decisions, await this.store.get(actor, id), id);
    } catch (error) { this.fail(error); }
  }

  @Put(interview.operations.saveDigitalInterviewStudio.path)
  @Header("Cache-Control", "private, no-store")
  async save(
    @CurrentPrincipal() actor: Principal,
    @Param("interviewId") id: string,
    @Body(new ZodBodyPipe(interview.SaveDigitalInterviewStudio)) input: StudioSave,
  ) {
    assertPrincipal(actor);
    try {
      return discloseStudio(actor, this.decisions, await this.store.save(actor, id, input), id);
    } catch (error) { this.fail(error); }
  }

  private fail(error: unknown): never {
    if (error instanceof NoInterviewAccessError) throw new NotFoundException();
    if (error instanceof DigitalInterviewConcurrentModificationError) {
      throw new ConflictException({ reasonCode: error.code });
    }
    throw error;
  }
}
