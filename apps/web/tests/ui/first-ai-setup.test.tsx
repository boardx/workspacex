import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatPopoverCoordinatorProvider } from "@/components/chat/chat-popover-coordinator";
import { CapabilityPicker } from "@/components/chat/chat-task-workbench-capability-picker";
import { FirstAiExamples } from "@/components/chat/first-ai-examples";
import { I18nProvider } from "@/lib/i18n/provider";

const mocks = vi.hoisted(() => ({
  offer: vi.fn(),
  enable: vi.fn(),
  reload: vi.fn(),
  role: "admin",
  org: "a",
  user: "u",
}));
vi.mock("@/components/session/session-provider", async (original) => ({
  ...(await original<typeof import("@/components/session/session-provider")>()),
  useSession: () => ({
    status: "authenticated",
    session: { userId: mocks.user, currentOrgId: mocks.org, sessionToken: "test-only" },
    identity: { org: { id: mocks.org, name: "Studio " + mocks.org }, orgRole: mocks.role },
  }),
}));
vi.mock("@/lib/agent-directory", async (original) => ({
  ...(await original<typeof import("@/lib/agent-directory")>()),
  getOfficialRolePackOffer: mocks.offer,
  enableOfficialRolePack: mocks.enable,
  listAgentDirectory: async () => [],
}));
const offer = {
  canEnable: true,
  pending: [{ roleRef: "D001", name: "Planner" }],
  requiredSkillPacks: [],
  packId: "official",
  packVersion: "1.0.0",
};
let target: HTMLDivElement;
const view = (options: { empty?: boolean; disabled?: boolean; en?: boolean } = {}) => (
  <I18nProvider initialLocale={options.en ? "en" : "zh-CN"}>
    <ChatPopoverCoordinatorProvider>
      <CapabilityPicker
        listings={[]}
        selectedAgentId={null}
        onSelect={vi.fn()}
        status="ready"
        disabled={!!options.disabled}
        setupTarget={options.empty === false ? null : target}
        onListingsChanged={mocks.reload}
      />
    </ChatPopoverCoordinatorProvider>
  </I18nProvider>
);
beforeEach(() => {
  target = document.createElement("div");
  document.body.appendChild(target);
  mocks.role = "admin";
  mocks.org = "a";
  mocks.user = "u";
  mocks.offer.mockResolvedValue(offer);
  mocks.enable.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  target.remove();
  vi.resetAllMocks();
});
describe("first assistant setup", () => {
  it("does not load or import a pack when the organization already has a usable assistant", () => {
    render(view({ empty: false }));
    expect(mocks.offer).not.toHaveBeenCalled();
    expect(mocks.enable).not.toHaveBeenCalled();
    expect(target).toBeEmptyDOMElement();
  });
  it("shows the org and actual roster before an admin confirms and checks the catalog again", async () => {
    const page = render(view());
    const button = await screen.findByTestId("first-ai-setup");
    expect(mocks.offer).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    expect(screen.getByRole("dialog")).toHaveTextContent("Studio a");
    expect(screen.getByRole("dialog")).toHaveTextContent("Planner");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(mocks.enable).not.toHaveBeenCalled();
    fireEvent.click(button);
    fireEvent.click(screen.getByTestId("first-ai-confirm"));
    await waitFor(() => expect(mocks.reload).toHaveBeenCalledTimes(1));
    expect(mocks.enable).toHaveBeenCalledTimes(1);
    expect(mocks.enable).toHaveBeenCalledWith(offer, expect.any(Function), expect.objectContaining({ orgId: "a" }));
    expect(target).toHaveTextContent("等待助手出现在列表中");
    page.rerender(view({ empty: false }));
    expect(target).toBeEmptyDOMElement();
  });
  it("rechecks a still-empty catalog after a conflict without repeating the import", async () => {
    render(view());
    fireEvent.click(await screen.findByTestId("first-ai-setup"));
    fireEvent.click(screen.getByTestId("first-ai-confirm"));
    await waitFor(() => expect(mocks.offer).toHaveBeenCalledTimes(2));
    expect(target).toHaveTextContent("等待助手出现在列表中");
    fireEvent.click(screen.getByTestId("first-ai-refresh"));
    expect(await screen.findByTestId("first-ai-setup")).toBeEnabled();
    expect(mocks.offer).toHaveBeenCalledTimes(3);
    expect(mocks.enable).toHaveBeenCalledTimes(1);
  });
  it("does not offer activation without the permission returned by the service", async () => {
    mocks.offer.mockResolvedValue({ ...offer, canEnable: false });
    await act(async () => {
      render(view());
    });
    expect(screen.queryByTestId("first-ai-setup")).toBeNull();
    expect(mocks.enable).not.toHaveBeenCalled();
  });
  it("offers members a manual request with the correct organization and a retry, without writing", async () => {
    mocks.role = "consultant";
    render(view({ en: true }));
    fireEvent.click(screen.getByRole("button", { name: "Copy request" }));
    expect(await screen.findByText(/Please check AI assistants/)).toHaveTextContent("Studio a");
    expect(screen.queryByTestId("first-ai-setup")).toBeNull();
    fireEvent.click(screen.getByTestId("first-ai-refresh"));
    expect(mocks.reload).toHaveBeenCalledTimes(1);
    expect(mocks.offer).not.toHaveBeenCalled();
    expect(mocks.enable).not.toHaveBeenCalled();
  });
  it("allows retry after a failed offer read and keeps errors separate from success", async () => {
    mocks.offer.mockRejectedValueOnce(new Error("offline"));
    mocks.enable.mockRejectedValueOnce(new Error("failure"));
    render(view());
    await screen.findByRole("alert");
    fireEvent.click(screen.getByTestId("first-ai-refresh"));
    fireEvent.click(await screen.findByTestId("first-ai-setup"));
    fireEvent.click(screen.getByTestId("first-ai-confirm"));
    expect(await screen.findByRole("alert")).toHaveTextContent("启用没有完成");
    expect(mocks.reload).toHaveBeenCalledTimes(1);
    expect(target).not.toHaveTextContent("等待助手出现在列表中");
  });
  it("never grants setup to a disabled composer", () => {
    render(view({ disabled: true }));
    expect(mocks.offer).not.toHaveBeenCalled();
    expect(target).toBeEmptyDOMElement();
  });
  it("withdraws an open confirmation after the account changes", async () => {
    const page = render(view());
    fireEvent.click(await screen.findByTestId("first-ai-setup"));
    mocks.org = "b";
    page.rerender(view());
    await screen.findByTestId("first-ai-setup");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.enable).not.toHaveBeenCalled();
  });
  it("offers self-contained English examples without filling anything before selection", () => {
    const choose = vi.fn();
    render(
      <I18nProvider initialLocale="en">
        <FirstAiExamples onChoose={choose} />
      </I18nProvider>,
    );
    expect(choose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Feedback" }));
    expect(choose).toHaveBeenCalledWith(expect.stringContaining("Prioritize"));
  });
});
