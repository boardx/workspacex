import { Body, Controller, HttpCode, Inject, NotFoundException, Param, Post } from "@nestjs/common";
import { inspect } from "@repo/contracts/process-input-inspection";
import { PROCESS_INPUT_INSPECTOR, type ProcessInputInspector } from "../../application/work-content/process-input-inspection-port";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

@Controller()
export class ProcessInputInspectionController {
  constructor(@Inject(PROCESS_INPUT_INSPECTOR) private readonly inspector: ProcessInputInspector) {}

  @Post(inspect.path)
  @HttpCode(200)
  async inspect(@CurrentPrincipal() principal: Principal, @Param("projectId") projectId: string, @Body() input: unknown) {
    assertPrincipal(principal);
    try {
      return inspect.out.parse(await this.inspector.inspect(principal.orgId, principal.userId, input, projectId));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "PROCESS_INPUT_UNAVAILABLE") {
        throw new NotFoundException();
      }
      throw error;
    }
  }
}
