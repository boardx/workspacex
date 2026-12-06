import { Body, Controller, Get, Header, HttpException, Inject, Param, Post, Query } from "@nestjs/common";
import { operations, type ReleaseErrorCode } from "@repo/contracts/consulting-release";
import { CONSULTING_RELEASE, type ConsultingRelease } from "../../application/workflow/consulting-release";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

function fail(reasonCode: ReleaseErrorCode): never {
  throw new HttpException({ reasonCode }, reasonCode === "release_invalid" ? 400 :
    reasonCode === "release_not_found" ? 404 : reasonCode === "release_forbidden" ? 403 : 409);
}

@Controller()
export class ConsultingReleaseController {
  constructor(@Inject(CONSULTING_RELEASE) private readonly release: ConsultingRelease) {}

  @Get(operations.overview.path)
  @Header("Cache-Control", "private, no-store")
  async overview(@CurrentPrincipal() actor: Principal, @Param("projectId") projectId: string, @Query("batchId") batchId?: string) {
    assertPrincipal(actor);
    const input = operations.overview.in.safeParse({ projectId, batchId });
    if (!input.success) fail("release_invalid");
    const view = await this.release.overview({ ...input.data, ...actor });
    if (!view) fail("release_not_found");
    return operations.overview.out.parse(view);
  }

  @Post(operations.open.path)
  async open(@CurrentPrincipal() actor: Principal, @Param() params: unknown, @Body() body: unknown) {
    assertPrincipal(actor);
    const scope = operations.open.params.safeParse(params);
    const input = operations.open.in.safeParse(body);
    if (!scope.success || !input.success) fail("release_invalid");
    const packet = await this.release.open({ ...scope.data, ...actor }, input.data);
    if (typeof packet === "string") fail(packet);
    return operations.open.out.parse(packet);
  }

  @Post(operations.followthrough.path)
  async followthrough(@CurrentPrincipal() actor: Principal, @Param() params: unknown, @Body() body: unknown) {
    assertPrincipal(actor);
    const scope = operations.followthrough.params.safeParse(params);
    const input = operations.followthrough.in.safeParse(body);
    if (!scope.success || !input.success) fail("release_invalid");
    const event = await this.release.followthrough({ ...scope.data, ...actor }, input.data);
    if (typeof event === "string") fail(event);
    return operations.followthrough.out.parse(event);
  }

  @Post(operations.sign.path)
  async sign(@CurrentPrincipal() actor: Principal, @Param() params: unknown, @Body() body: unknown) {
    assertPrincipal(actor);
    const scope = operations.sign.params.safeParse(params);
    const input = operations.sign.in.safeParse(body);
    if (!scope.success || !input.success) fail("release_invalid");
    const signed = await this.release.sign({ ...scope.data, ...actor }, input.data);
    if (typeof signed === "string") fail(signed);
    return operations.sign.out.parse(signed);
  }
}
