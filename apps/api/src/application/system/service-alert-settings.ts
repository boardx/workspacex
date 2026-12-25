import type { systemUptime } from "@repo/contracts";

export const SERVICE_ALERT_SETTINGS = Symbol("ServiceAlertSettings");

export type ServiceAlertSettings = ReturnType<typeof systemUptime.operations.getServiceAlertSettings.out.parse>;

export interface ServiceAlertSettingsPort {
  get(): Promise<ServiceAlertSettings>;
  set(recipients: readonly string[]): Promise<ServiceAlertSettings>;
}
