import { afterEach, describe, expect, it, vi } from "vitest";
import { signInLocal } from "../src/local-session";

const api = "http://127.0.0.1:3200";
const login = { email: "me@local.workspacex", password: "test-password" };
const session = { sessionToken: "test-session", userId: "local-user", orgs: ["team-org", "personal-org"], expiresAt: "2026-12-10T00:00:00Z" };

afterEach(() => vi.unstubAllGlobals());

describe("desktop local session bootstrap", () => {
  it("switches the authenticated session and puts the same personal workspace first in the handoff", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(session))
      .mockResolvedValueOnce(Response.json({ org: { id: "personal-org" } }))
      .mockResolvedValueOnce(Response.json({ org: { id: "personal-org" } }));
    vi.stubGlobal("fetch", fetcher);

    await expect(signInLocal(api, login)).resolves.toEqual({ ...session, orgs: ["personal-org", "team-org"] });
    expect(fetcher).toHaveBeenNthCalledWith(2, `${api}/identity/local-org`,
      expect.objectContaining({ headers: { authorization: "Bearer test-session" } }));
    expect(fetcher).toHaveBeenNthCalledWith(3, `${api}/auth/switch-org`,
      expect.objectContaining({ method: "POST", body: JSON.stringify({ toOrgId: "personal-org" }) }));
  });

  it("keeps an already active local session without sending a redundant switch", async () => {
    const active = { ...session, orgs: ["personal-org", "team-org"] };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(active))
      .mockResolvedValueOnce(Response.json({ org: { id: "personal-org" } }));
    vi.stubGlobal("fetch", fetcher);

    await expect(signInLocal(api, login)).resolves.toEqual(active);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("never emits a handoff after a rejected switch", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(session))
      .mockResolvedValueOnce(Response.json({ org: { id: "personal-org" } }))
      .mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);

    await expect(signInLocal(api, login)).rejects.toThrow("local organization switch failed: HTTP 503");
  });
});
