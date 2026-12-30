import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveLocalConfig, webEnv } from "../src/config";
import { MIN_FREE_DISK_GB, MIN_WARM_FREE_DISK_GB, requiredFreeDiskGb, runDoctor } from "../src/doctor";
import { signInLocal } from "../src/local-session";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const dirs: string[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "wsx-pb06-"));
  dirs.push(d);
  return d;
}

describe("PB06 strict offline local-runtime safeguards", () => {
  it("disables CopilotKit and Next.js telemetry and enables strict offline in webEnv", () => {
    const cfg = resolveLocalConfig({ repoRoot: REPO_ROOT, dataDir: join(tmp(), "data") });
    const env = webEnv(cfg, {});
    expect(env.NEXT_TELEMETRY_DISABLED).toBe("1");
    expect(env.COPILOTKIT_TELEMETRY_DISABLED).toBe("1");
    expect(env.WORKSPACEX_STRICT_OFFLINE).toBe("1");
  });

  it("lands desktop local sign-in in the standard local workspace org by default (D-PB-01 Option A)", async () => {
    const api = "http://127.0.0.1:3200";
    const login = { email: "me@local.workspacex", password: "pw" };
    // Even if login initially puts personal-local first, default signInLocal switches to standard workspace org.
    const initial = {
      sessionToken: "tok-1",
      userId: "u-local",
      orgs: ["org-local-u", "org-workspace"],
      expiresAt: "2027-01-01T00:00:00.000Z",
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json({ org: { id: "org-local-u" } }))
      .mockResolvedValueOnce(Response.json({ org: { id: "org-workspace" } }));
    vi.stubGlobal("fetch", fetcher);

    const out = await signInLocal(api, login);
    expect(out).toEqual({
      ...initial,
      orgs: ["org-workspace", "org-local-u"],
    });
    expect(fetcher).toHaveBeenNthCalledWith(
      3,
      `${api}/auth/switch-org`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ toOrgId: "org-workspace" }),
      }),
    );
  });

  it("requires 12 GiB only on cold install and lowers threshold to 1 GiB when pgdata already exists", () => {
    const coldDir = join(tmp(), "cold");
    expect(requiredFreeDiskGb(coldDir)).toBe(MIN_FREE_DISK_GB);
    expect(MIN_FREE_DISK_GB).toBe(12);

    const warmDir = join(tmp(), "warm");
    mkdirSync(join(warmDir, "pgdata"), { recursive: true });
    expect(requiredFreeDiskGb(warmDir)).toBe(MIN_WARM_FREE_DISK_GB);
    expect(MIN_WARM_FREE_DISK_GB).toBe(1);

    const warmReport = runDoctor({
      repoRoot: REPO_ROOT,
      dataDir: warmDir,
      freeDiskGbOverride: 3.5,
    });
    expect(warmReport.ok).toBe(warmReport.memoryGb >= 8);
    expect(warmReport.findings.some((f) => f.includes("磁盘空闲"))).toBe(false);

    const coldReport = runDoctor({
      repoRoot: REPO_ROOT,
      dataDir: coldDir,
      freeDiskGbOverride: 3.5,
    });
    expect(coldReport.ok).toBe(false);
    expect(coldReport.findings.some((f) => f.includes("磁盘空闲 3.5 GB 低于最低要求 12 GB"))).toBe(true);
  });
});
