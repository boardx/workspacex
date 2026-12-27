import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import { PlatformOrganizationsScreen } from "@/components/admin/platform-organizations-screen";
const mocks=vi.hoisted(()=>({list:vi.fn(),detail:vi.fn(),save:vi.fn(),grant:vi.fn(),usage:vi.fn(),hasSession:false,scope:"account-a"}));
vi.mock("@/components/session/session-provider",()=>({useOptionalSession:()=>mocks.hasSession?{}:null}));
vi.mock("@/lib/authenticated-session-scope",()=>({useAuthenticatedSessionScope:()=>mocks.scope}));
vi.mock("@/lib/live-platform-organizations",()=>({listPlatformOrganizations:mocks.list,getPlatformOrganization:mocks.detail,setPlatformOrganizationPlan:mocks.save,getPlatformAiPolicy:async()=>({version:0,configuration:null,priceVersion:null,updatedAt:null,updatedBy:null,enforcement:"pending",changes:[]}),getPlatformAiCandidates:async()=>[]}));
vi.mock("@/lib/live-ai-usage",()=>({readAiUsage:async(...args:unknown[])=>{mocks.usage(...args);throw new Error("fixture current usage unavailable");},readAiUsageCalls:async()=>{throw new Error("fixture current calls unavailable");}}));
vi.mock("@/lib/live-enterprise-management",()=>({grantEnterpriseCredits:mocks.grant,upgradeEnterprise:vi.fn()}));
vi.mock("@/components/admin/admin-screen",()=>({AdminScreen:({children}:{children:React.ReactNode})=><div>{children}</div>}));
const org={orgId:"empty-saas",name:"Empty SaaS",kind:"organization",memberCount:0,
 plan:{plan:null,version:0,updatedAt:null,updatedBy:null,enforcement:"pending"}};
afterEach(()=>{cleanup();window.history.replaceState(null, "", "/");vi.resetAllMocks();mocks.hasSession=false;mocks.scope="account-a";});
describe("organization management API-bound screen",()=>{
 it("shows zero-member unconfigured organizations and saves versioned plan with mandatory audit reason",async()=>{
  mocks.list.mockResolvedValue({organizations:[org],nextCursor:null});
  mocks.detail.mockResolvedValue({organization:org,changes:[]});mocks.save.mockResolvedValue({...org.plan,plan:"enterprise",version:1});
  render(<PlatformOrganizationsScreen state="default"/>);
  expect(await screen.findByText("Empty SaaS")).toBeInTheDocument();
  expect(screen.getByText("未配置")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/^详情与套餐 · /}));
  const save=await screen.findByRole("button",{name:"保存套餐"});expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("套餐"),{target:{value:"enterprise"}});
  fireEvent.change(screen.getByLabelText("变更理由（写入审计记录）"),{target:{value:"Approved enterprise agreement"}});
  fireEvent.click(save);
  fireEvent.click(screen.getByTestId("platform-change-confirm"));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledWith("empty-saas",{plan:"enterprise",expectedVersion:0,reason:"Approved enterprise agreement"}));
  expect(await screen.findByText(/套餐额度以实际计费记录为准/)).toBeInTheDocument();
 });
 function enterpriseRow(orgId: string, memberCount: number, balance: number) {
  return {...org,orgId,memberCount,plan:{plan:"enterprise",version:1,updatedAt:"2026-11-01T00:00:00Z",updatedBy:"operator",enforcement:"active",billingGeneration:"generation"},billingSummary: {
    licenseStatus: "enterprise", generation: "generation", orgId, memberCount, planVersion: 1,
    asOf: "2026-11-01T00:00:00Z", teamPayment: null, creditGrant: { status: "none", grant: null },
    checkoutPending: false, paymentReviewRequired: false,
    wallet: { ownerType: "team", ownerId: orgId, balance, permanentBalance: balance, subscriptionCredits: 0,
      subscriptionExpiresAt: null, totalPurchased: 0, totalGranted: 0, updatedAt: "2026-11-01T00:00:00Z" },
  }};
 }
 it("sorts loaded organizations by members or balance and resets to server order", async () => {
  mocks.list.mockResolvedValue({ organizations: [
    { ...enterpriseRow("medium", 6, 10), name: "Medium" },
    { ...enterpriseRow("large", 8, 100), name: "Large" }, org,
  ], nextCursor: null });
  render(<PlatformOrganizationsScreen state="default" />);
  await screen.findByText("Medium");
  async function sort(label: string) {
    fireEvent.pointerDown(screen.getByRole("button", { name: "本页排序" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: label }));
  }
  await sort("成员从少到多");
  expect(screen.getAllByRole("row")[1]).toHaveTextContent(org.name);
  await sort("积分从高到低");
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Large");
  expect(screen.getAllByRole("row")[3]).toHaveTextContent(org.name);
  fireEvent.click(screen.getByRole("button", { name: "重置排序" }));
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Medium");
  expect(mocks.list).toHaveBeenCalledTimes(1);
 });
 it("keeps the confirmed grant receipt visible during and after same-organization refresh",async()=>{
  const active = enterpriseRow(org.orgId, 0, 0);
  mocks.list.mockResolvedValueOnce({organizations:[active],nextCursor:null}).mockImplementation(()=>new Promise(resolve=>setTimeout(()=>resolve({organizations:[active],nextCursor:null}),30)));mocks.detail.mockResolvedValueOnce({organization:active,changes:[]}).mockImplementation(()=>new Promise(resolve=>setTimeout(()=>resolve({organization:active,changes:[]}),50)));
  mocks.grant.mockResolvedValue({credits:42,balance:42,auditRef:"audit-confirmed"});render(<PlatformOrganizationsScreen state="default"/>);
  const originalTrigger=await screen.findByRole("button",{name:/^详情与套餐 · /});fireEvent.click(originalTrigger);fireEvent.change(await screen.findByLabelText("添加额度"),{target:{value:"42"}});fireEvent.change(screen.getByLabelText("添加原因"),{target:{value:"approved"}});fireEvent.click(screen.getByRole("button",{name:"添加额度"}));fireEvent.click(screen.getByRole("button",{name:"确认添加"}));
  await waitFor(()=>expect(mocks.detail).toHaveBeenCalledTimes(2));await new Promise(resolve=>setTimeout(resolve,80));expect(screen.getByText(/审计编号：audit-confirmed/)).toBeInTheDocument();
  expect(originalTrigger.isConnected).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"关闭"}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByLabelText("搜索组织名称")).toHaveFocus();
 });
 it("search changes the server query and pagination sends the cursor",async()=>{
  mocks.list.mockResolvedValue({organizations:[org],nextCursor:"empty-saas"});render(<PlatformOrganizationsScreen state="default"/>);
  await screen.findByText("Empty SaaS");
  fireEvent.change(screen.getByLabelText("搜索组织名称"),{target:{value:"Empty"}});fireEvent.click(screen.getByRole("button",{name:"搜索"}));
  await waitFor(()=>expect(mocks.list).toHaveBeenLastCalledWith("Empty",undefined));
  await screen.findByText("Empty SaaS");
  const search = screen.getByLabelText("搜索组织名称");
  fireEvent.change(search, { target: { value: "Unsubmitted" } });
  expect(screen.getByText(/搜索条件尚未应用/)).toBeVisible();
  fireEvent.keyDown(search, { key: "Escape" });
  expect(screen.queryByText(/搜索条件尚未应用/)).toBeNull();
  expect(search).toHaveValue("Empty");
  expect(mocks.list).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button",{name:"下一页"}));
  await waitFor(()=>expect(mocks.list).toHaveBeenLastCalledWith("Empty","empty-saas"));
 });
 it("a dependency outage is unavailable, not an empty catalog",async()=>{
  mocks.list.mockRejectedValue(new Error("down"));render(<PlatformOrganizationsScreen state="default"/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("操作未完成");
  expect(screen.queryByText("没有匹配的正式组织。")).not.toBeInTheDocument();
 });
});

it("opens organization details in an accessible drawer and closes without retaining stale details",async()=>{
 mocks.list.mockResolvedValue({organizations:[org],nextCursor:null});
 mocks.detail.mockResolvedValue({organization:org,changes:[]});
 render(<PlatformOrganizationsScreen state="default"/>);
 await screen.findByText("Empty SaaS");
 const trigger=screen.getByRole("button",{name:/^详情与套餐 · /});
 fireEvent.click(trigger);
 const drawer=await screen.findByRole("dialog",{name:/组织详情/});
 expect(drawer).toHaveTextContent("Empty SaaS");
 fireEvent.keyDown(drawer,{key:"Escape"});
 await waitFor(()=>expect(screen.queryByRole("dialog",{name:/组织详情/})).not.toBeInTheDocument());
 expect(trigger).toHaveFocus();
});


it.each(["resolve","reject"])("ignores an old organization's late %s after reopening another drawer",async outcome=>{
 const other={...org,orgId:"second-org",name:"Second Organization"};
 let finish!: (value:unknown)=>void;
 let fail!: (reason:Error)=>void;
 const pending=new Promise((resolve,reject)=>{finish=resolve;fail=reject;});
 mocks.list.mockResolvedValue({organizations:[org,other],nextCursor:null});
 mocks.detail.mockImplementation((id:string)=>id===org.orgId?pending:Promise.resolve({organization:other,changes:[]}));
 render(<PlatformOrganizationsScreen state="default"/>);
 await screen.findByText(org.name);
 expect(screen.queryByRole("button", {name:"下一页"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"详情与套餐 · Empty SaaS"}));
 await screen.findByRole("dialog",{name:"组织详情"});
 fireEvent.click(screen.getByRole("button",{name:"关闭"}));
 await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
 fireEvent.click(within(screen.getByRole("row",{name:/Second Organization/})).getByRole("button",{name:/^详情与套餐 · /}));
 const drawer=await screen.findByRole("dialog",{name:"组织详情"});
 await waitFor(()=>expect(drawer).toHaveTextContent(other.name));
 fireEvent.mouseDown(within(drawer).getByRole("tab",{name:"用量"}), { button: 0 });
 await within(drawer).findByText("用量加载失败，请稍后重试。");
 expect(mocks.usage).toHaveBeenCalledWith(other.orgId,true,expect.any(Object));
 await act(async()=>{if(outcome==="resolve")finish({organization:org,changes:[]});else fail(new Error("old request failed"));await Promise.resolve();});
 expect(drawer).toHaveTextContent(other.name);
 expect(drawer).not.toHaveTextContent(org.name);
 expect(screen.queryByText("操作未完成，请稍后重试。")).not.toBeInTheDocument();
 expect(drawer).not.toHaveTextContent("详情未能加载，请重新选择组织。");
 expect(within(drawer).getByRole("alert")).toHaveTextContent("用量加载失败，请稍后重试。");
});


it("clears an open pending drawer when the authenticated account scope changes",async()=>{
 mocks.hasSession=true;
 const other={...org,orgId:"new-account-org",name:"New Account Organization"};
 let finish!:(value:unknown)=>void;
 mocks.detail.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
 mocks.list.mockResolvedValueOnce({organizations:[org],nextCursor:null}).mockResolvedValueOnce({organizations:[other],nextCursor:null});
 const view=render(<PlatformOrganizationsScreen state="default"/>);
 await screen.findByText(org.name);
 fireEvent.click(screen.getByRole("button",{name:/^详情与套餐 · /}));
 await screen.findByRole("dialog",{name:"组织详情"});
 expect(new URLSearchParams(location.search).get("organization")).toBe(org.orgId);
 mocks.scope="account-b";
 view.rerender(<PlatformOrganizationsScreen state="default"/>);
 await screen.findByText(other.name);
 expect(new URLSearchParams(location.search).has("organization")).toBe(false);
 expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
 await act(async()=>{finish({organization:org,changes:[]});await Promise.resolve();});
 expect(screen.queryByText(org.name)).not.toBeInTheDocument();
 expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});


it.each([[403,"NOT_PLATFORM_SUPERUSER","仅平台运营人员可以管理组织。"],[503,"PLATFORM_CATALOG_UNAVAILABLE","组织目录暂不可用，请联系平台运维。"]] as const)("renders detail HTTP %s failure inside the drawer",async(status,code,message)=>{
 mocks.list.mockResolvedValue({organizations:[org],nextCursor:null});
 mocks.detail.mockRejectedValue(new ApiError(status,code,null));
 render(<PlatformOrganizationsScreen state="default"/>);
 fireEvent.click(await screen.findByRole("button",{name:/^详情与套餐 · /}));
 const drawer=await screen.findByRole("dialog",{name:"组织详情"});
 expect(await within(drawer).findByRole("alert")).toHaveTextContent(message);
});

it("renders a save version conflict inside the drawer and preserves the edit",async()=>{
 mocks.list.mockResolvedValue({organizations:[org],nextCursor:null});
 mocks.detail.mockResolvedValue({organization:org,changes:[]});
 mocks.save.mockRejectedValue(new ApiError(409,"PLAN_VERSION_CONFLICT",null));
 render(<PlatformOrganizationsScreen state="default"/>);
 fireEvent.click(await screen.findByRole("button",{name:/^详情与套餐 · /}));
 const drawer=await screen.findByRole("dialog",{name:"组织详情"});
 fireEvent.change(await within(drawer).findByLabelText("变更理由（写入审计记录）"),{target:{value:"keep this edit"}});
 fireEvent.click(within(drawer).getByRole("button",{name:"保存套餐"}));
 fireEvent.click(screen.getByTestId("platform-change-confirm"));
 expect(await within(drawer).findByText("套餐已被其他运营人员修改，请加载最新版本并核对后再提交。")).toBeInTheDocument();
 const reason = within(drawer).getByLabelText("变更理由（写入审计记录）");
 const save = within(drawer).getByRole("button", { name: "保存套餐" });
 expect(reason).toHaveValue("keep this edit");
 expect(save).toBeDisabled();
 mocks.detail.mockResolvedValue({ organization: { ...org, plan: { ...org.plan, plan: "enterprise", version: 3 } }, changes: [] });
 fireEvent.click(within(drawer).getByRole("button", { name: "加载最新版本" }));
 await within(drawer).findByText(/版本 3/);
 expect(reason).toHaveValue("keep this edit");
 expect(mocks.save).toHaveBeenCalledTimes(1);
 fireEvent.change(within(drawer).getByLabelText("套餐"), { target: { value: "ordinary" } });
 fireEvent.click(save);
  fireEvent.click(screen.getByTestId("platform-change-confirm"));
 await waitFor(() => expect(mocks.save).toHaveBeenLastCalledWith(org.orgId, {
   plan: "ordinary", reason: "keep this edit", expectedVersion: 3,
 }));
});

it("trims searches, labels applied results, walks backward by cursor and clears from a later page", async () => {
  mocks.list.mockImplementation(async (_q, cursor) => ({
    organizations: [org], nextCursor: cursor === "b" ? null : cursor === "a" ? "b" : "a",
  }));
  render(<PlatformOrganizationsScreen state="default" />);
  const input = screen.getByLabelText("搜索组织名称");
  await screen.findByText(org.name);
  fireEvent.change(input, { target: { value: "  SaaS  " } });
  fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  await screen.findByText("搜索结果 · SaaS");
  expect(mocks.list).toHaveBeenLastCalledWith("SaaS", undefined);
  fireEvent.change(input, { target: { value: "draft" } });
  fireEvent.click(await screen.findByRole("button", { name: "下一页" }));
  await screen.findByText(/第 2 页/);
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  await screen.findByText(/第 3 页/);
  expect(mocks.list).toHaveBeenLastCalledWith("SaaS", "b");
  fireEvent.click(screen.getByRole("button", { name: "上一页" }));
  await screen.findByText(/第 2 页/);
  expect(mocks.list).toHaveBeenLastCalledWith("SaaS", "a");
  fireEvent.click(screen.getByRole("button", { name: "清除搜索" }));
  await screen.findByText(/第 1 页/);
  expect(input).toHaveFocus();
  expect(mocks.list).toHaveBeenLastCalledWith("", undefined);
  expect(screen.getByRole("button", { name: "上一页" })).toBeDisabled();
});

it("prevents repeated cursor loops and distinguishes an empty page from an empty directory", async () => {
  mocks.list.mockResolvedValueOnce({ organizations: [org], nextCursor: "a" })
    .mockResolvedValueOnce({ organizations: [], nextCursor: "a" });
  render(<PlatformOrganizationsScreen state="default" />);
  fireEvent.click(await screen.findByRole("button", { name: "下一页" }));
  await screen.findByText(/本页已无组织/);
  expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "上一页" })).toBeEnabled();
});

it("retries detail in place, blocks no-op saves and protects a confirmed version against stale reads", async () => {
  const detail = { organization: { ...org, plan: { ...org.plan, plan: "ordinary", version: 2 } }, changes: [] };
  mocks.list.mockResolvedValue({ organizations: [org], nextCursor: null });
  mocks.detail.mockRejectedValueOnce(new Error("private failure")).mockResolvedValue(detail);
  mocks.save.mockResolvedValue({ ...org.plan, plan: "enterprise", version: 3 });
  render(<PlatformOrganizationsScreen state="default" />);
  fireEvent.click(await screen.findByRole("button", { name: /^详情与套餐 · / }));
  fireEvent.click(await screen.findByRole("button", { name: "加载最新版本" }));
  const reason = await screen.findByLabelText("变更理由（写入审计记录）");
  const save = screen.getByRole("button", { name: "保存套餐" });
  expect(reason).toHaveAttribute("maxlength", "500");
  fireEvent.change(reason, { target: { value: "  approved  " } });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("套餐"), { target: { value: "enterprise" } });
  fireEvent.click(save);
  fireEvent.click(screen.getByTestId("platform-change-confirm"));
  expect(await screen.findByText(/已保存企业套餐 · 版本 3/)).toBeInTheDocument();
  await screen.findByText(/暂时无法确认最新版本/);
  expect(save).toBeDisabled();
  expect(mocks.save).toHaveBeenCalledWith(org.orgId, { plan: "enterprise", reason: "approved", expectedVersion: 2 });
  expect(mocks.save).toHaveBeenCalledTimes(1);
});

it("protects a plan with legacy billing generation and displays audit version and organization ID", async () => {
  mocks.list.mockResolvedValue({ organizations: [org], nextCursor: null });
  mocks.detail.mockResolvedValue({
    organization: { ...org, plan: { ...org.plan, plan: "ordinary", version: 7, billingGeneration: "old" } },
    changes: [{ version: 7, previousPlan: null, plan: "ordinary", changedAt: "2026-12-01T00:00:00Z", actorId: "ops", reason: "go live" }],
  });
  render(<PlatformOrganizationsScreen state="default" />);
  const trigger = await screen.findByRole("button", { name: /^详情与套餐 · / });
  expect(trigger).toHaveAccessibleDescription(/Empty SaaS.*empty-saas/);
  fireEvent.click(trigger);
  const drawer = within(await screen.findByRole("dialog"));
  await drawer.findByText("组织 ID empty-saas");
  expect(drawer.queryByRole("button", { name: "保存套餐" })).toBeNull();
  fireEvent.mouseDown(drawer.getByRole("tab",{name:"最近变更"}), { button: 0 });
  expect(drawer.getByText("版本 7 · 未配置 → 普通")).toBeInTheDocument();
  expect(drawer.getByText("go live")).toBeInTheDocument();
});

it("localizes the platform organization directory and errors without exposing diagnostics", async () => {
  mocks.list.mockResolvedValue({ organizations: [org], nextCursor: null });
  mocks.detail.mockRejectedValue(new Error("private failure"));
  render(<I18nProvider initialLocale="en"><PlatformOrganizationsScreen state="default" /></I18nProvider>);
  await screen.findByText("Page 1 · 1 organization on this page");
  fireEvent.click(screen.getByRole("button", { name: "Details and plan · Empty SaaS" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not complete this action");
  expect(document.body).not.toHaveTextContent("private failure");
  expect(screen.getByRole("button", { name: "Load latest version" })).toBeEnabled();
});

it("does not expose partial rows from a malformed organization directory", async () => {
  mocks.list.mockResolvedValue({ organizations: [org, { ...org, kind: "personal-local", name: "private" }], nextCursor: null });
  render(<PlatformOrganizationsScreen state="default" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("操作未完成");
  expect(screen.queryByRole("table")).toBeNull();
  expect(document.body).not.toHaveTextContent("private");
});

it("keeps the selected organization and the member link in sync in the desktop split view", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  try {
    const other = { ...org, orgId: "other-id", name: "Other" };
    mocks.list.mockResolvedValue({ organizations: [org, other], nextCursor: null });
    mocks.detail.mockImplementation(async (id: string) => ({ organization: id === org.orgId ? org : other, changes: [] }));
    render(<PlatformOrganizationsScreen state="default" />);
    const panel = await screen.findByRole("region", { name: "组织详情" });
    expect(await within(panel).findByRole("link", { name: "成员" })).toHaveAttribute("href", "/platform-admin/members?organization=empty-saas");
    fireEvent.click(within(screen.getByRole("row", { name: /Other/ })).getByRole("button", { name: /^详情与套餐 · / }));
    await waitFor(() => expect(screen.getByRole("link", { name: "成员" })).toHaveAttribute("href", "/platform-admin/members?organization=other-id"));
    expect(screen.queryByRole("dialog")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("opens the linked organization even if the list is on another page", async () => {
  window.history.replaceState(null, "", "/?organization=empty-saas");
  try {
    mocks.list.mockResolvedValue({ organizations: [{ ...org, orgId: "other-id", name: "Other" }], nextCursor: null });
    mocks.detail.mockResolvedValue({ organization: org, changes: [] });
    render(<PlatformOrganizationsScreen state="default" />);
    expect(await screen.findByRole("dialog", { name: "组织详情" })).toHaveTextContent(org.name);
    expect(mocks.detail).toHaveBeenCalledWith(org.orgId);
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

it("combines empty-organization filtering with a server search and keeps a truthful count", async () => {
  mocks.list.mockResolvedValue({ organizations: [org, { ...org, orgId: "large", name: "Large", memberCount: 7 }], nextCursor: null });
  render(<PlatformOrganizationsScreen state="default" />);
  await screen.findByText("Large");
  fireEvent.pointerDown(screen.getByRole("button", { name: "本页排序" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "成员从多到少" }));
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Large");
  fireEvent.click(screen.getByRole("checkbox", { name: "仅空组织" }));
  expect(screen.queryByText("Large")).toBeNull();
  expect(screen.getByText("本页显示 1 / 2 个组织")).toBeVisible();
  fireEvent.change(screen.getByLabelText("搜索组织名称"), { target: { value: "SaaS" } });
  fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  await screen.findByText("Empty SaaS");
  expect(screen.queryByText("Large")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重置本页筛选" }));
  expect(screen.getByText("Large")).toBeVisible();
  expect(mocks.list).toHaveBeenCalledTimes(2);
});

it("can discard a local plan edit and look up changes without issuing a mutation", async () => {
  mocks.list.mockResolvedValue({ organizations: [org], nextCursor: null });
  mocks.detail.mockResolvedValue({ organization: org, changes: [
    { version: 6, plan: "enterprise", previousPlan: "ordinary", reason: "Order renewal", actorId: "pat", changedAt: "2026-01-01T00:00:00Z" },
    { version: 5, plan: "ordinary", previousPlan: null, reason: "First order", actorId: "sam", changedAt: "2025-12-01T00:00:00Z" },
  ] });
  render(<PlatformOrganizationsScreen state="default" />);
  fireEvent.click(await screen.findByRole("button", { name: /^详情与套餐 · / }));
  const reason = await screen.findByLabelText("变更理由（写入审计记录）");
  fireEvent.change(reason, { target: { value: "Correction" } });
  fireEvent.click(screen.getByRole("button", { name: "放弃修改" }));
  expect(reason).toHaveValue("");
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "最近变更" }), { button: 0 });
  const search = screen.getByLabelText("搜索操作人、版本、套餐或变更理由");
  fireEvent.change(search, { target: { value: "6 PAT" } });
  expect(screen.getByText("Order renewal")).toBeVisible();
  expect(screen.queryByText("First order")).toBeNull();
  fireEvent.change(search, { target: { value: "bad" } });
  expect(screen.getByText("没有匹配的套餐变更")).toBeVisible();
  fireEvent.change(search, { target: { value: "普通 企业" } });
  expect(screen.getByText("Order renewal")).toBeVisible();
  expect(screen.queryByText("First order")).toBeNull();
  const clear = screen.getByRole("button", { name: "清除记录搜索" });
  clear.focus();
  fireEvent.click(clear);
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  expect(screen.getByText("First order")).toBeVisible();
  expect(mocks.detail).toHaveBeenCalledTimes(1);
});
