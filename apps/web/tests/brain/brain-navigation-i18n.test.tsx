import * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { knowledgeGraph } from "@repo/contracts/chat-knowledge-graph";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
const activeOrganization = vi.hoisted(() => ({ id: "org" }));
vi.mock("@/components/session/session-provider", () => ({
 useSession: () => ({
  session: { currentOrgId: activeOrganization.id, userId: "me" },
  identity: { org: { id: activeOrganization.id, name: `Team ${activeOrganization.id}` } },
 }),
}));
vi.mock("@/components/brain/about-me", () => ({ AboutMe: () => null }));
vi.mock("@/components/brain/personal-memory", () => ({ PersonalMemory: () => null }));
vi.mock("@/components/brain/consolidation-history", () => ({ ConsolidationHistory: () => null }));
import { BrainScreen, BrainView } from "@/components/brain/brain-screen";
import { SessionMemory } from "@/components/brain/session-memory";
import { OrganizationMemory, OrganizationMemoryScreen } from "@/components/brain/organization-memory";
import { SharedLayers } from "@/components/brain/shared-layers";
const personal = knowledgeGraph.getPersonalKnowledge.out.parse({ scope: { kind: "personal", id: "me" }, revision: 0, claims: [], objects: [], edges: [], replaced: [] });
const threads = [{ threadId: "thread-original", projectId: "project-original", title: "原文 {title}", lastActivityAt: "2026-09-26T12:00:00Z", claims: 3, pending: 1, confirmed: 1, conflict: 1, objects: 2 }];
const overview = knowledgeGraph.getBrainOverview.out.parse({ threads, personalOrigins: [] });
function show(children: React.ReactNode) { return render(<I18nProvider initialLocale="en"><LanguageSwitcher />{children}</I18nProvider>); }
function locale(value: string) { fireEvent.change(screen.getByTestId("language-switcher"), { target: { value } }); }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
beforeEach(() => { activeOrganization.id = "org"; window.localStorage.clear(); window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "token"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("localizes live shell/tabs without re-reading or resetting the selected tab", async () => {
 const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).endsWith("/personal") ? json(personal) : json(overview)); vi.stubGlobal("fetch", fetcher);
 show(<BrainScreen />); await screen.findByTestId("brain-tabs");
 expect(screen.getByRole("heading", { name: "Brain" })).toBeTruthy();
 fireEvent.mouseDown(screen.getByTestId("brain-tab-sessions")); fireEvent.click(screen.getByTestId("brain-tab-sessions"));
 expect(screen.getByTestId("brain-sessions")).toContainHTML("原文 {title}");
 locale("zh-CN"); expect(screen.getByRole("heading", { name: "大脑" })).toBeTruthy();
 expect(screen.getByTestId("brain-tab-sessions")).toHaveAttribute("data-state", "active");
 locale("en"); expect(fetcher).toHaveBeenCalledTimes(2);
 expect(screen.getByTestId("brain-tab-sessions-count")).toHaveTextContent("1");
 expect(screen.getByTestId("brain-refresh")).toHaveTextContent("Refresh");
});
it("preserves original titles/links/counts and translates tri-state wrappers and dates", () => {
 show(<SessionMemory threads={threads} />);
 expect(screen.getByTestId("brain-sessions-summary")).toHaveTextContent("1 conversation");
 expect(screen.getByTestId("brain-sessions-summary")).toHaveTextContent("3 memories");
 const row = screen.getByTestId("brain-session-row"); expect(row).toHaveAttribute("href", "/chat/thread-original?projectId=project-original&memory=1");
 expect(row).toHaveTextContent("原文 {title}"); expect(row).toHaveTextContent("Project conversation"); expect(row).toHaveTextContent("Saved by AI"); expect(row).toHaveTextContent("Confirmed by you"); expect(row).toHaveTextContent("Conflicting");
 locale("zh-CN"); expect(row).toHaveTextContent("项目对话"); expect(row).toHaveTextContent("原文 {title}");
});
it("localizes empty and untitled conversation states without changing the destination", () => {
 const node=show(<SessionMemory threads={[]} />); expect(screen.getByTestId("brain-sessions")).toHaveTextContent("No conversation memories yet"); node.unmount();
 show(<SessionMemory threads={[{ ...threads[0]!, title: "  ", lastActivityAt: "invalid" }]} />);
 expect(screen.getByTestId("brain-session-row")).toHaveTextContent("Untitled conversation"); expect(screen.getByTestId("brain-session-row")).toHaveTextContent("—");
});
it.each(["loading", "failed", "denied"] as const)("localizes the %s state and retains reload behavior", (status) => {
 const reload=vi.fn(); show(<BrainView state={{ status }} reload={reload} refresh={async () => personal} />);
 const root=screen.getByTestId("brain-screen"); expect(root).not.toHaveTextContent("暂时读不到"); expect(root).not.toHaveTextContent("你已不在");
 if(status==="loading") expect(screen.getByTestId("brain-refresh")).toHaveTextContent("Loading…");
 if(status==="failed") expect(root).toHaveTextContent("Could not read your memories");
 if(status==="denied") expect(root).toHaveTextContent("no longer a member");
 locale("zh-CN"); locale("en"); expect(reload).not.toHaveBeenCalled();
});
it("retranslates an existing organization denial without replaying its read", async () => {
 const fetcher=vi.fn(async () => json({ error:"forbidden", traceId:"t", reasonCode:"KG_NOT_VISIBLE", message:"private detail" },403)); vi.stubGlobal("fetch",fetcher);
 show(<><SharedLayers /><OrganizationMemory orgId="org" /></>);
 expect(screen.getByTestId("brain-layer-project")).toHaveTextContent("Project memory");
 expect(screen.getByRole("link",{name:"View organization memory"})).toHaveAttribute("href", "/brain?tab=organization");
 await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("permission"));
 locale("zh-CN"); expect(screen.getByRole("alert")).toHaveTextContent("你没有权限"); locale("en");
 expect(fetcher).toHaveBeenCalledTimes(1); expect(screen.getByRole("alert")).not.toHaveTextContent("private detail");
 expect(screen.getByRole("link",{name:"View project memory"})).toHaveAttribute("href","/projects");
});
it("retains a raw organization statement when an already loaded view changes language", async () => {
 const scope={kind:"org",id:"org"};
 const org=knowledgeGraph.getOrgKnowledge.out.parse({scope,revision:1,objects:[],edges:[],claims:[{
  id:"claim-original",scope,kind:"fact",statement:"原文 {claim}",status:"accepted",triState:"confirmed",confidence:0.8,createdBy:"human",reviewedBy:"me",supersedesClaimId:null,derivedFromClaimId:null,aboutObjectIds:[],supportingCount:1,contradictingCount:0,createdAt:"2026-09-26T12:00:00Z",
 }]});
 const fetcher=vi.fn(async()=>json(org)); vi.stubGlobal("fetch",fetcher); show(<OrganizationMemory orgId="org" />);
 await waitFor(()=>expect(screen.getByTestId("brain-org-content")).toHaveTextContent("原文 {claim}"));
 locale("zh-CN"); locale("en"); expect(screen.getByTestId("brain-org-content")).toHaveTextContent("原文 {claim}"); expect(fetcher).toHaveBeenCalledTimes(1);
});


function sampleOrganization(id = "org") {
 const scope = { kind: "org", id } as const;
 const claim = {
  scope, status: "accepted", triState: "confirmed", confidence: 0.8, createdBy: "human", reviewedBy: "me",
  supersedesClaimId: null, derivedFromClaimId: null, supportingCount: 1, contradictingCount: 0, createdAt: "2026-09-26T12:00:00Z",
 };
 return knowledgeGraph.getOrgKnowledge.out.parse({
  scope, revision: 2, edges: [],
  objects: [{ id: "object-1", scope, kind: "product", name: "Service platform", aliases: ["helpdesk"], createdBy: "human", claimCount: 1 }],
  claims: [
   { ...claim, id: "procedure", kind: "decision", statement: `Publish from ${id}`, aboutObjectIds: ["object-1"] },
   { ...claim, id: "historical", kind: "fact", statement: "Retired schedule", aboutObjectIds: [],
     expired: true, validUntil: "2026-10-01T00:00:00.000Z" },
  ],
 });
}

it("labels organization knowledge and searches subject aliases within the selected type", async () => {
 const fetcher = vi.fn(async () => json(sampleOrganization()));
 vi.stubGlobal("fetch", fetcher);
 show(<OrganizationMemoryScreen />);
 expect(screen.getByRole("heading", { name: "Organization brain" })).toBeVisible();
 expect(screen.getByText("Current organization: Team org")).toBeVisible();
 const historical = await screen.findByTestId("brain-org-claim-historical");
 expect(within(historical).getByTestId("kg-claim-expired")).toHaveTextContent("Expired");
 expect(within(historical).getByText(/through/)).toHaveAttribute("dateTime", "2026-10-01T00:00:00.000Z");
 const procedure = screen.getByTestId("brain-org-claim-procedure");
 expect(within(procedure).getByText("Confirmed", { exact: true })).toBeVisible();
 expect(within(procedure).getByText("Service platform")).toBeVisible();

 const search = screen.getByRole("searchbox");
 fireEvent.change(search, { target: { value: " HELPDESK " } });
 expect(screen.getByTestId("brain-org-claim-procedure")).toBeVisible();
 expect(screen.getByText("Showing 1 of 2 organization entries")).toBeVisible();
 fireEvent.click(screen.getByRole("button", { name: "Fact 1" }));
 expect(screen.getByText("No organization knowledge matches.")).toBeVisible();
 fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
 expect(screen.getByTestId("brain-org-claim-historical")).toBeVisible();
 expect(fetcher).toHaveBeenCalledTimes(1);
});

it("invalidates the previous organization request and ignores a late response after switching", async () => {
 let finishFirst: (response: Response) => void = () => {};
 const fetcher = vi.fn()
  .mockImplementationOnce(() => new Promise<Response>((resolve) => { finishFirst = resolve; }))
  .mockResolvedValueOnce(json(sampleOrganization("org-next")));
 vi.stubGlobal("fetch", fetcher);
 const view = render(<OrganizationMemoryScreen />);
 expect(screen.getByRole("status")).toBeInTheDocument();
 const originalSignal = fetcher.mock.calls[0]?.[1]?.signal as AbortSignal;

 activeOrganization.id = "org-next";
 view.rerender(<OrganizationMemoryScreen />);
 await screen.findByText("Publish from org-next");
 expect(originalSignal.aborted).toBe(true);
 await act(async () => { finishFirst(json(sampleOrganization("org"))); });
 expect(screen.queryByText("Publish from org", { exact: true })).toBeNull();
 expect(screen.getByText("Publish from org-next")).toBeVisible();
});

it("suppresses results when the response identifies a different organization", async () => {
 vi.stubGlobal("fetch", vi.fn(async () => json(sampleOrganization("org-other"))));
 show(<OrganizationMemoryScreen />);
 expect(await screen.findByRole("alert")).toHaveTextContent("permission");
 expect(screen.queryByText("Publish from org-other")).toBeNull();
});


it("shows only the linked organization record and explains a missing one", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json(sampleOrganization("org"))));
  const wrapper = (claimId: string) => <I18nProvider initialLocale="en"><OrganizationMemoryScreen claimId={claimId} /></I18nProvider>;
  const view = render(wrapper("procedure"));
  expect(await screen.findByTestId("brain-org-claim-procedure")).toBeVisible();
  expect(screen.queryByTestId("brain-org-claim-historical")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View all organization knowledge" })).toHaveAttribute("href", "/brain?tab=organization");
  view.rerender(wrapper("not-in-organization"));
  expect(screen.getByText(/This entry is unavailable/)).toBeVisible();
  expect(screen.queryByTestId("brain-org-claim-procedure")).not.toBeInTheDocument();
});

it("reviews current, scheduled, expired and disputed knowledge with stable record links", async () => {
  const source = sampleOrganization();
  const current = source.claims[0]!;
  const response = { ...source, claims: [
    ...source.claims,
    { ...current, id: "planned", statement: "Future schedule", notYetEffective: true, createdAt: "2026-10-02T05:00:00Z" },
    { ...current, id: "disputed", statement: "Disputed schedule", status: "contested", triState: "conflict", createdAt: "2026-10-04T05:00:00Z" },
  ] };
  vi.stubGlobal("fetch", vi.fn(async () => json(response)));
  show(<OrganizationMemory orgId="org" />);
  const period = await screen.findByLabelText("Use status");
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Disputed schedule");
  fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "oldest" } });
  expect(screen.getAllByRole("listitem").at(-1)).toHaveTextContent("Disputed schedule");
  for (const [value, expected] of [["current", "Publish from org"], ["future", "Future schedule"], ["expired", "Retired schedule"], ["review", "Disputed schedule"]] as const) {
    fireEvent.change(period, { target: { value } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(expected);
  }
  expect(screen.getByRole("link", { name: "Open knowledge record: Disputed schedule" })).toHaveAttribute("href", "/brain?tab=organization&claim=disputed");
  expect(screen.getByText("First published").querySelector("time")).toHaveAttribute("dateTime", "2026-10-04T05:00:00Z");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "not present" } });
  fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
});

it("refreshes a direct link after withdrawal without continuing to show the old record", async () => {
  const source = sampleOrganization();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json(source)).mockResolvedValueOnce(json({ ...source, claims: [] })));
  show(<OrganizationMemory orgId="org" claimId="procedure" />);
  expect(await screen.findByText(/original project materials requires project access/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(screen.queryByText("Publish from org")).toBeNull();
  expect(await screen.findByText(/This entry is unavailable/)).toBeVisible();
  expect(screen.getByRole("link", { name: "View all organization knowledge" })).toBeVisible();
});
