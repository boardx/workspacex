/** Deployment-owned endpoints only. Machine health endpoints must return their
 * positive health marker. A login redirect or HTML fallback is not a health check. */
import type { ServiceStatusTarget, ServiceUptimeProbe, ServiceUptimeProbeResult } from "../../application/system/uptime-ports";

export class HttpServiceUptimeProbe implements ServiceUptimeProbe {
  constructor(private readonly request: typeof fetch = fetch) {}

  async check(url: string, timeoutMs: number, id: ServiceStatusTarget["id"] = "web"): Promise<ServiceUptimeProbeResult> {
    const startedAt = Date.now();
    const result = (error: string | null) => ({ isUp: error === null, latencyMs: Date.now() - startedAt, error });
    try {
      const response = await this.request(url, {
        method: "GET",
        redirect: id === "web" ? "follow" : "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok || id === "web") {
        // Release the socket without buffering a whole page for a status-only probe.
        await response.body?.cancel().catch(() => {});
        return result(response.ok ? null : `http_${response.status}`);
      }
      const body: unknown = await response.json();
      const key = id === "api" ? "trustworthy" : "ok";
      return result(body && typeof body === "object" && (body as Record<string, unknown>)[key] === true
        ? null : "unhealthy");
    } catch (err) {
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) return result("timeout");
      return result(err instanceof SyntaxError ? "invalid_json" : "network");
    }
  }
}
