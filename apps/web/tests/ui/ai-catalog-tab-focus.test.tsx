import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AiCatalogWorkspace } from "@/components/admin/ai-catalog-workspace";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: { currentOrgId: "org-a", userId: "u", sessionToken: "test" },
    identity: { orgRole: "admin" },
  }),
}));
vi.mock("@/lib/ai-catalog-admin", () => {
  const list = async () => ({ entries: [], nextCursor: null });
  return {
    listCatalogReviews: async () => ({
      entries: [], nextCursor: null, counts: { pending: 0, approved: 0, rejected: 0 },
    }),
    listPlatformAiCatalog: list,
    authorCatalog: () => ({ list }),
    listPublicAiCatalog: list,
  };
});

afterEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/");
});

const button = (name: string) => screen.getByRole("button", { name });

async function activate(name: string) {
  const target = button(name);
  target.focus();
  // The native button click from Enter has detail 0. Query again after the view changes.
  await act(async () => { fireEvent.click(target, { detail: 0 }); });
  expect(button(name)).toHaveAttribute("aria-pressed", "true");
  expect(button(name)).toHaveFocus();
}

it("keeps keyboard focus across the platform list, drafts and reviews", async () => {
  render(<AiCatalogWorkspace scope="platform" kind="agent" />);
  await activate("我的草稿");
  await activate("发布审核");
  await activate("全部条目");
});

it("keeps focus across organization Skill catalog filters", async () => {
  window.history.replaceState({}, "", "/org-admin/skill?org=org-a");
  render(
    <AiCatalogWorkspace scope="organization" orgId="org-a" kind="skill">
      <p>Skill library</p>
    </AiCatalogWorkspace>,
  );
  await activate("本组织可用");
  await activate("可启用目录");
  expect(router.replace).toHaveBeenLastCalledWith("/org-admin/skill?org=org-a&screen=public", { scroll: false });
  await activate("我的草稿");
  await activate("全部条目");
});

it("does not take focus on initial load, URL changes or activation without button focus", async () => {
  function view(screenName: string) {
    return <>
      <input aria-label="Outside" />
      <AiCatalogWorkspace scope="platform" kind="agent" initialScreen={screenName} />
    </>;
  }
  const { rerender } = render(view("drafts"));
  expect(document.body).toHaveFocus();
  const outside = screen.getByLabelText("Outside");
  outside.focus();
  await act(async () => { rerender(view("reviews")); });
  expect(button("发布审核")).toHaveAttribute("aria-pressed", "true");
  expect(outside).toHaveFocus();
  await act(async () => { fireEvent.click(button("全部条目")); });
  expect(outside).toHaveFocus();
});
