/**
 * 运营状态屏「服务中断时长与可用性可视化」的真实 API 薄封装（issue #2645，契约
 * `systemUptime.operations.getServiceUptimeStatus`）。
 *
 * 类型走 `z.infer`——不重新声明字段名（`lint-contract-source` 要求）。
 */
import { systemUptime } from "@repo/contracts";
import type { z } from "zod";
import { apiRequest } from "./api-client";

export type UptimeBucket = z.infer<typeof systemUptime.UptimeBucket>;
export type GetServiceUptimeStatusOut = z.infer<typeof systemUptime.operations.getServiceUptimeStatus.out>;

export async function getServiceUptimeStatus(): Promise<GetServiceUptimeStatusOut> {
  return apiRequest<GetServiceUptimeStatusOut>(systemUptime.operations.getServiceUptimeStatus.path);
}

export type ServiceStatus = z.infer<typeof systemUptime.operations.getServiceStatus.out>;

export async function getServiceStatus(signal?: AbortSignal): Promise<ServiceStatus> {
  const op = systemUptime.operations.getServiceStatus;
  return op.out.parse(await apiRequest(op.path, signal ? { signal } : {}));
}

export type AlertSettings = z.infer<typeof systemUptime.operations.getServiceAlertSettings.out>;

export async function getAlertSettings(): Promise<AlertSettings> {
  const op = systemUptime.operations.getServiceAlertSettings;
  return op.out.parse(await apiRequest(op.path));
}

export async function setAlertSettings(recipients: string[]): Promise<AlertSettings> {
  const op = systemUptime.operations.setServiceAlertSettings;
  const body = op.in.parse({ recipients });
  return op.out.parse(await apiRequest(op.path, { method: op.method, body }));
}
