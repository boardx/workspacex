import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { UserPresenceAvatar } from "@/components/workspace-messaging/presence-badge";
import { OrgSwitchLanded } from "@/components/shell/org-switch-feedback";
import { SyncStatusPill } from "@/components/shell/sync-status-pill";

function renderZh(node: React.ReactElement) {
  return render(<I18nProvider initialLocale="zh-CN">{node}</I18nProvider>);
}

describe("Multi-user, Performance & Brand Motion polish (R11-R15, #8471)", () => {
  it("renders living presence pulse halo for online and in_huddle human teammates with reduced-motion guard", () => {
    const { container, rerender } = renderZh(
      <UserPresenceAvatar userId="user-alice" displayName="Alice" presence="online" />,
    );
    const pulse = container.querySelector(".animate-wsx-presence-pulse");
    expect(pulse).not.toBeNull();
    expect(pulse?.className).toContain("motion-reduce:hidden");

    rerender(
      <I18nProvider initialLocale="zh-CN">
        <UserPresenceAvatar userId="user-alice" displayName="Alice" presence="offline" />
      </I18nProvider>,
    );
    expect(container.querySelector(".animate-wsx-presence-pulse")).toBeNull();
  });

  it("renders smooth entrance animation on OrgSwitchLanded notification", () => {
    renderZh(
      <OrgSwitchLanded
        toLabel="设计思维学院"
        runsLeftBehind={0}
        fromLabel="默认空间"
        onDismiss={vi.fn()}
      />,
    );
    const toast = screen.getByTestId("org-switch-landed");
    expect(toast.className).toContain("animate-wsx-card-enter");
    expect(toast.className).toContain("motion-reduce:animate-none");
  });

  it("renders SyncStatusPill with semantic tokens and tactile press feedback", () => {
    renderZh(<SyncStatusPill />);
    const pill = screen.getByTestId("local-sync-status-pill");
    expect(pill.className).toContain("duration-fast");
    expect(pill.className).toContain("active:scale-95");
    expect(pill.className).not.toContain("text-foreground");
  });
});
