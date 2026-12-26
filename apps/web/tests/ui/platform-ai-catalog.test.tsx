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
  orgs: vi.fn(),
  detail: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  state: vi.fn(),
  reviews: vi.fn().mockResolvedValue({
    entries: [], nextCursor: null, counts: { pending: 0, approved: 0, rejected: 0 },
  }),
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
vi.mock("@/lib/live-platform-organizations", () => ({ listPlatformOrganizations: mocks.orgs }));
vi.mock("@/lib/ai-catalog-admin", () => ({
  listCatalogReviews: mocks.reviews,
  decidePublicationReview: mocks.decide,
  listPlatformAiCatalog: mocks.list,
  getPlatformAiCatalogEntry: mocks.detail,
  createPlatformAiCatalogEntry: mocks.create,
  updatePlatformAiCatalogEntry: mocks.update,
  setPlatformAiCatalogState: mocks.state,
}));
import { CatalogPublicationReviews } from "@/components/admin/catalog-publication-reviews";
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
  // The platform's own disabled entry also uses public scope, without tenant state.
  mocks.list.mockResolvedValue({ entries: [{ ...row, scope: "public", orgId: null, enabled: false, published: true }], nextCursor: null });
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

function reviewPage(entries: { status: string }[]) {
  const count = (status: string) => entries.filter(row => row.status === status).length;
  return {
    entries, nextCursor: null,
    counts: { pending: count("pending"), approved: count("approved"), rejected: count("rejected") },
  };
}

it("reviews the submitted immutable version and refreshes the review queue", async () => {
  setup();
  const submission = {
    submittedAt:"2026-12-12T00:00:00Z",reviewedAt:null,reviewedBy:null,rejectionReason:null,
    id: "review-1", kind: "agent", versionId: "frozen-version", entityId: "original-agent",
    orgId:"tenant", status:"pending", definition:{kind:"agent",input:{name:"Submitted name",description:"Submitted description",instructions:"Frozen prompt"}}
  };
  const pending = reviewPage([submission]);
  const approved = reviewPage([{ ...submission, status: "approved" }]);
  mocks.reviews.mockResolvedValueOnce({ ...pending, entries: [] })
    .mockResolvedValueOnce(pending).mockResolvedValueOnce(approved).mockResolvedValueOnce(approved);
  render(<PlatformAiCatalog kind="agent" />);
  expect(mocks.reviews).toHaveBeenCalledWith("agent", { countsOnly: "true" });
  fireEvent.click(screen.getByRole("button", { name: "发布审核" }));
  expect(await screen.findByText("Frozen prompt")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "全部状态" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button",{name:"审核通过"}));
  await waitFor(()=>expect(mocks.decide).toHaveBeenCalledWith("review-1",{decision:"approve"}));
  await waitFor(() => expect(screen.getByRole("button", { name: "已通过" })).toHaveTextContent("1"));
  expect(screen.queryByRole("button", { name: "审核通过" })).toBeNull();
  expect(screen.getByText("Frozen prompt")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"已通过"}));
  expect(await screen.findByText("Frozen prompt")).toBeInTheDocument();
  expect(mocks.reviews).toHaveBeenLastCalledWith("agent", expect.objectContaining({ status: "approved" }));
});

it("shows the returned reason and the reviewer's decision after reload", async () => {
  setup();
  const pending = {
    id:"changes",orgId:"org-a",entityId:"draft",kind:"agent",status:"pending",versionId:"frozen",
    submittedBy:"author",submittedAt:"2026-12-12T10:00:00Z",reviewedAt:null,reviewedBy:null,rejectionReason:null,
    definition:{kind:"agent",input:{name:"Review this",description:"Definition",instructions:"Frozen prompt"}},
  };
  const returned = {...pending,status:"rejected",reviewedAt:"2026-12-13T11:00:00Z",reviewedBy:"reviewer-b",rejectionReason:"Clarify intended use"};
  mocks.reviews.mockResolvedValueOnce({ ...reviewPage([pending]), entries: [] })
    .mockResolvedValueOnce(reviewPage([pending]))
    .mockResolvedValueOnce(reviewPage([returned]))
    .mockResolvedValueOnce(reviewPage([returned]));
  render(<PlatformAiCatalog kind="agent"/>);
  fireEvent.click(screen.getByRole("button", { name: "发布审核" }));
  const reject=await screen.findByRole("button",{name:"退回"});
  expect(reject).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox",{name:"审核理由（必填）"}),{target:{value:" Clarify intended use "}});
  fireEvent.click(reject);
  await waitFor(()=>expect(mocks.decide).toHaveBeenCalledWith("changes",{decision:"return",reason:"Clarify intended use"}));
  expect(await screen.findByText("Clarify intended use")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"已退回"}));
  expect(await screen.findByText("Clarify intended use")).toBeVisible();
  expect(mocks.reviews).toHaveBeenLastCalledWith("agent", expect.objectContaining({ status: "rejected" }));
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

it.each(["agent", "skill"] as const)("requests the operator's %s drafts before pagination", async kind => {
  const pending = { ...row, kind, reviewStatus: "pending", hasDraft: true };
  const own = { ...row, kind, id: "owned", name: "Own draft" };
  mocks.list.mockResolvedValueOnce({
    entries: [
      pending,
      own,
      { ...row, kind, id: "other", name: "Another author", authoredByMe: false },
      { ...row, kind, id: "published", name: "Published entry", published: true },
    ],
    nextCursor: "all-next",
  }).mockResolvedValueOnce({
    entries: kind === "agent" ? [pending, own] : [own],
    nextCursor: "drafts-next",
  }).mockResolvedValueOnce({
    entries: [{ ...own, id: "last", name: "Final draft" }], nextCursor: null,
  });
  render(<PlatformAiCatalog kind={kind} />);
  await screen.findByText("Published entry");
  expect(screen.getByTestId(`platform-${kind}-source`)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "我的草稿" }));
  const list = within(await screen.findByTestId(`platform-${kind}-list`));
  expect(list.getByText("Own draft")).toBeVisible();
  expect(list.queryByText("Another author")).toBeNull();
  expect(list.queryByText("Published entry")).toBeNull();
  expect(Boolean(list.queryByText(row.name))).toBe(kind === "agent");
  expect(mocks.list).toHaveBeenCalledTimes(2);
  expect(mocks.list).toHaveBeenLastCalledWith(kind, undefined, "drafts");
  expect(screen.queryByTestId(`platform-${kind}-source`)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
  expect(await list.findByText("Final draft")).toBeVisible();
  expect(mocks.list).toHaveBeenLastCalledWith(kind, "drafts-next", "drafts");
  fireEvent.click(list.getByText("Own draft"));
  expect(await screen.findByTestId(`platform-${kind}-detail`)).toHaveTextContent(/创建者.*我创建的/);
});

it.each(["agent", "skill"] as const)("ignores an old %s page when switching to the operator's drafts", async kind => {
  const own = { ...row, kind, id: "own", name: "Own entry" };
  let finish!: (value: unknown) => void;
  mocks.list.mockResolvedValueOnce({ entries: [own], nextCursor: "all-next" })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ entries: [], nextCursor: null });
  render(<PlatformAiCatalog kind={kind} />);
  fireEvent.click(await screen.findByRole("button", { name: "加载更多" }));
  fireEvent.click(screen.getByRole("button", { name: "我的草稿" }));
  await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(3));
  await act(async () => finish({ entries: [own], nextCursor: "obsolete" }));
  expect(screen.queryByText(own.name)).toBeNull();
  expect(screen.queryByRole("button", { name: "加载更多" })).toBeNull();
  expect(mocks.reviews).toHaveBeenCalledWith(kind, { countsOnly: "true" });
});

it.each(["agent", "skill"] as const)("retries a failed automatic %s page only on demand and keeps previous rows", async kind => {
  const callbacks: (() => void)[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      callbacks.push(() => callback([{ isIntersecting: true }]));
    }
    observe() {}
    disconnect() {}
  });
  try {
    const own = { ...row, kind, id: "own", name: "First entry" };
    mocks.list.mockResolvedValueOnce({ entries: [own], nextCursor: "next" })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ entries: [own, { ...own, id: "last", name: "Last entry" }], nextCursor: null });
    render(<PlatformAiCatalog kind={kind} />);
    const button = await screen.findByRole("button", { name: "加载更多" });
    await act(async () => { callbacks[0]!(); callbacks[0]!(); });
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(callbacks).toHaveLength(1);
    expect(screen.getByText(own.name)).toBeVisible();
    fireEvent.click(button);
    expect(await screen.findByText("Last entry")).toBeVisible();
    expect(screen.getAllByText(own.name)).toHaveLength(1);
    expect(mocks.list).toHaveBeenCalledTimes(3);
    expect(button).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(["agent", "skill"] as const)("resets %s review pagination on filter changes and ignores late pages", async kind => {
  const submitted = {
    id: "review-1", kind, status: "pending", submittedBy: "author", orgId: "org-1",
    submittedAt: "2026-12-22T09:00:00Z", versionId: "version-1", entityId: "entry-1",
    definition: { kind, input: { name: "Pending entry", [kind === "agent" ? "instructions" : "content"]: "Body" } },
  };
  const counts = { pending: 2, approved: 1, rejected: 0 };
  let finish!: (value: unknown) => void;
  mocks.reviews.mockResolvedValueOnce({ entries: [submitted], nextCursor: "older", counts })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ entries: [], nextCursor: null, counts })
    .mockResolvedValueOnce({ entries: [submitted], nextCursor: null, counts });
  render(<CatalogPublicationReviews kind={kind} />);
  const reason = await screen.findByLabelText("审核理由（必填）");
  fireEvent.change(reason, { target: { value: "Please clarify" } });
  expect(screen.getByRole("button", { name: "全部状态" })).toHaveTextContent("3");
  fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
  expect(mocks.reviews).toHaveBeenLastCalledWith(kind, expect.objectContaining({ cursor: "older" }));
  fireEvent.click(screen.getByRole("button", { name: "已通过" }));
  await waitFor(() => expect(mocks.reviews).toHaveBeenLastCalledWith(kind, {
    status: "approved", search: undefined, cursor: undefined,
  }));
  await act(async () => finish({ entries: [submitted], nextCursor: null, counts }));
  expect(screen.queryByText("Pending entry")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "全部状态" }));
  expect(await screen.findByLabelText("审核理由（必填）")).toHaveValue("Please clarify");
});

it("restores the preview trigger after closing the asynchronous body dialog", async () => {
  setup();
  mocks.detail.mockResolvedValueOnce({
    entry: row, definition: { kind: "agent", input: { instructions: "Preview text" } },
  });
  render(<PlatformAiCatalog kind="agent" />);
  fireEvent.click(await screen.findByText(row.name));
  const trigger = screen.getByRole("button", { name: "查看正文" });
  fireEvent.click(trigger);
  expect(await screen.findByText("Preview text")).toBeVisible();
  fireEvent.click(screen.getByTestId("catalog-preview-close"));
  await waitFor(() => expect(trigger).toHaveFocus());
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
  const detail = within(screen.getByTestId("platform-agent-detail"));
  expect(detail.queryByRole("combobox")).toBeNull();
  expect(detail.queryByText("管理范围")).toBeNull();
  expect(mocks.orgs).not.toHaveBeenCalled();
  const open = () => fireEvent.click(screen.getByRole("button", { name: "发布" }));
  open();
  const dialog = () => within(screen.getByTestId("ai-catalog-publish-confirmation"));
  expect(dialog().getByLabelText("发布范围")).toHaveValue("all");
  expect(dialog().getByText(/所有组织都能/)).toBeVisible();
  expect(mocks.orgs).not.toHaveBeenCalled();
  fireEvent.click(dialog().getByRole("button", { name: "取消" }));
  expect(mocks.state).not.toHaveBeenCalled();
  open();
  fireEvent.click(dialog().getByRole("button", { name: "确认提交" }));
  await waitFor(() => expect(screen.queryByTestId("ai-catalog-publish-confirmation")).toBeNull());
  expect(mocks.state).toHaveBeenCalledWith(expect.objectContaining({ id: row.id }), "publish", { audience: "all" });
});

it("only chooses recipients in the Agent publication dialog and never carries them to another Agent", async () => {
  const first = { ...row, versionId: "immutable-v1" };
  const second = { ...row, id: "second", name: "Second agent" };
  mocks.list.mockResolvedValue({ entries: [first, second], nextCursor: null });
  const org = { orgId: "org-a", name: "North" };
  mocks.orgs.mockResolvedValue({ organizations: [org], nextCursor: null });
  mocks.state.mockResolvedValueOnce(undefined);
  render(<PlatformAiCatalog kind="agent" />);
  fireEvent.click(await screen.findByText(first.name));
  const open = () => {
    fireEvent.click(screen.getByRole("button", { name: "发布" }));
    return within(screen.getByTestId("ai-catalog-publish-confirmation"));
  };
  const dialog = open();
  fireEvent.change(dialog.getByLabelText("发布范围"), { target: { value: "organizations" } });
  const confirm = dialog.getByRole("button", { name: "确认提交" });
  expect(confirm).toBeDisabled();
  const recipient = await dialog.findByRole("checkbox");
  fireEvent.click(recipient);
  expect(confirm).toBeEnabled();
  expect(dialog.getByText(/immutable-v1/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "清空选择" }));
  expect(confirm).toBeDisabled();
  fireEvent.click(recipient);
  fireEvent.click(dialog.getByRole("button", { name: "取消" }));
  expect(mocks.state).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByTestId("platform-agent-list")).getByText(second.name));
  const next = open();
  expect(next.getByLabelText("发布范围")).toHaveValue("all");
  fireEvent.change(next.getByLabelText("发布范围"), { target: { value: "organizations" } });
  expect(next.getByRole("button", { name: "确认提交" })).toBeDisabled();
  fireEvent.click(await next.findByRole("checkbox"));
  fireEvent.click(next.getByRole("button", { name: "确认提交" }));
  await waitFor(() => expect(screen.queryByTestId("ai-catalog-publish-confirmation")).toBeNull());
  expect(mocks.state).toHaveBeenCalledWith(second, "publish", { audience: "organizations", targetOrgIds: ["org-a"] });
});

describe("目录查找与浏览", () => {
  const entries = [
    { ...row, id: "ten", name: "Brief 10", versionId: "V-780", description: "Analysis across teams", published: true },
    { ...row, id: "two", name: "Brief 2", versionId: "V-781", description: "Team review", enabled: false, published: true },
    { ...row, id: "one", name: "Brief 1", versionId: "V-782", authoredByMe: false },
  ];
  const list = () => within(screen.getByTestId("platform-agent-list"));
  const detail = () => within(screen.getByTestId("platform-agent-detail"));
  const search = () => screen.getByRole("searchbox");
  async function open() {
    mocks.list.mockResolvedValue({ entries, nextCursor: null });
    render(<PlatformAiCatalog kind="agent" />);
    await screen.findByTestId("platform-agent-list");
  }
  it("searches full-width terms across the description, name and version, and clears only text on Escape", async () => {
    await open();
    fireEvent.change(screen.getByTestId("platform-agent-status"), { target: { value: "已发布" } });
    fireEvent.change(search(), { target: { value: "  REVIEW  ｂｒｉｅｆ   v-781" } });
    expect(list().getAllByRole("button")).toHaveLength(1);
    expect(list().getByText("Brief 2")).toBeInTheDocument();
    fireEvent.keyDown(search(), { key: "Escape" });
    expect(search()).toHaveValue("");
    expect(list().getAllByRole("button")).toHaveLength(2);
    expect(mocks.list).toHaveBeenCalledTimes(1);
  });
  it("combines availability with publication and authorship and restores focus after clearing all filters", async () => {
    await open();
    fireEvent.change(screen.getByTestId("platform-agent-availability"), { target: { value: "disabled" } });
    expect(list().getAllByRole("button")).toHaveLength(1);
    expect(list().getByText("已停用")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("platform-agent-source"), { target: { value: "其他作者" } });
    expect(screen.getByTestId("platform-agent-no-match")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "清空筛选" }));
    expect(search()).toHaveFocus();
    expect(list().getAllByRole("button")).toHaveLength(3);
    fireEvent.change(screen.getByTestId("platform-agent-availability"), { target: { value: "unavailable" } });
    expect(list().getByText("Brief 1")).toBeInTheDocument();
  });
  it("sorts by localized numeric names and retains the selected item and its position", async () => {
    await open();
    fireEvent.click(list().getByText("Brief 10"));
    fireEvent.click(screen.getByRole("button", { name: "按名称升序排列" }));
    expect(list().getAllByRole("button")[0]).toHaveTextContent("Brief 1");
    expect(detail().getByText("3 / 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "按名称降序排列" }));
    expect(detail().getByText("1 / 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "恢复目录默认顺序" }));
    expect(list().getAllByRole("button")[0]).toHaveTextContent("Brief 10");
    expect(mocks.list).toHaveBeenCalledTimes(1);
  });
  it("keeps IME and input shortcuts isolated, navigates results, opens and closes with focus restoration", async () => {
    await open();
    const rows = list().getAllByRole("button");
    fireEvent.keyDown(search(), { key: "Enter", isComposing: true });
    expect(screen.queryByTestId("platform-agent-detail")).toBeNull();
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(rows[0]!, { key: "End" });
    expect(rows[2]).toHaveFocus();
    fireEvent.keyDown(rows[2]!, { key: "ArrowUp" });
    expect(rows[1]).toHaveFocus();
    fireEvent.keyDown(rows[1]!, { key: "Home" });
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(search(), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("platform-agent-detail")).toHaveFocus());
    fireEvent.click(detail().getByRole("button", { name: "发布" }));
    fireEvent.keyDown(screen.getByLabelText("发布范围"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("ai-catalog-publish-confirmation")).toBeNull());
    expect(detail().getByText("Brief 10")).toBeInTheDocument();
    const next = detail().getByRole("button", { name: "下一个条目" });
    next.focus();
    fireEvent.click(next);
    expect(next).toHaveFocus();
    fireEvent.click(next);
    expect(next).toBeDisabled();
    expect(screen.getByTestId("platform-agent-detail")).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(rows[2]).toHaveFocus());
  });
  it("keeps selection on refresh only while the same item exists", async () => {
    await open();
    fireEvent.click(list().getByText("Brief 2"));
    mocks.list.mockResolvedValueOnce({ entries: [{ ...entries[1], name: "After refresh" }], nextCursor: null });
    fireEvent.click(screen.getByTestId("platform-agent-refresh"));
    await waitFor(() => expect(detail().getByText("After refresh")).toBeInTheDocument());
    mocks.list.mockResolvedValueOnce({ entries: [entries[0]], nextCursor: null });
    fireEvent.click(screen.getByTestId("platform-agent-refresh"));
    await screen.findByText("Brief 10");
    expect(screen.queryByTestId("platform-agent-detail")).toBeNull();
  });
});

describe("编辑与发布保护", () => {
  async function create(kind: "agent" | "skill" = "agent", importing = false) {
    mocks.list.mockResolvedValue({ entries: [], nextCursor: null });
    render(<PlatformAiCatalog kind={kind} />);
    await screen.findByTestId(`platform-${kind}-empty`);
    fireEvent.click(screen.getByRole("button", { name: importing ? "导入" : "新建" }));
    return within(screen.getByTestId("ai-catalog-editor"));
  }

  it("requires meaningful names and Skill content, focuses the first invalid field and protects dirty changes", async () => {
    const editor = await create("skill");
    expect(editor.getByRole("heading", { name: "新建 Skill" })).toBeVisible();
    for (const label of ["名称", "稳定名称", "SKILL.md 内容"]) {
      fireEvent.change(editor.getByLabelText(label), { target: { value: "   " } });
    }
    fireEvent.click(editor.getByRole("button", { name: "保存草稿" }));
    expect(editor.getAllByRole("alert")).toHaveLength(3);
    expect(editor.getByLabelText("名称")).toHaveFocus();
    expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.change(editor.getByLabelText("名称"), { target: { value: "Keep this" } });
    fireEvent.click(editor.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    expect(editor.getByLabelText("名称")).toHaveValue("Keep this");
    fireEvent.click(screen.getByTestId("ai-catalog-editor-close"));
    fireEvent.click(screen.getByRole("button", { name: "放弃修改" }));
    expect(screen.queryByTestId("ai-catalog-editor")).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("associates each required Skill field with its count, blur warning and applicable hint", async () => {
    const editor = await create("skill");
    for (const [label, warning] of [
      ["名称", /请输入名称/], ["稳定名称", /请输入稳定名称/], ["SKILL.md 内容", /请填写 Skill 正文/],
    ] as const) {
      const field = editor.getByLabelText(label);
      expect(field).toHaveAccessibleDescription(/0 \/ \d+/);
      fireEvent.change(field, { target: { value: "  " } });
      expect(field).toHaveAttribute("aria-invalid", "false");
      fireEvent.blur(field);
      expect(field).toHaveAccessibleDescription(warning);
      expect(field).toHaveAttribute("aria-invalid", "true");
      if (label === "稳定名称") expect(field).toHaveAccessibleDescription(/meeting-notes/);
      fireEvent.change(field, { target: { value: "test" } });
      expect(field).toHaveAccessibleDescription(/4 \/ \d+/);
      expect(field).not.toHaveAccessibleDescription(warning);
      expect(editor.queryByRole("alert")).toBeNull();
    }
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each(["metaKey", "ctrlKey"])("saves with %s+S once, respecting validation, composition and busy state", async key => {
    const editor = await create();
    const name = editor.getByLabelText("名称");
    const body = editor.getByLabelText("角色指令");
    fireEvent.blur(body);
    expect(body).toHaveAttribute("aria-invalid", "false");
    const shortcut = { key: "s", [key]: true };
    fireEvent.keyDown(body, shortcut);
    expect(name).toHaveFocus();
    expect(name).toHaveAccessibleDescription(/请输入名称/);
    fireEvent.change(name, { target: { value: row.name } });
    fireEvent.keyDown(name, { ...shortcut, isComposing: true });
    fireEvent.keyDown(name, { ...shortcut, repeat: true });
    expect(mocks.create).not.toHaveBeenCalled();
    let finish!: () => void;
    mocks.create.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(row); }));
    fireEvent.keyDown(name, shortcut);
    expect(name).toBeDisabled();
    fireEvent.keyDown(name, shortcut);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
    expect(screen.queryByTestId("ai-catalog-editor")).toBeNull();
  });

  it("reports overlong Skill fields while typing and preserves pasted values for correction", async () => {
    const editor = await create("skill");
    const fields = [["名称", 201], ["简短描述", 2001], ["稳定名称", 201]] as const;
    for (const [label, length] of fields) {
      const field = editor.getByLabelText(label);
      const value = "长".repeat(length);
      expect(field).not.toHaveAttribute("maxlength");
      fireEvent.change(field, { target: { value } });
      expect(field).toHaveValue(value);
      expect(field).toHaveAttribute("aria-invalid", "true");
    }
    expect(editor.getAllByRole("alert")).toHaveLength(3);
    fireEvent.change(editor.getByLabelText("名称"), { target: { value: "Updated" } });
    expect(editor.getAllByRole("alert")).toHaveLength(2);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("refuses an oversized model ID or instructions without truncating the draft", async () => {
    const editor = await create();
    expect(editor.getByRole("heading", { name: "新建 Agent" })).toBeVisible();
    fireEvent.change(editor.getByLabelText("名称"), { target: { value: "Agent" } });
    fireEvent.change(editor.getByLabelText("模型 ID（可选）"), { target: { value: "a".repeat(256) } });
    fireEvent.change(editor.getByLabelText("角色指令"), { target: { value: "x".repeat(100001) } });
    expect(editor.getAllByRole("alert")).toHaveLength(2);
    fireEvent.click(editor.getByRole("button", { name: "保存草稿" }));
    expect(editor.getAllByRole("alert")).toHaveLength(2);
    expect(editor.getByLabelText("模型 ID（可选）")).toHaveFocus();
    expect(editor.getByLabelText("模型 ID（可选）")).toHaveValue("a".repeat(256));
    expect(editor.getByLabelText("角色指令")).toHaveValue("x".repeat(100001));
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("disables editing while parsing, names the file and retains input after an invalid import", async () => {
    const editor = await create("agent", true);
    const file = editor.getByLabelText("从 Agent JSON 导入");
    const choose = (content: unknown) => fireEvent.change(file, { target: { files: [content] } });
    choose({ name: "example.json", size: 1024, text: async () => JSON.stringify({ name: "From file", instructions: "Answer" }) });
    expect(editor.getByLabelText("名称")).toBeDisabled();
    expect(editor.getByRole("button", { name: "保存草稿" })).toBeDisabled();
    expect(await editor.findByText(/example.json/, {}, { timeout: 15000 })).toBeInTheDocument();
    expect(editor.getByLabelText("名称")).toHaveValue("From file");
    choose({ name: "bad.json", size: 1, text: async () => "{" });
    expect(await editor.findByRole("alert")).toHaveTextContent("JSON");
    expect(editor.getByText(/example\.json/)).toBeVisible();
    expect(editor.getByLabelText("名称")).toHaveValue("From file");
    choose({ size: 4100001 });
    expect(editor.getByRole("alert")).toHaveTextContent("4100000");
  });

  it("only replaces an edited import after explicit confirmation", async () => {
    const editor = await create("agent", true);
    const file = editor.getByLabelText("从 Agent JSON 导入");
    function select(name: string, instructions: string) {
      const text = async () => JSON.stringify({ name, instructions });
      fireEvent.change(file, { target: { files: [{ name: name + ".json", size: 100, text }] } });
    }
    select("first", "First instructions");
    await editor.findByText(/first\.json/, {}, { timeout: 15000 });
    const name = editor.getByLabelText("名称");
    const body = editor.getByLabelText("角色指令");
    fireEvent.change(name, { target: { value: "Edited name" } });
    select("second", "New instructions");
    const keep = await screen.findByRole("button", { name: "保留当前内容" });
    expect(name).toHaveValue("Edited name");
    expect(body).toHaveValue("First instructions");
    fireEvent.click(keep);
    expect(editor.getByText(/first\.json/)).toBeVisible();
    expect(name).toHaveValue("Edited name");
    expect(body).toHaveValue("First instructions");
    select("second", "New instructions");
    fireEvent.click(await screen.findByRole("button", { name: "替换内容" }));
    expect(editor.getByText(/second\.json/)).toBeVisible();
    expect(name).toHaveValue("second");
    expect(body).toHaveValue("New instructions");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("preserves selected Skill recipients across searches and shows exact recipients and version before publication", async () => {
    const entry = { ...row, kind: "skill", versionId: "immutable-v1" };
    mocks.list.mockResolvedValue({ entries: [entry], nextCursor: null });
    const org = { orgId: "org-a", name: "North" };
    mocks.orgs.mockResolvedValueOnce({ organizations: [org, org, { orgId: PLATFORM_CATALOG_ORG_ID, name: "Hidden" }], nextCursor: null });
    mocks.orgs.mockResolvedValueOnce({ organizations: [], nextCursor: null });
    render(<PlatformAiCatalog kind="skill" />);
    fireEvent.click(await screen.findByText(row.name));
    fireEvent.keyDown(screen.getByLabelText("管理范围"), { key: "Escape" });
    fireEvent.change(screen.getByLabelText("管理范围"), { target: { value: "organizations" } });
    const checkbox = await screen.findByRole("checkbox");
    fireEvent.click(checkbox);
    fireEvent.click(within(screen.getByTestId("platform-skill-list")).getByText(row.name));
    expect(checkbox).toBeChecked();
    fireEvent.change(screen.getByLabelText("搜索组织"), { target: { value: "South" } });
    expect(await screen.findByText("没有匹配的组织。", {}, { timeout: 10000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "发布" }));
    const dialog = screen.getByTestId("ai-catalog-publish-confirmation");
    expect(dialog).toHaveTextContent("org-a");
    expect(dialog).toHaveTextContent("North");
    expect(dialog).toHaveTextContent("immutable-v1");
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "清空选择" }));
    expect(screen.getByRole("button", { name: "发布" })).toBeDisabled();
    expect(mocks.state).not.toHaveBeenCalled();
  });

  it("searches immutable reviews by submitter and version without replacing the typed return reason", async () => {
    const review = {
      id: "req-a", kind: "agent", submittedBy: "writer-a", submittedAt: "2026-12-10T12:00:00Z",
      orgId: "org-x", entityId: "agent-x", versionId: "v-900", status: "pending",
      definition: { kind: "agent", input: { name: "Spec", instructions: "Review content" } },
    };
    mocks.reviews.mockResolvedValueOnce(reviewPage([review]))
      .mockResolvedValueOnce(reviewPage([]))
      .mockResolvedValueOnce(reviewPage([review]));
    render(<CatalogPublicationReviews kind="agent" />);
    const reason = await screen.findByLabelText("审核理由（必填）");
    fireEvent.change(reason, { target: { value: "Explain scope" } });
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "mismatch" } });
    await waitFor(() => expect(mocks.reviews).toHaveBeenLastCalledWith("agent", expect.objectContaining({ search: "mismatch" })));
    expect(screen.queryByText("Review content")).toBeNull();
    fireEvent.change(search, { target: { value: "v-900 WRITER-A" } });
    expect(await screen.findByLabelText("审核理由（必填）")).toHaveValue("Explain scope");
    expect(screen.getByText("writer-a")).toBeVisible();
    expect(mocks.reviews).toHaveBeenLastCalledWith("agent", expect.objectContaining({ search: "v-900 WRITER-A" }));
    expect(mocks.reviews).toHaveBeenCalledTimes(3);
  });

  it("retries a failed review page from its cursor and keeps already loaded rows", async () => {
    const approved = {
      id: "req-a", kind: "agent", status: "approved", submittedAt: "2026-12-10T12:00:00Z",
      definition: { kind: "agent", input: { name: "Approved row", instructions: "Body" } },
    };
    const returned = {
      ...approved, id: "req-b", status: "rejected",
      definition: { kind: "agent", input: { name: "Returned row", instructions: "Body" } },
    };
    mocks.reviews.mockResolvedValueOnce({ ...reviewPage([approved]), nextCursor: "retry-here" })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(reviewPage([approved, returned]));
    render(<CatalogPublicationReviews kind="agent" />);
    fireEvent.click(await screen.findByRole("button", { name: "加载更多" }));
    const alert = await screen.findByRole("alert");
    expect(screen.getByText("Approved row")).toBeVisible();
    fireEvent.click(within(alert).getByRole("button", { name: "重试" }));
    expect(await screen.findByText("Returned row")).toBeVisible();
    expect(screen.getAllByText("Approved row")).toHaveLength(1);
    expect(mocks.reviews).toHaveBeenLastCalledWith("agent", expect.objectContaining({ cursor: "retry-here" }));
    expect(screen.queryByRole("button", { name: "加载更多" })).toBeNull();
  });
});
