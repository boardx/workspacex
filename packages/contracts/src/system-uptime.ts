/**
 * Contract bundle `system-uptime` — #3 API contract (**single source of truth**), issue #2645.
 *
 * ## What this is
 *
 * Service outage duration and availability visualization for the ops status screen: a background
 * periodic worker pings a probe target (defaulting to the Dev app; see `DEV_APP_UPTIME_URL` in
 * `apps/api/src/infrastructure/system/service-uptime-config.ts`) and persists results. This
 * read-only endpoint folds recent probes into red/green bar buckets + exact availability percentage
 * for the frontend.
 *
 * ## Why raw uptime is restricted to platform operators (`PlatformOperatorGuard`), not org admins
 *
 * Same reason as `system-error-logs.ts`: this is infrastructure self-observability with no `org_id`
 * and belongs to no tenant. Exposing it by org role would leak deployment-wide outage status to an
 * individual organization's admin.
 */
import { z } from "zod";

/** Single probe result — the finest-grained raw record. */
export const UptimeCheckSegment = z
  .object({
    checkedAt: z.string(),
    isUp: z.boolean(),
  })
  .strict();
export type UptimeCheckSegment = z.infer<typeof UptimeCheckSegment>;

/**
 * One cell of the red/green bar = a fixed-duration bucket (2026-09-14: after extending the window
 * to 24 hours, 1,440 individual probes cannot be rendered one-per-cell or pinpoint when an outage
 * occurred). Buckets divide the window evenly; `status`:
 * - `up`: all probes in the bucket succeeded;
 * - `down`: at least one outage in the bucket (any single failure marks the bucket down, no majority
 *   voting — ops needs to know whether an incident occurred, not an average);
 * - `no_data`: no probes recorded in the bucket (worker had not run yet or API itself was down — a
 *   signal in its own right, rendered gray rather than masquerading as green).
 */
export const UptimeBucket = z
  .object({
    from: z.string(),
    to: z.string(),
    checks: z.number().int().min(0),
    downChecks: z.number().int().min(0),
    status: z.enum(["up", "down", "no_data"]),
  })
  .strict();
export type UptimeBucket = z.infer<typeof UptimeBucket>;

export const SystemUptimeError = z.enum(["NOT_PLATFORM_SUPERUSER"]);
export type SystemUptimeError = z.infer<typeof SystemUptimeError>;

/** Authenticated, deployment-wide summary. Never return probe URLs, errors or alert configuration. */
export const ServiceComponent = z.enum(["web", "api", "agent"]);
export const ServiceStatus = z.object({
  generatedAt: z.string().datetime(),
  services: z.array(z.object({
    id: ServiceComponent,
    status: z.enum(["up", "degraded", "down", "unknown"]),
    checkedAt: z.string().datetime().nullable(),
    latencyMs: z.number().nonnegative().nullable(),
    availability: z.number().min(0).max(100).nullable(),
    // UTC calendar days in ascending order, including today. No checks means no data.
    days: z.array(z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      checks: z.number().int().nonnegative(),
      downChecks: z.number().int().nonnegative(),
    }).strict()).length(30),
  }).strict()),
  incidents: z.array(z.object({
    service: ServiceComponent,
    startedAt: z.string().datetime(),
    resolvedAt: z.string().datetime().nullable(),
  }).strict()),
}).strict();
export type ServiceStatus = z.infer<typeof ServiceStatus>;

const AlertRecipients = z.array(z.string().trim().max(254).email().toLowerCase()).max(10);
const ServiceAlertSettings = z.object({
  recipients: AlertRecipients,
  mailConfigured: z.boolean(),
  monitoringConfigured: z.boolean(),
  pendingRetries: z.number().int().nonnegative(),
  lastObservedAt: z.string().datetime().nullable(),
}).strict();

export const operations = {
  getServiceAlertSettings: {
    method: "GET",
    path: "/system/service-alerts",
    in: z.object({}).strict(),
    out: ServiceAlertSettings,
    err: ["NOT_PLATFORM_SUPERUSER"] as const,
  },
  setServiceAlertSettings: {
    method: "PUT",
    path: "/system/service-alerts",
    in: z.object({ recipients: AlertRecipients }).strict(),
    out: ServiceAlertSettings,
    err: ["NOT_PLATFORM_SUPERUSER"] as const,
  },
  getServiceStatus: {
    method: "GET",
    path: "/system/service-status",
    in: z.object({}).strict(),
    out: ServiceStatus,
    err: [] as const,
  },
  /**
   * Platform-operator-only: folds probes from the last `windowHours` (currently fixed at 24) into
   * `buckets` (evenly sized `bucketMinutes` cells for the red/green/gray bar) + exact availability
   * percentage over the window. `target` is the actual probed URL (see `service-uptime-config.ts`:
   * explicit `DEV_APP_UPTIME_URL`, falling back to `APP_PUBLIC_URL`), or `null` when
   * `configured: false`.
   *
   * `configured: false` iff neither `DEV_APP_UPTIME_URL` nor `APP_PUBLIC_URL` is configured — the
   * frontend renders "probe target not configured" instead of showing an empty bar as 100% or 0%
   * available. `availabilityPercent` is `null` when `totalChecks === 0` (e.g., briefly after worker
   * startup before the first probe finishes), never fabricating a number.
   */
  getServiceUptimeStatus: {
    method: "GET",
    path: "/system/uptime",
    in: z.object({}).strict(),
    out: z
      .object({
        service: z.string(),
        configured: z.boolean(),
        target: z.string().nullable(),
        windowHours: z.number().int().positive(),
        bucketMinutes: z.number().int().positive(),
        buckets: z.array(UptimeBucket),
        totalChecks: z.number().int().min(0),
        upChecks: z.number().int().min(0),
        availabilityPercent: z.number().min(0).max(100).nullable(),
      })
      .strict(),
    err: ["NOT_PLATFORM_SUPERUSER"] as const,
  },
} as const;
