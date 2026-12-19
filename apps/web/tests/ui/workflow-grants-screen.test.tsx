/**
 * 工作流权限授予（`/org-admin/workflow-grants`）—— 渲染、授予、撤销、非管理员、加载失败。
 * API 层替换为桩；页面、对话框、视图模型是真的。
 */
import * as React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowCapabilityGrantsOut } from "@/lib/live-workflow-capability-grants";
import { ApiError } from "@/lib/api-client";

const api = vi.hoisted(() => ({
  listWorkflowCapabilityGrants: vi.fn(),
  setWorkflowCapabilityGrant: vi.fn(),
  revokeWorkflowCapabilityGrant: vi.fn(),
}));
const sessionState = vi.hoisted(() => ({ orgRole: "admin" as string, orgId: "org-1" }));

vi.mock("@/lib/live-workflow-capability-grants", () => api);
const orgApi = vi.hoisted(() => ({ listOrgMembers: vi.fn() }));
vi.mock("@/lib/live-org-admin", () => orgApi);
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ session: { userId: "u-admin", currentOrgId: sessionState.orgId }, identity: { orgRole: sessionState.orgRole } }),
}));
vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/admin/admin-nav", () => ({ AdminNav: () => null }));

import OrgAdminWorkflowGrantsPage from "@/app/org-admin/workflow-grants/page";

function data(grants: Partial<Record<string, "read" | "write">> = {}, audit: WorkflowCapabilityGrantsOut["audit"] = []): WorkflowCapabilityGrantsOut {
  const g = (c: string) => grants[c]
    ? { capabilityCategory: c, configured: true, authorized: true, sideEffectCap: grants[c]!, updatedAt: "2026-09-30T01:00:00Z", updatedBy: "u-admin" }
    : { capabilityCategory: c, configured: false, authorized: true, sideEffectCap: "read" as const, updatedAt: null, updatedBy: null };
  return {
    workflows: [{
      workflowId: "W029", workflowKey: "problem-to-prd", title: "Problem-to-PRD",
      capabilities: [
        { capabilityCategory: "notify.inapp", requiredCap: "write", stageIds: ["estimate", "notify"] },
        { capabilityCategory: "artifact.write", requiredCap: "write", stageIds: ["persist"] },
      ],
    }],
    grants: [g("artifact.write"), g("notify.inapp")],
    audit,
  };
}

beforeEach(() => {
  sessionState.orgRole = "admin";
  sessionState.orgId = "org-1";
  for (const f of Object.values(api)) f.mockReset();
  orgApi.listOrgMembers.mockReset().mockResolvedValue({ members: [
    { userId: "u-admin", displayName: "王管理", email: "admin@x", orgRole: "admin", teamId: null, joinedAt: "2026-01-01T00:00:00Z", status: "active" },
    { userId: "u-other", displayName: "李运营", email: "li@x", orgRole: "admin", teamId: null, joinedAt: "2026-01-01T00:00:00Z", status: "active" },
  ] });
});

describe("工作流权限授予页", () => {
  it("能力搜索与真实阻断筛选显示无匹配状态且不修改授权", async()=>{
    api.listWorkflowCapabilityGrants.mockResolvedValue(data());
    render(<OrgAdminWorkflowGrantsPage />);
    await screen.findByTestId("workflow-grant-row-artifact.write");
    fireEvent.change(screen.getByLabelText("搜索能力"),{target:{value:"no capability"}});
    expect(screen.getByText("没有匹配记录")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("搜索能力"),{target:{value:"保存产出文档 只读"}});
    expect(screen.getByText("显示 1 / 2 项")).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name: "刷新"}));
    expect(await screen.findByText("显示 1 / 2 项")).toBeVisible();
    expect(api.listWorkflowCapabilityGrants).toHaveBeenCalledTimes(2);
    fireEvent.change(screen.getByLabelText("状态"),{target:{value:"ready"}});
    expect(screen.queryByTestId("workflow-grant-row-artifact.write")).toBeNull();
    fireEvent.change(screen.getByLabelText("状态"),{target:{value:"blocked"}});
    expect(screen.getByTestId("workflow-grant-row-artifact.write")).toBeTruthy();
    expect(api.setWorkflowCapabilityGrant).not.toHaveBeenCalled();
    expect(api.revokeWorkflowCapabilityGrant).not.toHaveBeenCalled();
  });

  it("渲染：每项能力有中文名称与说明、当前等级、用到它的工作流；摘要提示会暂停；无变更记录时有空态", async () => {
    api.listWorkflowCapabilityGrants.mockResolvedValue(data());
    render(<OrgAdminWorkflowGrantsPage />);
    const row = await screen.findByTestId("workflow-grant-row-artifact.write");
    expect(row.textContent).toContain("保存产出文档");
    expect(row.textContent).toContain("文件库");
    expect(within(row).getByTestId("workflow-grant-current").textContent).toBe("当前：只读（默认）");
    expect(row.textContent).toContain("详情");
    expect(screen.getByTestId("workflow-grants-summary").textContent).toContain("有 1 个会因权限不足在中途暂停");
    expect(screen.getByTestId("workflow-grants-audit-empty")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/capability_exceeds|NOT_ORG_ADMIN/);
  });

  it("按能力 / 按工作流 对同一能力的需求一致；已授予过的能力是「调整权限」而不是「授予权限」", async () => {
    const d = data({ "artifact.write": "write" });
    d.workflows.push({
      workflowId: "W032", workflowKey: "roadmap-review", title: "Roadmap review",
      capabilities: [{ capabilityCategory: "artifact.write", requiredCap: "external_send", stageIds: ["publish"] }],
    });
    api.listWorkflowCapabilityGrants.mockResolvedValue(d);
    render(<OrgAdminWorkflowGrantsPage />);
    const row = await screen.findByTestId("workflow-grant-row-artifact.write");
    expect(within(row).getByTestId("workflow-grant-edit").textContent).toBe("调整权限");
    fireEvent.click(within(row).getByRole("button", {name:"详情"}));
    const details = await screen.findByRole("dialog");
    expect(details.textContent).toContain("问题定义到 PRD");
    expect(details.textContent).toContain("需要「可对外发送」");
    fireEvent.click(within(details).getByTestId("dialog-close"));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByTestId("workflow-grants-tab-workflow"));
    expect(screen.getByTestId("workflow-grants-workflow-W029").textContent).toContain("保存产出文档需要「可写入」，当前「可写入」");
    expect(screen.getByTestId("workflow-grants-workflow-W032").textContent).toContain("保存产出文档需要「可对外发送」，当前「可写入」");
  });

  it("授予：打开确认框（预选工作流所需等级、展示影响）→ 确认 → 调用 API → 刷新并提示", async () => {
    api.listWorkflowCapabilityGrants.mockResolvedValueOnce(data({ "notify.inapp": "write" }))
      .mockResolvedValueOnce(data({ "artifact.write": "write", "notify.inapp": "write" }, [
        { eventId: "e1", capabilityCategory: "artifact.write", action: "granted", fromCap: "read", toCap: "write", actorId: "u-admin", at: "2026-09-30T01:00:00Z" },
      ]));
    api.setWorkflowCapabilityGrant.mockResolvedValue({});
    render(<OrgAdminWorkflowGrantsPage />);
    const row = await screen.findByTestId("workflow-grant-row-artifact.write");
    fireEvent.click(within(row).getByTestId("workflow-grant-edit"));
    const dialog = await screen.findByTestId("workflow-grant-dialog");
    expect((within(dialog).getByTestId("workflow-grant-level-write") as HTMLInputElement).checked).toBe(true);
    expect(within(dialog).getByTestId("workflow-grant-impact").textContent).toContain("可以继续运行：问题定义到 PRD");
    fireEvent.click(within(dialog).getByTestId("workflow-grant-confirm"));
    await waitFor(() => expect(api.setWorkflowCapabilityGrant).toHaveBeenCalledWith("artifact.write", "write"));
    await waitFor(() => expect(screen.queryByTestId("workflow-grant-dialog")).toBeNull());
    expect(screen.getByTestId("workflow-grants-notice").textContent).toContain("已授予「保存产出文档」可写入权限");
    const audit = screen.getAllByTestId("workflow-grants-audit-row");
    await waitFor(() => expect(within(audit[0]!).getByTestId("workflow-grants-audit-actor").textContent).toBe("王管理（我）"));
    expect(audit[0]!.textContent).toContain("只读（默认） → 可写入");
  });

  it("撤销：选「只读」→ 危险样式确认按钮 → 调用撤销 API；等级不变时确认按钮禁用", async () => {
    api.listWorkflowCapabilityGrants.mockResolvedValue(data({ "artifact.write": "write", "notify.inapp": "write" }));
    api.revokeWorkflowCapabilityGrant.mockResolvedValue({});
    render(<OrgAdminWorkflowGrantsPage />);
    const row = await screen.findByTestId("workflow-grant-row-artifact.write");
    fireEvent.click(within(row).getByTestId("workflow-grant-edit"));
    const dialog = await screen.findByTestId("workflow-grant-dialog");
    expect((within(dialog).getByTestId("workflow-grant-confirm") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByTestId("workflow-grant-level-read"));
    expect(within(dialog).getByTestId("workflow-grant-impact").textContent).toContain("会在对应步骤暂停");
    const confirm = within(dialog).getByTestId("workflow-grant-confirm");
    expect(confirm.textContent).toContain("确认撤销");
    fireEvent.click(confirm);
    await waitFor(() => expect(api.revokeWorkflowCapabilityGrant).toHaveBeenCalledWith("artifact.write"));
  });

  it("授予失败：确认框内显示人话错误，不关闭、不显示错误码", async () => {
    api.listWorkflowCapabilityGrants.mockResolvedValue(data());
    api.setWorkflowCapabilityGrant.mockRejectedValue(new ApiError(503, "DEPENDENCY_UNAVAILABLE", {}));
    render(<OrgAdminWorkflowGrantsPage />);
    const row = await screen.findByTestId("workflow-grant-row-artifact.write");
    fireEvent.click(within(row).getByTestId("workflow-grant-edit"));
    fireEvent.click(within(await screen.findByTestId("workflow-grant-dialog")).getByTestId("workflow-grant-confirm"));
    const alert = await within(screen.getByTestId("workflow-grant-dialog")).findByRole("alert");
    expect(alert.textContent).toContain("权限服务暂时不可用");
    expect(alert.textContent).not.toContain("DEPENDENCY_UNAVAILABLE");
  });

  it("按工作流视图：?workflow=<key> 聚焦该工作流并标出缺少的权限", async () => {
    window.history.replaceState(null, "", "/org-admin/workflow-grants?workflow=problem-to-prd");
    try {
      api.listWorkflowCapabilityGrants.mockResolvedValue(data({ "notify.inapp": "write" }));
      render(<OrgAdminWorkflowGrantsPage />);
      const card = await screen.findByTestId("workflow-grants-workflow-W029");
      expect(card.getAttribute("data-focused")).toBe("true");
      expect(card.textContent).toContain("会在中途暂停");
      expect(card.textContent).toContain("保存产出文档");
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("?workflow=W029（id）同样定位：滚动到卡片、获得焦点、显示「已定位到」；标题是中文显示名", async () => {
    window.history.replaceState(null, "", "/org-admin/workflow-grants?workflow=W029");
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      api.listWorkflowCapabilityGrants.mockResolvedValue(data());
      render(<OrgAdminWorkflowGrantsPage />);
      const card = await screen.findByTestId("workflow-grants-workflow-W029");
      expect(card.getAttribute("data-focused")).toBe("true");
      expect(card.textContent).toContain("问题定义到 PRD");
      expect(card.textContent).not.toContain("Problem-to-PRD");
      expect(screen.getByTestId("workflow-grants-focus-chip").textContent).toContain("已定位到「问题定义到 PRD」");
      await waitFor(() => expect(scroll).toHaveBeenCalled());
      expect(document.activeElement).toBe(card);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("?workflow=<未知> 显示「找不到该工作流」，不静默", async () => {
    window.history.replaceState(null, "", "/org-admin/workflow-grants?workflow=W999");
    try {
      api.listWorkflowCapabilityGrants.mockResolvedValue(data());
      render(<OrgAdminWorkflowGrantsPage />);
      expect((await screen.findByTestId("workflow-grants-focus-missing")).textContent).toContain("找不到该工作流");
      expect(screen.getByTestId("workflow-grants-workflow-W029").getAttribute("data-focused")).toBeNull();
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("变更记录：操作人显示成员显示名，不显示内部 id；时间补零", async () => {
    api.listWorkflowCapabilityGrants.mockResolvedValue(data({ "artifact.write": "write" }, [
      { eventId: "e1", capabilityCategory: "artifact.write", action: "granted", fromCap: "read", toCap: "write", actorId: "u-other", at: "2026-09-03T01:04:05Z" },
      { eventId: "e2", capabilityCategory: "notify.inapp", action: "revoked", fromCap: "write", toCap: "read", actorId: "u-gone", at: "2026-09-03T01:04:05Z" },
    ]));
    render(<OrgAdminWorkflowGrantsPage />);
    const rows = await screen.findAllByTestId("workflow-grants-audit-row");
    await waitFor(() => expect(within(rows[0]!).getByTestId("workflow-grants-audit-actor").textContent).toBe("李运营"));
    expect(within(rows[1]!).getByTestId("workflow-grants-audit-actor").textContent).toBe("已离开组织的成员");
    expect(document.body.textContent).not.toMatch(/u-other|u-gone/);
    expect(rows[0]!.textContent).toMatch(/2026\/09\/03/);
  });

  it("非管理员：显示组织层无权限说明，不请求数据", async () => {
    sessionState.orgRole = "member";
    render(<OrgAdminWorkflowGrantsPage />);
    expect(screen.getByTestId("denied").textContent).toContain("仅组织管理员");
    expect(api.listWorkflowCapabilityGrants).not.toHaveBeenCalled();
  });

  it("加载失败：显示依赖失败与重试", async () => {
    api.listWorkflowCapabilityGrants.mockRejectedValueOnce(new ApiError(503, "DEPENDENCY_UNAVAILABLE", {})).mockResolvedValueOnce(data());
    render(<OrgAdminWorkflowGrantsPage />);
    expect(await screen.findByText(/权限服务暂时不可用/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /重试/ }));
    expect(await screen.findByTestId("workflow-grant-row-artifact.write")).toBeTruthy();
  });
});

it("同一工作流还缺另一项能力时，不承诺单次授予就能完成", async () => {
  api.listWorkflowCapabilityGrants.mockResolvedValue(data());
  render(<OrgAdminWorkflowGrantsPage />);
  fireEvent.click(within(await screen.findByTestId("workflow-grant-row-artifact.write")).getByTestId("workflow-grant-edit"));
  const impact = await screen.findByTestId("workflow-grant-impact");
  expect(impact).toHaveTextContent("会在对应步骤暂停");
  expect(impact).not.toHaveTextContent("可以继续运行");
  expect(api.setWorkflowCapabilityGrant).not.toHaveBeenCalled();
});

it("切换组织会清掉原组织待确认权限并重新读取清单", async () => {
  api.listWorkflowCapabilityGrants.mockResolvedValueOnce(data()).mockResolvedValue({ grants: [], workflows: [], audit: [] });
  const page = render(<OrgAdminWorkflowGrantsPage />);
  fireEvent.click(within(await screen.findByTestId("workflow-grant-row-artifact.write")).getByTestId("workflow-grant-edit"));
  expect(screen.getByRole("dialog")).toBeVisible();
  sessionState.orgId = "org-2";
  page.rerender(<OrgAdminWorkflowGrantsPage />);
  expect(await screen.findByTestId("workflow-grants-empty")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.listWorkflowCapabilityGrants).toHaveBeenCalledTimes(2);
  expect(api.setWorkflowCapabilityGrant).not.toHaveBeenCalled();
});

it("授予成功、重读失败时显示回执和重试，重试仅拉取清单", async () => {
  api.listWorkflowCapabilityGrants.mockResolvedValueOnce(data()).mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValue(data({ "artifact.write": "write" }));
  render(<OrgAdminWorkflowGrantsPage />);
  fireEvent.click(within(await screen.findByTestId("workflow-grant-row-artifact.write")).getByTestId("workflow-grant-edit"));
  fireEvent.click(screen.getByTestId("workflow-grant-confirm"));
  expect(await screen.findByTestId("dep-failed")).toBeVisible();
  expect(screen.getByTestId("workflow-grants-notice")).toHaveTextContent("已授予");
  fireEvent.click(screen.getByTestId("dep-failed-retry"));
  expect(await screen.findByTestId("workflow-grant-row-artifact.write")).toHaveTextContent("可写入");
  expect(api.setWorkflowCapabilityGrant).toHaveBeenCalledTimes(1);
  expect(api.listWorkflowCapabilityGrants).toHaveBeenCalledTimes(3);
});

it("可按分类标识和关联工作流搜索，能一键清除复合筛选", async () => {
  api.listWorkflowCapabilityGrants.mockResolvedValue(data({ "artifact.write": "write" }));
  render(<OrgAdminWorkflowGrantsPage />);
  const search = await screen.findByLabelText("搜索能力");
  fireEvent.change(search, { target: { value: " ARTIFACT.write " } });
  expect(screen.queryByTestId("workflow-grant-row-notify.inapp")).toBeNull();
  fireEvent.change(search, { target: { value: "w029" } });
  expect(screen.getByTestId("workflow-grant-row-notify.inapp")).toBeVisible();
  fireEvent.change(screen.getByLabelText("状态"), { target: { value: "blocked" } });
  expect(screen.queryByTestId("workflow-grant-row-artifact.write")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "清除筛选条件" }));
  expect(search).toHaveValue("");
  expect(search).toHaveFocus();
  expect(screen.getByTestId("workflow-grant-row-artifact.write")).toBeVisible();
});

it("左右键切换工作流视图，审计时间损坏时表格仍可操作", async () => {
  api.listWorkflowCapabilityGrants.mockResolvedValue(data({}, [
    { eventId: "old", capabilityCategory: "artifact.write", actorId: "u-admin", action: "revoked", fromCap: "write", toCap: "read", at: "not-a-date" },
  ]));
  render(<OrgAdminWorkflowGrantsPage />);
  const initial = await screen.findByTestId("workflow-grants-tab-capability");
  expect(screen.getByTestId("workflow-grants-audit-row")).toHaveTextContent("—");
  initial.focus();
  fireEvent.keyDown(initial, { key: "ArrowRight" });
  await waitFor(() => expect(screen.getByTestId("workflow-grants-tab-workflow")).toHaveFocus());
  expect(screen.getByTestId("workflow-grants-workflow-W029")).toBeVisible();
  expect(api.setWorkflowCapabilityGrant).not.toHaveBeenCalled();
});

it("离开组织后才收到写回执时，不再以新会话加载权限清单", async () => {
  let finish!: () => void;
  api.setWorkflowCapabilityGrant.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  api.listWorkflowCapabilityGrants.mockResolvedValue(data());
  const page = render(<OrgAdminWorkflowGrantsPage />);
  fireEvent.click(within(await screen.findByTestId("workflow-grant-row-artifact.write")).getByTestId("workflow-grant-edit"));
  fireEvent.click(screen.getByTestId("workflow-grant-confirm"));
  expect(screen.getByTestId("workflow-grant-level-read")).toBeDisabled();
  page.unmount();
  await act(async () => finish());
  expect(api.listWorkflowCapabilityGrants).toHaveBeenCalledTimes(1);
});

it("从阻断提醒筛选工作流，切换到变更记录不会写入权限", async () => {
  const snapshot = data({ "artifact.write": "write" });
  snapshot.workflows.push({
    workflowId: "W032", workflowKey: "roadmap-review", title: "Roadmap review",
    capabilities: [{ capabilityCategory: "artifact.write", requiredCap: "write", stageIds: ["persist"] }],
  });
  api.listWorkflowCapabilityGrants.mockResolvedValue(snapshot);
  render(<OrgAdminWorkflowGrantsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "查看受影响的工作流" }));
  expect(screen.getByTestId("workflow-grants-workflow-W029")).toBeVisible();
  expect(screen.queryByTestId("workflow-grants-workflow-W032")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByTestId("workflow-grants-workflow-W032")).toBeVisible();
  fireEvent.click(screen.getByTestId("workflow-grants-tab-audit"));
  expect(screen.getByTestId("workflow-grants-audit-empty")).toBeVisible();
  expect(api.setWorkflowCapabilityGrant).not.toHaveBeenCalled();
  expect(api.revokeWorkflowCapabilityGrant).not.toHaveBeenCalled();
});

it("审计按能力、动作和变更前后等级组合检索，显示计数并在清空时回焦", async () => {
  api.listWorkflowCapabilityGrants.mockResolvedValue(data({}, [
    { eventId: "e2", capabilityCategory: "artifact.write", actorId: "u-other", action: "revoked", fromCap: "write", toCap: "read", at: "2026-09-30T02:00:00Z" },
    { eventId: "e1", capabilityCategory: "artifact.write", actorId: "u-admin", action: "granted", fromCap: "read", toCap: "write", at: "2026-09-30T01:00:00Z" },
  ]));
  render(<OrgAdminWorkflowGrantsPage />);
  fireEvent.click(await screen.findByTestId("workflow-grants-tab-audit"));
  const audit = within(screen.getByTestId("workflow-grants-audit"));
  const search = audit.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "保存产出 授予 只读 可写入" } });
  expect(audit.getByText("显示 1 / 2 项")).toBeVisible();
  expect(audit.getByTestId("workflow-grants-audit-row")).toHaveTextContent("授予");
  fireEvent.change(audit.getByRole("combobox"), { target: { value: "revoked" } });
  expect(audit.getByText("显示 0 / 2 项")).toBeVisible();
  expect(audit.queryByTestId("workflow-grants-audit-row")).toBeNull();
  fireEvent.click(audit.getByRole("button", { name: "清除筛选" }));
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  expect(audit.getByText("显示 2 / 2 项")).toBeVisible();
  expect(audit.getAllByTestId("workflow-grants-audit-row")).toHaveLength(2);
});
