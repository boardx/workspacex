import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { PLATFORM_CATALOG_ORG_ID } from "@repo/contracts/ai-catalog-admin";
const mocks = vi.hoisted(() => ({
  allowed: true,
  checking: false,
  list: vi.fn(),
  detail: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  state: vi.fn(),
  reviews: vi.fn(async () => [] as unknown[]),
  decide: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ status: "authenticated", session: { userId: "operator", sessionToken: "t", currentOrgId: null } }),
}));
vi.mock("@/lib/live-platform-access", () => ({
  usePlatformAccess: () => mocks.checking ? undefined : ({ platformOperator: mocks.allowed }),
}));
vi.mock("@/lib/ai-catalog-admin", () => ({
  listPublicationReviews: mocks.reviews,
  decidePublicationReview: mocks.decide,
  listPlatformAiCatalog: mocks.list,
  getPlatformAiCatalogEntry: mocks.detail,
  createPlatformAiCatalogEntry: mocks.create,
  updatePlatformAiCatalogEntry: mocks.update,
  setPlatformAiCatalogState: mocks.state,
}));
import { PlatformAiCatalog } from "@/components/admin/platform-ai-catalog";
const row = {
  orgId: PLATFORM_CATALOG_ORG_ID,
  kind: "agent" as const,
  id: "agent-other",
  versionId: null,
  name: "Platform agent",
  description: "A concise description",
  avatarUrl: null,
  scope: "organization" as const,
  published: false,
  authoredByMe: true,
  enabled: true,
};
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.allowed = true;
  mocks.checking = false;
});
function setup() {
  mocks.list.mockResolvedValue({ entries: [row], nextCursor: null });
}
it("shows the authored title and purpose for a platform Work Skill with generic metadata", async () => {
  setup();
  mocks.list.mockResolvedValue({
    entries: [{ ...row, kind: "skill", id: "skill-s020", orgId: PLATFORM_CATALOG_ORG_ID, name: "S020", workSkillId: "S020", description: "Skill" }],
    nextCursor: null,
  });
  render(<PlatformAiCatalog kind="skill" />);
  expect(await screen.findByText("高管简报成文")).toBeInTheDocument();
  expect(screen.getByText(/压成一份面向具体读者的简报正文/)).toBeInTheDocument();
  expect(screen.queryByText(/^Skill$/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "高管简报成文" } });
  expect(screen.getByText("高管简报成文")).toBeInTheDocument();
});

it("preserves an organization Skill name that coincides with a built-in identifier", async () => {
  setup();
  mocks.list.mockResolvedValue({
    entries: [{ ...row, kind: "skill", orgId: "org-b", name: "S020", description: "租户自定义用途" }],
    nextCursor: null,
  });
  render(<PlatformAiCatalog kind="skill" />);
  expect(await screen.findByText("S020")).toBeInTheDocument();
  expect(screen.getByText("租户自定义用途")).toBeInTheDocument();
  expect(screen.queryByText("高管简报成文")).not.toBeInTheDocument();
});

describe("explicit platform capability target", () => {
  it("does not fetch platform data for nonoperators", () => {
    mocks.allowed = false;
    render(<PlatformAiCatalog kind="agent" />);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeTruthy();
  });
  it("creates a platform draft without selecting an organization", async () => {
    setup();
    mocks.create.mockResolvedValue({ ...row, orgId: PLATFORM_CATALOG_ORG_ID });
    render(<PlatformAiCatalog kind="agent" />);
    const create = screen.getByRole("button", {
      name: "新建",
    }) as HTMLButtonElement;
    expect(create.disabled).toBe(false);
    await waitFor(() => expect(mocks.list).toHaveBeenCalledWith("agent"));
    fireEvent.click(create);
    fireEvent.change(screen.getByLabelText("名称"), {
      target: { value: "Public assistant" },
    });
    fireEvent.change(screen.getByLabelText("角色指令"), {
      target: { value: "Keep this role" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({
        kind: "agent",
        input: {
          name: "Public assistant",
          description: "",
          instructions: "Keep this role",
          modelId: null,
        },
      }),
    );
  });
  it("loads and preserves the real definition when editing a platform entry", async () => {
    setup();
    mocks.detail.mockResolvedValue({
      entry: row,
      definition: {
        kind: "agent",
        input: {
          name: row.name,
          description: row.description,
          instructions: "Original instructions",
          modelId: "model-b",
        },
      },
    });
    mocks.update.mockResolvedValue(row);
    render(<PlatformAiCatalog kind="agent" />);
    fireEvent.click(await screen.findByText(row.name));
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    const field = (await screen.findByLabelText(
      "角色指令",
    )) as HTMLTextAreaElement;
    expect(field.value).toBe("Original instructions");
    fireEvent.change(screen.getByLabelText("名称"), {
      target: { value: "Updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith(row, {
        kind: "agent",
        input: {
          name: "Updated",
          description: row.description,
          instructions: "Original instructions",
          modelId: "model-b",
        },
      }),
    );
  });
  it("keeps entity identifiers and administrative controls off the card face", async () => {
    setup();
    render(<PlatformAiCatalog kind="agent" />);
    await screen.findByText(row.name);
    const card = screen.getByTestId(`platform-agent-row-agent:${row.id}`);
    expect(within(card).queryByText(row.id)).toBeNull();
    expect(within(card).queryByRole("button", { name: "停用" })).toBeNull();
    fireEvent.click(card);
    expect(screen.getByRole("button", { name: "停用" })).toBeTruthy();
  });
});

it("requires scoped confirmation before disabling and allows retry after failure", async () => {
  setup();
  mocks.state.mockRejectedValueOnce(new Error("Request failed")).mockResolvedValueOnce(undefined);
  render(<PlatformAiCatalog kind="agent" />);
  fireEvent.click(await screen.findByTestId(`platform-agent-row-agent:${row.id}`));
  fireEvent.click(screen.getByRole("button", { name: "停用" }));
  const confirm = () => within(screen.getByTestId("ai-catalog-disable-confirmation"));
  expect(confirm().getByText(row.name)).toBeTruthy();
  expect(confirm().queryByText(row.orgId)).toBeNull();
  fireEvent.click(confirm().getByRole("button", { name: "取消" }));
  expect(mocks.state).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "停用" }));
  fireEvent.click(confirm().getByRole("button", { name: "确认停用" }));
  expect(await confirm().findByRole("alert")).toBeTruthy();
  mocks.list.mockResolvedValue({ entries: [{ ...row, enabled: false, published: true }], nextCursor: null });
  fireEvent.click(confirm().getByRole("button", { name: "确认停用" }));
  await waitFor(() => expect(screen.queryByTestId("ai-catalog-disable-confirmation")).toBeNull());
  expect(mocks.state).toHaveBeenCalledTimes(2);
  expect(mocks.state).toHaveBeenLastCalledWith(expect.objectContaining({ id: row.id }), "disable");
  fireEvent.click(await screen.findByTestId(`platform-agent-row-agent:${row.id}`));
  expect(within(screen.getByTestId("platform-agent-detail")).getByText("已停用")).toBeVisible();
  expect(within(screen.getByTestId("platform-agent-list")).getByText("已停用")).toBeVisible();
  expect(within(screen.getByTestId("platform-agent-detail")).getByText("已发布")).toBeVisible();
});

it("shows legacy Skill contracts as explicitly read-only definitions", async () => {
  setup();
  const legacy = {
    ...row,
    kind: "skill",
    entityType: "skill-contract",
    id: "legacy-contract",
    name: "Legacy contract",
  };
  mocks.list.mockResolvedValue({ entries: [legacy], nextCursor: null });
  mocks.detail.mockResolvedValue({
    entry: legacy,
    definition: {
      kind: "skill-contract",
      input: {
        name: "Legacy contract",
        description: "Legacy instructions",
        source: "自建",
        status: "已启用",
        versionId: null,
        modelRef: null,
        declaration: null,
      },
    },
  });
  render(<PlatformAiCatalog kind="skill" />);
  fireEvent.click(await screen.findByText("Legacy contract"));
  expect(screen.queryByRole("button", { name: "发布" })).toBeNull();
  expect(screen.queryByRole("button", { name: "停用" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "查看详情" }));
  const editor = await screen.findByTestId("ai-catalog-editor");
  expect(within(editor).queryByRole("button", { name: "保存草稿" })).toBeNull();
  expect(within(editor).getByText("Legacy instructions")).toBeTruthy();
});

it("disables pending pagination, deduplicates rows and stops repeated cursors", async () => {
  setup();
  let finish!: (value: unknown) => void;
  mocks.list.mockResolvedValueOnce({ entries: [{ ...row, description: "agent" }], nextCursor: "page-2" })
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  render(<PlatformAiCatalog kind="agent" />);
  const more = await screen.findByRole("button", { name: "加载更多" });
  expect(screen.queryByText("agent", { exact: true })).toBeNull();
  fireEvent.click(more);
  fireEvent.click(more);
  expect(more).toBeDisabled();
  expect(mocks.list).toHaveBeenCalledTimes(2);
  expect(mocks.list).toHaveBeenLastCalledWith("agent", "page-2");
  finish({ entries: [row], nextCursor: "page-2" });
  await waitFor(() => expect(screen.queryByRole("button", { name: "加载更多" })).toBeNull());
  expect(screen.getAllByText(row.name)).toHaveLength(1);
});

it.each(["agent", "skill"] as const)("lists platform %s entries without organization controls", async (kind) => {
  setup();
  mocks.list.mockResolvedValue({ entries: [{ ...row, kind }], nextCursor: null });
  render(<PlatformAiCatalog kind={kind} />);
  await screen.findByText(row.name);
  expect(mocks.list).toHaveBeenCalledWith(kind);
  expect(screen.queryByLabelText("管理范围")).toBeNull();
  expect(screen.queryByLabelText("搜索组织")).toBeNull();
  expect(screen.queryByRole("region", { name: /平台公共/ })).toBeNull();
});

it("reviews the submitted immutable version and refreshes the review queue", async () => {
  setup();
  const submission = {
    submittedAt:"2026-12-12T00:00:00Z",reviewedAt:null,reviewedBy:null,rejectionReason:null,
    id: "review-1", kind: "agent", versionId: "frozen-version", entityId: "original-agent",
    orgId:"tenant", status:"pending", definition:{kind:"agent",input:{name:"Submitted name",description:"Submitted description",instructions:"Frozen prompt"}}
  };
  mocks.reviews.mockResolvedValueOnce([submission]).mockResolvedValueOnce([submission]).mockResolvedValueOnce([{...submission,status:"approved"}]);
  render(<PlatformAiCatalog kind="agent" />);
  fireEvent.click(screen.getByRole("button", { name: "发布审核" }));
  expect(await screen.findByText("Frozen prompt")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"审核通过"}));
  await waitFor(()=>expect(mocks.decide).toHaveBeenCalledWith("review-1",{decision:"approve"}));
  await waitFor(()=>expect(screen.queryByText("Frozen prompt")).toBeNull());
  fireEvent.click(screen.getByRole("button",{name:"已通过"}));
  expect(await screen.findByText("Frozen prompt")).toBeInTheDocument();
});

it("shows the returned reason and the reviewer's decision after reload", async () => {
  setup();
  const pending = {
    id:"changes",orgId:"org-a",entityId:"draft",kind:"agent",status:"pending",versionId:"frozen",
    submittedBy:"author",submittedAt:"2026-12-12T10:00:00Z",reviewedAt:null,reviewedBy:null,rejectionReason:null,
    definition:{kind:"agent",input:{name:"Review this",description:"Definition",instructions:"Frozen prompt"}},
  };
  const returned = {...pending,status:"rejected",reviewedAt:"2026-12-13T11:00:00Z",reviewedBy:"reviewer-b",rejectionReason:"Clarify intended use"};
  mocks.reviews.mockResolvedValueOnce([pending]).mockResolvedValueOnce([pending]).mockResolvedValueOnce([returned]);
  render(<PlatformAiCatalog kind="agent"/>);
  fireEvent.click(screen.getByRole("button", { name: "发布审核" }));
  const reject=await screen.findByRole("button",{name:"退回"});
  expect(reject).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox",{name:"审核理由（必填）"}),{target:{value:" Clarify intended use "}});
  fireEvent.click(reject);
  await waitFor(()=>expect(mocks.decide).toHaveBeenCalledWith("changes",{decision:"return",reason:"Clarify intended use"}));
  await waitFor(()=>expect(screen.queryByText("Frozen prompt")).toBeNull());
  fireEvent.click(screen.getByRole("button",{name:"已退回"}));
  expect(await screen.findByText("Clarify intended use")).toBeVisible();
  expect(screen.getByText("reviewer-b")).toBeVisible();
  expect(document.querySelector('time[datetime="2026-12-13T11:00:00Z"]')).toBeTruthy();
});

it("keeps both management endpoints closed until platform access is confirmed", async () => {
  setup();
  mocks.checking = true;
  render(<PlatformAiCatalog kind="agent" />);
  expect(mocks.reviews).not.toHaveBeenCalled();
  expect(mocks.list).not.toHaveBeenCalled();
  mocks.checking = false;
  fireEvent.click(screen.getByRole("button", { name: /重试/ }));
  expect(await screen.findByText(row.name)).toBeVisible();
});

it.each([false, undefined])("does not offer mutations without explicit authorship (%s)", async authoredByMe => {
  mocks.list.mockResolvedValue({ entries: [{ ...row, authoredByMe }], nextCursor: null });
  render(<PlatformAiCatalog kind="agent" />);
  fireEvent.click(await screen.findByText(row.name));
  const detail = within(screen.getByTestId("platform-agent-detail"));
  expect(detail.getByRole("button", { name: "查看正文" })).toBeVisible();
  expect(detail.queryByRole("button", { name: /停用|编辑|发布/ })).toBeNull();
  expect(detail.queryByRole("combobox")).toBeNull();
});

it.each(["agent", "skill"] as const)("filters %s drafts using ownership and the current version", async kind => {
  const pending = { ...row, kind, reviewStatus: "pending", hasDraft: true };
  mocks.list.mockResolvedValue({
    entries: [
      pending,
      { ...row, kind, id: "owned", name: "Own draft" },
      { ...row, kind, id: "other", name: "Another author", authoredByMe: false },
      { ...row, kind, id: "published", name: "Published entry", published: true },
    ],
    nextCursor: null,
  });
  render(<PlatformAiCatalog kind={kind} />);
  await screen.findByText("Published entry");
  fireEvent.click(screen.getByRole("button", { name: "我的草稿" }));
  const list = within(screen.getByTestId(`platform-${kind}-list`));
  expect(list.getByText("Own draft")).toBeVisible();
  expect(list.queryByText("Another author")).toBeNull();
  expect(list.queryByText("Published entry")).toBeNull();
  expect(Boolean(list.queryByText(row.name))).toBe(kind === "agent");
  expect(mocks.list).toHaveBeenCalledTimes(1);
});

it("ignores a late preview after changing to drafts", async () => {
  setup();
  let finish!: (result: unknown) => void;
  mocks.detail.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<PlatformAiCatalog kind="agent" />);
  fireEvent.click(await screen.findByText(row.name));
  fireEvent.click(screen.getByRole("button", { name: "查看正文" }));
  fireEvent.click(screen.getByRole("button", { name: "我的草稿" }));
  await act(async () => {
    finish({ entry: row, definition: { kind: "agent", input: { instructions: "Old entry" } } });
  });
  expect(screen.queryByTestId("catalog-preview")).toBeNull();
  expect(screen.queryByTestId("platform-agent-detail")).toBeNull();
  expect(screen.getByRole("button", { name: "新建" })).toBeEnabled();
});

it("checks the audience before publishing and never submits a cancelled change", async () => {
  setup();
  mocks.state.mockResolvedValueOnce(undefined);
  render(<PlatformAiCatalog kind="agent" />);
  fireEvent.click(await screen.findByTestId(`platform-agent-row-agent:${row.id}`));
  const open = () => fireEvent.click(screen.getByRole("button", { name: "发布" }));
  open();
  const dialog = () => within(screen.getByTestId("ai-catalog-publish-confirmation"));
  expect(dialog().getByText(/所有组织都能/)).toBeVisible();
  fireEvent.click(dialog().getByRole("button", { name: "取消" }));
  expect(mocks.state).not.toHaveBeenCalled();
  open();
  fireEvent.click(dialog().getByRole("button", { name: "确认提交" }));
  await waitFor(() => expect(screen.queryByTestId("ai-catalog-publish-confirmation")).toBeNull());
  expect(mocks.state).toHaveBeenCalledWith(expect.objectContaining({ id: row.id }), "publish", { audience: "all" });
});
