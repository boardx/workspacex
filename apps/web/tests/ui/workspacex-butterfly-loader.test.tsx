import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import {
  WORKSPACEX_X_FOREWING_LEFT_PATH,
  WORKSPACEX_X_FOREWING_RIGHT_PATH,
  WORKSPACEX_X_HINDWING_LEFT_PATH,
  WORKSPACEX_X_HINDWING_RIGHT_PATH,
  WORKSPACEX_X_NEXUS_CORE_PATH,
  WorkspaceXButterflyLoader,
} from "@/components/shell/workspacex-butterfly-loader";
import { SessionState } from "@/components/shell/app-shell";
import { OrgSwitchProgress } from "@/components/shell/org-switch-feedback";
import { Button } from "@/components/ui/button";

function renderZh(node: React.ReactElement) {
  return render(<I18nProvider initialLocale="zh-CN">{node}</I18nProvider>);
}

describe("WorkspaceXButterflyLoader Apple Abstract X-Butterfly (#8895)", () => {
  it("renders four collinear X-butterfly silk sails, nexus refraction core, 3D phase-lagged choreography, and zero spinner cage clutter in loading mode", () => {
    renderZh(<WorkspaceXButterflyLoader variant="loading" size="lg" showProgressTrack />);
    const loader = screen.getByTestId("workspacex-butterfly-loader");
    expect(loader).toHaveAttribute("data-variant", "loading");
    expect(loader).toHaveAttribute("aria-hidden", "true");

    const paths = Array.from(loader.querySelectorAll("path")).map((el) => el.getAttribute("d"));
    expect(paths).toContain(WORKSPACEX_X_FOREWING_LEFT_PATH);
    expect(paths).toContain(WORKSPACEX_X_FOREWING_RIGHT_PATH);
    expect(paths).toContain(WORKSPACEX_X_HINDWING_LEFT_PATH);
    expect(paths).toContain(WORKSPACEX_X_HINDWING_RIGHT_PATH);
    expect(paths).toContain(WORKSPACEX_X_NEXUS_CORE_PATH);

    // 3D aerodynamic glide + forewing/hindwing phase-lagged animations + caustic reflection
    expect(loader.querySelector(".animate-wsx-butterfly-glide")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-wing-fore-left")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-wing-fore-right")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-wing-hind-left")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-wing-hind-right")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-butterfly-caustic")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-shimmer-bar")).not.toBeNull();

    // No legacy dashed spinner rings or stray dot circles
    expect(loader.querySelectorAll("circle")).toHaveLength(0);

    // Every animated node carries a prefers-reduced-motion fallback
    const animated = loader.querySelectorAll('[class*="animate-"]');
    expect(animated.length).toBeGreaterThanOrEqual(7);
    for (const el of animated) {
      expect(el.getAttribute("class")).toMatch(/motion-reduce:(animate-none|hidden)/);
    }
  });

  it("switches to calm 3D perched breathing posture in resting mode and omits caustic on inline sm size", () => {
    const { rerender } = renderZh(<WorkspaceXButterflyLoader variant="resting" size="lg" showProgressTrack />);
    const loader = screen.getByTestId("workspacex-butterfly-loader");
    expect(loader).toHaveAttribute("data-variant", "resting");
    expect(loader.querySelector(".animate-wsx-butterfly-rig-rest")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-wing-rest-left")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-wing-rest-right")).not.toBeNull();
    expect(loader.querySelector(".animate-wsx-butterfly-glide")).toBeNull();
    expect(loader.querySelector(".animate-wsx-shimmer-bar")).toBeNull();

    rerender(
      <I18nProvider initialLocale="zh-CN">
        <WorkspaceXButterflyLoader variant="loading" size="sm" />
      </I18nProvider>,
    );
    expect(screen.getByTestId("workspacex-butterfly-loader").querySelector("ellipse")).toBeNull();
  });

  it("defines all wsx-butterfly / wsx-wing keyframes exclusively in tailwind.config.ts", () => {
    const config = readFileSync(resolve(__dirname, "../../tailwind.config.ts"), "utf8");
    const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");
    for (const name of [
      "wsx-butterfly-glide",
      "wsx-butterfly-rig-rest",
      "wsx-wing-fore-left",
      "wsx-wing-fore-right",
      "wsx-wing-hind-left",
      "wsx-wing-hind-right",
      "wsx-wing-rest-left",
      "wsx-wing-rest-right",
      "wsx-butterfly-caustic",
      "wsx-butterfly-caustic-rest",
      "wsx-shimmer-bar",
    ]) {
      expect(config).toContain(`"${name}": {`);
      expect(css).not.toContain(`@keyframes ${name}`);
    }
  });

  it("integrates loading and resting Butterfly-X variants into SessionState while preserving button order", () => {
    const { unmount } = renderZh(
      <SessionState testId="session-loading" variant="loading" showProgressTrack>
        <p>正在确认登录状态…</p>
      </SessionState>,
    );
    const loadingShell = screen.getByTestId("session-loading");
    expect(loadingShell).toHaveTextContent("正在确认登录状态…");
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
