// @vitest-environment jsdom
import { createHash, webcrypto } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { listenForAidtOrgMembers } from "@/features/aidt/lib/aidt-org-members";

const member = {
  userId: "u-1", displayName: "陈一", email: "chen@example.org", status: "active",
  orgRole: "admin", teamId: "team-a", joinedAt: "2026-12-01T00:00:00Z",
};
const request = { type: "wsx:aidt-org-members" };
const actorRequest = { type: "wsx:aidt-local-actor", orgId: "org-a" };
const keyFor = (orgId: string, userId: string) =>
  createHash("sha256").update(JSON.stringify([orgId, userId])).digest("hex");
const fetchMock = vi.fn<typeof fetch>();
let dispose: () => void;

function setup(orgId = "org-a", token = "host-session", orgName = "设计团队", userId = member.userId) {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("crypto", webcrypto);
  const frame = document.body.appendChild(document.createElement("iframe"));
  dispose = listenForAidtOrgMembers(frame, orgId, token, orgName, { userId, name: member.displayName });
  return (options: MessageEventInit = {}) => {
    const port = { postMessage: vi.fn(), close: vi.fn() };
    window.dispatchEvent(new MessageEvent("message", {
      source: frame.contentWindow, origin: location.origin, data: request,
      ports: [port as unknown as MessagePort], ...options,
    }));
    return port;
  };
}

afterEach(() => {
  dispose();
  document.body.replaceChildren();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

it("ignores other origins, other windows, unrelated messages and requests without a transferred port", () => {
  const post = setup();
  post({ origin: "https://foreign.example" });
  post({ source: window });
  post({ source: null });
  post({ data: { type: "wsx:aidt-group" } });
  post({ ports: [] });
  expect(post({ origin: "https://foreign.example", data: actorRequest }).postMessage).not.toHaveBeenCalled();
  expect(post({ source: window, data: actorRequest }).postMessage).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("returns the host's organization-scoped local actor without requesting the online roster", async () => {
  const post = setup();
  const port = post({ data: { ...actorRequest, userId: "another-user", name: "假名", key: "ignore" } });
  await vi.waitFor(() => expect(port.close).toHaveBeenCalledOnce());
  expect(port.postMessage.mock.calls).toEqual([[{
    orgId: "org-a", key: keyFor("org-a", member.userId), name: member.displayName,
  }]]);
  dispose();
  const other = setup("org-b")({ data: { ...actorRequest, orgId: "org-b" } });
  await vi.waitFor(() => expect(other.close).toHaveBeenCalledOnce());
  expect(other.postMessage.mock.calls).toEqual([[{
    orgId: "org-b", key: keyFor("org-b", member.userId), name: member.displayName,
  }]]);
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each(["", " u-1", "guest-local-user", "local-guest-user"])("rejects invalid host account %s", userId => {
  const port = setup("org-a", "host-session", "设计团队", userId)({ data: actorRequest });
  expect(port.postMessage.mock.calls).toEqual([[{ error: true }]]);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("rejects a stale or missing requested organization and drops an in-flight actor on account switch", async () => {
  const post = setup();
  for (const orgId of [undefined, "org-b", ""]) {
    expect(post({ data: { ...actorRequest, orgId } }).postMessage.mock.calls).toEqual([[{ error: true }]]);
  }
  const port = post({ data: actorRequest });
  dispose();
  const next = setup("org-a", "other-token", "设计团队", "u-2")({ data: actorRequest });
  await vi.waitFor(() => expect(next.close).toHaveBeenCalledOnce());
  expect(next.postMessage.mock.calls).toEqual([[{
    orgId: "org-a", key: keyFor("org-a", "u-2"), name: member.displayName,
  }]]);
  expect(port.close).toHaveBeenCalledOnce();
  expect(port.postMessage).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("uses only the host organization and credential and returns active members once per user ID", async () => {
  const post = setup();
  fetchMock.mockResolvedValueOnce(Response.json({ members: [
    member, { ...member, email: "duplicate@example.org" },
    { ...member, userId: "u-2", email: "" }, { ...member, userId: "u-4", email: "" },
    { ...member, userId: "u-3", status: "suspended" },
  ] }));
  const port = post({ data: { ...request, orgId: "other", orgName: "other", sessionToken: "other" } });
  await vi.waitFor(() => expect(port.close).toHaveBeenCalledOnce());
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/organizations\/org-a\/members$/), expect.objectContaining({
    method: "GET", headers: expect.objectContaining({ Authorization: "Bearer host-session" }),
    signal: expect.any(AbortSignal),
  }));
  expect(port.postMessage.mock.calls).toEqual([[{
    orgName: "设计团队", members: [
      { userId: keyFor("org-a", "u-1"), displayName: "陈一", email: "chen@example.org" },
      { userId: keyFor("org-a", "u-2"), displayName: "陈一", email: "" },
      { userId: keyFor("org-a", "u-4"), displayName: "陈一", email: "" },
    ],
  }]]);
});

it.each([
  ["", "host-session"], ["..", "host-session"], ["guest-local-org", "host-session"], ["org-a", " "],
  ["org-a", "guest-local-offline"], ["org-a", "preview-token"], ["org-a", "local-token"],
])("fails closed without a signed-in host scope (%s, %s)", (orgId, token) => {
  const post = setup(orgId, token);
  const port = post();
  expect(post({ data: actorRequest }).postMessage.mock.calls).toEqual([[{ error: true }]]);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(port.postMessage.mock.calls).toEqual([[{ error: true }]]);
  expect(port.close).toHaveBeenCalledOnce();
});

it.each([
  ["forbidden", 403, { reasonCode: "NO_ORG_MEMBERSHIP" }],
  ["invalid roster", 200, { members: [member, { ...member, email: null }] }],
  ["local fallback", 200, { members: [{ ...member, userId: "local-guest-user" }] }],
] as const)("does not disclose any data for %s", async (_, status, data) => {
  const post = setup();
  fetchMock.mockResolvedValueOnce(Response.json(data, { status }));
  const port = post();
  await vi.waitFor(() => expect(port.close).toHaveBeenCalledOnce());
  expect(port.postMessage.mock.calls).toEqual([[{ error: true }]]);
});

it("aborts on switch and never replies from a disposed scope even when fetch ignores abort", async () => {
  const previous = setup();
  let resolve!: (response: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>(done => { resolve = done; }));
  const pending = previous();
  dispose();
  expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(pending.close).toHaveBeenCalledOnce();
  const current = setup("org-b", "new-session", "第二团队");
  previous();
  resolve(Response.json({ members: [member] }));
  fetchMock.mockResolvedValueOnce(Response.json({ members: [] }));
  const next = current();
  await vi.waitFor(() => expect(next.close).toHaveBeenCalledOnce());
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1]?.[0]).toMatch(/\/organizations\/org-b\/members$/);
  expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({ Authorization: "Bearer new-session" });
  expect(next.postMessage.mock.calls).toEqual([[{ orgName: "第二团队", members: [] }]]);
  expect(pending.postMessage).not.toHaveBeenCalled();
  expect(pending.close).toHaveBeenCalledOnce();
});
