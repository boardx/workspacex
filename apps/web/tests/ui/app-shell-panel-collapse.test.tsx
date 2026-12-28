/**
 * UIUX-CK-1 反证：左右栏收起/展开/记忆（人类实测 3 分的第一条实锤）。
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/chat";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api-client", async (orig) => ({
  ...(await orig<object>()),
  apiRequest: vi.fn().mockResolvedValue({}),
}));

import { AppShell } from "@/components/shell/app-shell";
import { MOCK_ORGS, type Identity } from "@/lib/identity";
import { GUEST_LOCAL_IDENTITY } from "@/lib/onboarding/user-journey";
import { enqueueLocalSyncOp } from "@/lib/workspace-messaging/local-sync-outbox";
import { requestShellRightPanelToggle } from "@/lib/shell-panel-events";

const identity: Identity = {
  displayName: "测试",
  avatarUrl: null,
  orgRole: "consultant",
  org: MOCK_ORGS[0]!,
  projectRole: null,
  projectName: null,
  groupName: null,
};

function shell(currentIdentity = identity) {
  return render(
    <AppShell identity={currentIdentity} previewRole={null} left={<div>左内容</div>} right={<div>右内容</div>}>
      <div>主内容</div>
    </AppShell>,
  );
}

beforeEach(() => {
  pathname = "/chat";
  window.localStorage.clear();
});

it("注册用户打开对话时隐藏常驻身份条", () => {
  shell();
  expect(screen.queryByTestId("onboarding-journey-guide")).toBeNull();
});

it("有待认领的本地内容时仍保留云端认领入口", () => {
  enqueueLocalSyncOp({ entityKind: "chat_message", entityId: "draft", operation: "append", payload: {} });
  shell();
  expect(screen.getByTestId("claim-local-bundle-btn")).toBeVisible();
});

it.each([
  ["registered", identity],
  ["guest", GUEST_LOCAL_IDENTITY],
] as const)("工作区顶栏（%s）保留身份和关闭按钮，隐藏升级与上手清单", (stage, currentIdentity) => {
  if (stage === "registered") pathname = "/home";
  shell(currentIdentity);
  expect(screen.getByTestId("onboarding-journey-guide")).toHaveAttribute("data-stage", stage);
  expect(screen.getByTestId("onboarding-stage-label")).toBeVisible();
  if (stage === "guest") expect(screen.getByTestId("guest-register-claim-cta")).toBeVisible();
  expect(screen.queryByTestId("upgrade-pro-cta")).toBeNull();
  expect(screen.queryByTestId("onboarding-checklist-toggle")).toBeNull();
  expect(screen.queryByTestId("onboarding-checklist-drawer")).toBeNull();

  fireEvent.click(screen.getByTestId("onboarding-dismiss-btn"));
  expect(screen.queryByTestId("onboarding-journey-guide")).toBeNull();
  expect(screen.getByText("主内容")).toBeVisible();
});

describe("CK-1 面板收起", () => {
  it("默认两栏展开，收起钮在场", () => {
    shell();
    expect(screen.getByTestId("shell-left-panel")).toBeInTheDocument();
    expect(screen.getByTestId("shell-right-panel")).toBeInTheDocument();
  });

  it("点收起 → 栏消失、展开把手出现；再点 → 恢复", () => {
    shell();
    fireEvent.click(screen.getByTestId("shell-right-collapse"));
    expect(screen.queryByTestId("shell-right-panel")).toBeNull();
    fireEvent.click(screen.getByTestId("shell-right-expand"));
    expect(screen.getByTestId("shell-right-panel")).toBeInTheDocument();
  });

  it("收起状态写入 localStorage（个人习惯记忆，非服务端事实）", () => {
    shell();
    fireEvent.click(screen.getByTestId("shell-left-collapse"));
    expect(window.localStorage.getItem("shell.leftCollapsed")).toBe("1");
    fireEvent.click(screen.getByTestId("shell-left-expand"));
    expect(window.localStorage.getItem("shell.leftCollapsed")).toBe("0");
  });

  it("挂载时读取记忆：上次收起这次仍收起", async () => {
    window.localStorage.setItem("shell.rightCollapsed", "1");
    shell();
    expect(await screen.findByTestId("shell-right-expand")).toBeInTheDocument();
    expect(screen.queryByTestId("shell-right-panel")).toBeNull();
  });

  // D9：收起钮此前画在与右栏内容头部图标同一格（left-1 top-1），放大截图后判不出
  // 任何「›」/「×」字形。断言它现在渲染的是一个真的 X 字形图标（不是裸字符 "›"）。
  it("D9：收起钮渲染可辨识的 × 图标（lucide X），不是裸字符", () => {
    shell();
    const button = screen.getByTestId("shell-right-collapse");
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button.textContent?.trim()).toBe("");
  });

  // D4：业务屏（如 chat-read-screen 的线程头部）没有这颗按钮的 React 引用，只能
  // 通过 `requestShellRightPanelToggle()` 发出的 window 事件触发折叠——断言这条
  // 跨组件触发路径真的能切换右栏，不只是按钮自己点自己。
  it("D4：window 事件能触发右栏折叠（业务屏跨组件触发的路径）", () => {
    shell();
    expect(screen.getByTestId("shell-right-panel")).toBeInTheDocument();
    act(() => requestShellRightPanelToggle());
    expect(screen.queryByTestId("shell-right-panel")).toBeNull();
    expect(screen.getByTestId("shell-right-expand")).toBeInTheDocument();
    act(() => requestShellRightPanelToggle());
    expect(screen.getByTestId("shell-right-panel")).toBeInTheDocument();
  });
});
