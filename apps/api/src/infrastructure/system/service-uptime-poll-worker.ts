/** Probe configured components every minute, independently of whether anyone has
 * the status page open. A pending probe or notification only holds its own slot. */
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { LOGGER_PORT, type LoggerPort } from "../../application/ports/logger.port";
import { recordServiceUptimeCheck } from "../../application/system/record-service-uptime-check";
import {
  SERVICE_STATUS_OBSERVER, SERVICE_STATUS_TARGETS, SERVICE_UPTIME_PROBE, SERVICE_UPTIME_REPOSITORY,
  type ServiceStatusObserver, type ServiceStatusTarget, type ServiceUptimeProbe, type ServiceUptimeRepository,
} from "../../application/system/uptime-ports";
import { SERVICE_UPTIME_CONFIG, type ServiceUptimeConfig } from "./service-uptime-config";

export const SERVICE_UPTIME_POLL_INTERVAL_MS = 60 * 1000;

@Injectable()
export class ServiceUptimePollWorker implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly running = new Set<ServiceStatusTarget["id"]>();
  private callCount = 0;

  constructor(
    @Inject(SERVICE_UPTIME_CONFIG) private readonly config: ServiceUptimeConfig,
    @Inject(SERVICE_UPTIME_PROBE) private readonly probe: ServiceUptimeProbe,
    @Inject(SERVICE_UPTIME_REPOSITORY) private readonly repo: ServiceUptimeRepository,
    @Inject(LOGGER_PORT) private readonly logger: LoggerPort,
    @Inject(SERVICE_STATUS_TARGETS) private readonly targets: readonly ServiceStatusTarget[],
    @Inject(SERVICE_STATUS_OBSERVER) private readonly observer: ServiceStatusObserver,
  ) {}

  onModuleInit(): void {
    if (this.timer || this.targets.length === 0) return;
    this.timer = setInterval(() => void this.runOnce(), SERVICE_UPTIME_POLL_INTERVAL_MS);
    this.timer.unref();
    void this.runOnce();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async runOnce(): Promise<void> {
    await Promise.all(this.targets.map((target) => this.poll(target)));
  }

  private async poll(target: ServiceStatusTarget): Promise<void> {
    if (this.running.has(target.id)) return;
    this.running.add(target.id);
    try {
      const result = await recordServiceUptimeCheck(
        { probe: this.probe, repo: this.repo, logger: this.logger, now: () => new Date() },
        { ...target, timeoutMs: this.config.timeoutMs, callCount: ++this.callCount },
      );
      await this.observer.observe({ service: target.id, ...result });
    } catch (err) {
      this.logger.error("service uptime poll failed", { traceId: "service-uptime-poll-worker", service: target.id, err });
    } finally {
      this.running.delete(target.id);
    }
  }
}
