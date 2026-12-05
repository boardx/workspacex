import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { mockIdentity } from "@/lib/identity";
import { usePreviewNavigation } from "@/components/shell/preview-navigation";
import { ConversationPreview } from "@/components/workspace-messaging/conversation-preview";

vi.mock("@/components/shell/app-shell", () => ({
  AppShell: function Shell({ left, children }: { left: React.ReactNode; children: React.ReactNode }) {
    const entry = usePreviewNavigation();
    return <><nav aria-label="主导航">{entry?.item.label}{entry && entry.unread > 0 && entry.unreadLabel}</nav><aside>{left}</aside>{children}</>;
  },
}));

const identity = mockIdentity("org-yuanyang", null);

describe("workspace messaging design preview", () => {
  it("opens a colleague's private timeline and updates the local unread indicator", () => {
    render(<ConversationPreview state="default" identity={identity} />);
    expect(screen.getByTestId("messaging-total-unread")).toHaveTextContent("1 条未读");
    expect(screen.getByRole("navigation")).toHaveTextContent("1 条未读消息");
    fireEvent.change(screen.getByTestId("messaging-search"), { target: { value: "林安" } });
    expect(within(screen.getByTestId("messaging-list")).getByRole("button", { name: /林安.*在线/ })).toBeVisible();
    expect(screen.queryByTestId("messaging-colleague-chen")).toBeNull();
    fireEvent.click(screen.getByTestId("messaging-colleague-lin"));
    expect(screen.queryByTestId("messaging-total-unread")).toBeNull();
    expect(screen.getByRole("navigation")).not.toHaveTextContent("条未读消息");
    expect(screen.getByTestId("messaging-presence")).toHaveTextContent("在线");
    expect(within(screen.getByRole("log")).getByText("演示稿更新好了，方便时一起看一下？")).toBeVisible();
  });

  it("validates empty text and appends one message to the selected preview room", () => {
    render(<ConversationPreview state="default" identity={identity} />);
    fireEvent.click(screen.getByTestId("messaging-colleague-chen"));
    fireEvent.click(screen.getByTestId("messaging-send"));
    expect(screen.getByRole("alert")).toHaveTextContent("请输入消息内容");
    fireEvent.change(screen.getByTestId("messaging-compose"), { target: { value: "明早见" } });
    fireEvent.click(screen.getByTestId("messaging-send"));
    expect(within(screen.getByRole("log")).getAllByText("明早见")).toHaveLength(1);
    expect(screen.getByTestId("messaging-compose")).toHaveValue("");
    expect(screen.getByTestId("messaging-total-unread")).toHaveTextContent("1 条未读");
  });
});
