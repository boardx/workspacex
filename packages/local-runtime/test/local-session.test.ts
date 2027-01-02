import { afterEach, describe, expect, it, vi } from "vitest";
import { signInLocal } from "../src/local-session";

const api = "http://127.0.0.1:3200";
const login = { email: "me@local.workspacex", password: "test-password" };
const session = { sessionToken: "test-session", userId: "local-user", orgs: ["team-org", "personal-org"], expiresAt: "2026-12-10T00:00:00Z" };

afterEach(() => vi.unstubAllGlobals());

describe("desktop local session bootstrap", () => {
  it("keeps the standard local workspace org active by default without a redundant switch (D-PB-01 Option A)", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(session))
      .mockResolvedValueOnce(Response.json({ org: { id: "personal-org" } }));
    vi.stubGlobal("fetch", fetcher);

    await expect(signInLocal(api, login)).resolves.toEqual(session);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("supports switching explicitly to personal-local sandbox when targetOrg is personal-local", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(session))
      .mockResolvedValueOnce(Response.json({ org: { id: "personal-org" } }))
      .mockResolvedValueOnce(Response.json({ org: { id: "personal-org" } }));
    vi.stubGlobal("fetch", fetcher);

    await expect(signInLocal(api, login, { targetOrg: "personal-local" })).resolves.toEqual({
      ...session,
      orgs: ["personal-org", "team-org"],
    });
    expect(fetcher).toHaveBeenNthCalledWith(3, `${api}/auth/switch-org`,
      expect.objectContaining({ method: "POST", body: JSON.stringify({ toOrgId: "personal-org" }) }));
  });

  it("never emits a handoff after a rejected switch", async () => {
    const personalFirst = { ...session, orgs: ["personal-org", "team-org"] };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(personalFirst))
      .mockResolvedValueOnce(Response.json({ org: { id: "personal-org" } }))
      .mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);

    await expect(signInLocal(api, login)).rejects.toThrow("local organization switch failed: HTTP 503");
  });
});
