/**
 * `GET /system/uptime` —— 运营状态屏的红绿 bar + 可用性百分比。见契约
 * `systemUptime.operations.getServiceUptimeStatus` 头注、用例
 * `application/system/get-service-uptime-status.ts`。
 */
import { Controller, Get, Header, Inject, UseGuards } from "@nestjs/common";
import { systemUptime as C } from "@repo/contracts";
import { getServiceStatus, serviceStatusExpiresAt } from "../../application/system/get-service-status";
import { getServiceUptimeStatus } from "../../application/system/get-service-uptime-status";
import {
  SERVICE_STATUS_TARGETS, SERVICE_UPTIME_REPOSITORY, SERVICE_UPTIME_TARGET,
  type ServiceStatusTarget, type ServiceUptimeRepository, type ServiceUptimeTarget,
} from "../../application/system/uptime-ports";
import { assertPrincipal, type Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { PlatformOperatorGuard } from "../guards/platform-operator.guard";

export type GetServiceUptimeStatusOut = ReturnType<typeof C.operations.getServiceUptimeStatus.out.parse>;

@Controller()
export class SystemUptimeController {
  private cached?: { value: C.ServiceStatus; expires: number };
  private pending?: Promise<C.ServiceStatus>;

  constructor(
    @Inject(SERVICE_UPTIME_REPOSITORY) private readonly repo: ServiceUptimeRepository,
    @Inject(SERVICE_UPTIME_TARGET) private readonly target: ServiceUptimeTarget,
    @Inject(SERVICE_STATUS_TARGETS) private readonly targets: readonly ServiceStatusTarget[],
  ) {}

  @Get(C.operations.getServiceStatus.path)
  @Header("Cache-Control", "private, no-store")
  async status(@CurrentPrincipal() actor: Principal): Promise<C.ServiceStatus> {
    assertPrincipal(actor);
    if (this.cached && this.cached.expires > Date.now()) return this.cached.value;
    // Share the deployment-wide summary in this process only. Failed reads can be retried.
    this.pending ??= getServiceStatus(this.repo, this.targets).then((summary) => {
      const value = C.operations.getServiceStatus.out.parse(summary);
      this.cached = { value, expires: serviceStatusExpiresAt(value) };
      return value;
    }).finally(() => { this.pending = undefined; });
    return this.pending;
  }

  @UseGuards(PlatformOperatorGuard)
  @Get("/system/uptime")
  async get(): Promise<GetServiceUptimeStatusOut> {
    const out = await getServiceUptimeStatus(this.repo, this.target.info());
    return { ...out, buckets: [...out.buckets] };
  }
}
