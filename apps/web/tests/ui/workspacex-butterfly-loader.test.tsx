import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import {
  WORKSPACEX_X_LEFT_WINGS_PATH,
  WORKSPACEX_X_RIGHT_WINGS_PATH,
  WORKSPACEX_X_THORAX_PATH,
  WorkspaceXButterflyLoader,
} from "@/components/shell/workspacex-butterfly-loader";
import { SessionState } from "@/components/shell/app-shell";
import { OrgSwitchProgress } from "@/components/shell/org-switch-feedback";
import { Button } from "@/components/ui/button";

function renderZh(node: React.ReactElement) {
  return render(<I18nProvider initialLocale="zh-CN">{node}</I18nProvider>);
}

describe("WorkspaceXButterflyLoader (#8465)", () => {
  it("renders articulated official X butterfly wings, orbit ring, spores, and reduced-motion fallbacks in loading mode", () => {
    renderZh(<WorkspaceXButterflyLoader variant="loading" size="lg" showProgressTrack />);
    const loader = screen.getByTestId("workspacex-butterfly-loader");
    expect(loader).toHaveAttribute("data-variant", "loading");
    expect(loader).toHaveAttribute("aria-hidden", "true");

    const paths = Array.from(loader.querySelectorAll("path")).map((el) => el.getAttribute("d"));
    expect(paths).toContain(WORKSPACEX_X_LEFT_WINGS_PATH);
    expect(paths).toContain(WORKSPACEX_X_RIGHT_WINGS_PATH);
    expect(paths).toContain(WORKSPACEX_X_THORAX_PATH);

    expect(loader.querySelector(".animate-wsx-wing-left")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-wing-right")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-butterfly-glide")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-butterfly-orbit")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-shimmer-bar")).not.toBeNull();
    expect(loader.querySelectorAll(".motion-reduce\\:animate-none").length).toBeGreaterThanOrEqual(4);
  });

  it("switches to calm perched breathing posture in resting mode without frantic orbit or spores", () => {
    renderZh(<WorkspaceXButterflyLoader variant="resting" size="lg" />);
    const loader = screen.getByTestId("workspacex-butterfly-loader");
    expect(loader).toHaveAttribute("data-variant", "resting");
    expect(loader.querySelectorAll(".animate-wsx-wing-rest").length).toBe(2);
    expect(loader.querySelector(".animate-wsx-butterfly-orbit")).toBeNull();
    expect(loader.querySelector(".animate-wsx-butterfly-spore")).toBeNull();
    expect(loader.querySelector(".animate-wsx-shimmer-bar")).toBeNull();
  });

  it("integrates loading and resting Butterfly-X variants into SessionState while preserving button order", () => {
    const { unmount } = renderZh(
      <SessionState testId="session-loading" variant="loading" showProgressTrack>
        <p>正在检查你的会话…</p>
      </SessionState>,
    );
    const loadingShell = screen.getByTestId("session-loading");
    expect(loadingShell).toHaveTextContent("正在检查你的会话…");
    expect(screen.getByTestId("workspacex-butterfly-loader")).toHaveAttribute("data-variant", "loading");
    unmount();

    renderZh(
      <SessionState testId="session-dependency-failed" variant="resting">
        <p>身份服务暂时不可用，登录状态已保留。</p>
        <div>
          <Button size="sm">重试</Button>
          <Button size="sm" variant="ghost">退出登录</Button>
        </div>
      </SessionState>,
    );
    const recoveryShell = screen.getByTestId("session-dependency-failed");
    expect(screen.getByTestId("workspacex-butterfly-loader")).toHaveAttribute("data-variant", "resting");
    const buttons = recoveryShell.querySelectorAll("button");
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveTextContent("重试");
    expect(buttons[1]).toHaveTextContent("退出登录");
  });

  it("renders Butterfly-X loader inside OrgSwitchProgress full-screen status overlay", () => {
    renderZh(<OrgSwitchProgress toLabel="设计思维学院" />);
    const progress = screen.getByTestId("org-switch-progress");
    expect(progress).toHaveTextContent("设计思维学院");
    expect(screen.getByTestId("workspacex-butterfly-loader")).toHaveAttribute("data-variant", "loading");
  });
});
