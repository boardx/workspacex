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

  it("accepts a friend request without clearing message unread and supports adding a colleague", () => {
    render(<ConversationPreview state="default" identity={identity} showFriends />);
    fireEvent.click(screen.getByTestId("messaging-friend-requests"));
    expect(screen.getByTestId("messaging-friend-chen")).toHaveTextContent("待确认");
    fireEvent.click(screen.getByTestId("messaging-accept-friend"));
    expect(screen.getByTestId("messaging-friend-status")).toHaveTextContent("已是好友");
    expect(screen.getByTestId("messaging-friend-chen")).toHaveTextContent("离线");
    expect(screen.getByTestId("messaging-total-unread")).toHaveTextContent("1 条未读");

    fireEvent.change(screen.getByTestId("messaging-search"), { target: { value: "周一诺" } });
    fireEvent.click(screen.getByTestId("messaging-colleague-zhou"));
    fireEvent.click(screen.getByTestId("messaging-add-friend"));
    expect(screen.getByText("已发送好友申请")).toBeVisible();
    fireEvent.click(screen.getByTestId("messaging-withdraw-friend"));
    expect(screen.getByTestId("messaging-add-friend")).toBeEnabled();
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
