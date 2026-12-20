import { Body, ConflictException, Controller, Get, Header, Inject, NotFoundException, Param, Put } from "@nestjs/common";
import { interview } from "@repo/contracts";
import { DECISION_ID_FACTORY, type DecisionIdFactory } from "../../application/identity/ports";
import {
  DIGITAL_INTERVIEW_STUDIO, discloseStudio, type DigitalInterviewStudioStore, type StudioSave,
} from "../../application/interview/digital-interview-studio";
import { DigitalInterviewConcurrentModificationError, NoInterviewAccessError } from "../../application/interview/errors";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

@Controller()
export class DigitalInterviewStudioController {
  constructor(
    @Inject(DIGITAL_INTERVIEW_STUDIO) private readonly store: DigitalInterviewStudioStore,
    @Inject(DECISION_ID_FACTORY) private readonly decisions: DecisionIdFactory,
  ) {}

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
