import { Body, Controller, Get, Header, HttpException, Inject, Param, Post, Query } from "@nestjs/common";
import { operations } from "@repo/contracts/consulting-pilot";
import { CONSULTING_PILOT_EVENTS, type ConsultingPilotEvents } from "../../application/workflow/consulting-pilot-events";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

@Controller()
export class ConsultingPilotController {
  constructor(@Inject(CONSULTING_PILOT_EVENTS) private readonly events: ConsultingPilotEvents) {}

  @Get(operations.ledger.path)
  @Header("Cache-Control", "private, no-store")
  async ledger(@CurrentPrincipal() principal: Principal, @Param("projectId") projectId: string, @Query("batchId") batchId?: string) {
    assertPrincipal(principal);
    const input = operations.ledger.in.safeParse({ projectId, batchId });
    if (!input.success) throw new HttpException({ reasonCode: "pilot_input_invalid" }, 400);
    const ledger = await this.events.read({ ...input.data, ...principal });
    if (!ledger) throw new HttpException({ reasonCode: "pilot_not_found" }, 404);
    return operations.ledger.out.parse(ledger);
  }

  @Post(operations.recordEvent.path)
  async record(@CurrentPrincipal() principal: Principal, @Param() params: unknown, @Body() body: unknown) {
    assertPrincipal(principal);
    const scope = operations.recordEvent.params.safeParse(params);
    const command = operations.recordEvent.in.safeParse(body);
    if (!scope.success || !command.success) throw new HttpException({ reasonCode: "pilot_input_invalid" }, 400);
    const result = await this.events.record({ ...scope.data, ...principal }, command.data);
    if (typeof result === "string") {
      throw new HttpException({ reasonCode: `pilot_${result}` }, result === "not_found" ? 404 : result === "not_reviewer" ? 403 : 409);
    }
    return operations.recordEvent.out.parse(result);
  }
}
