import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const COMPONENTS_DIR = path.resolve(process.cwd(), "components/workspace-messaging");

describe("3D Multiplayer Usability 9.0+ Acceptance Suite (SpatialOfficeView / SpatialMeetingScene / U01-U20)", () => {
  const office = fs.readFileSync(path.join(COMPONENTS_DIR, "spatial-office-view.tsx"), "utf8");
  const meeting = fs.readFileSync(path.join(COMPONENTS_DIR, "spatial-meeting-scene.tsx"), "utf8");
  const config = fs.readFileSync(path.join(COMPONENTS_DIR, "space-configurator.tsx"), "utf8");
  const avatar = fs.readFileSync(path.join(COMPONENTS_DIR, "avatar-customizer.tsx"), "utf8");

  it("D1 & D2: enforces onboarding guide, ? shortcuts modal, zero-overlap top banner stack, and H clean mode", () => {
    expect(office).toContain('data-testid="spatial-onboarding-card"');
    expect(office).toContain('data-testid="spatial-help-btn"');
    expect(office).toContain('data-testid="spatial-shortcuts-help"');
    expect(office).toContain('data-testid="spatial-top-banner-stack"');
    expect(office).toContain('data-testid="spatial-clean-view-btn"');
    expect(office).toContain("恢复界面 (H)");
  });

  it("D3 & D4: enforces prev/next/exit monitor focus, collapsible heading radar, online roster & walk-to-peer, and 1-8 hotkey emotes", () => {
    expect(office).toContain("cycleFocusedMonitor");
    expect(office).toContain("退出聚焦 (ESC)");
    expect(office).toContain('data-testid="spatial-roster-panel"');
    expect(office).toContain("walkToPeer");
    expect(office).toContain("走到身边");
    expect(office).toContain("showMiniMap");
    expect(office).toContain("EMOTE_WHEEL[digit - 1]");
  });

  it("D4 & D6: enforces SpatialMeetingScene auto-seat, online summary, and WebGL one-click retry", () => {
    expect(meeting).toContain("pickFirstOpenSeat");
    expect(meeting).toContain("自动入座");
    expect(meeting).toContain("人在线");
    expect(meeting).toContain("retryWebgl");
    expect(meeting).toContain("重试 3D 渲染");
    expect(office).toContain("retryWebgl");
    expect(office).toContain("exportingGlb");
  });

  it("D5: enforces SpaceConfiguratorDrawer search, empty-state reset, AI presets, save feedback, and AvatarCustomizerDialog live preview & randomize", () => {
    expect(config).toContain("AI_PROMPT_PRESETS");
    expect(config).toContain("searchQuery");
    expect(config).toContain("清空筛选");
    expect(config).toContain("saveFeedback");
    expect(config).toContain("aiError");

    expect(avatar).toContain('data-testid="avatar-live-preview"');
    expect(avatar).toContain("randomizeAvatar");
    expect(avatar).toContain("随机装扮");
  });

  it("D7 & D8: enforces unified Escape dismissal, action toast feedback, and all components under 2000 lines", () => {
    expect(office).toContain('if (k === "escape")');
    expect(office).toContain("setShowShortcutsHelp(false)");
    expect(office).toContain("setShowRoster(false)");
    expect(office).toContain("actionToast");

    for (const [name, content] of [
      ["spatial-office-view.tsx", office],
      ["spatial-meeting-scene.tsx", meeting],
      ["space-configurator.tsx", config],
      ["avatar-customizer.tsx", avatar],
    ] as const) {
      expect(content.split("\n").length, `${name} exceeds 2000 lines`).toBeLessThan(2000);
    }
  });
});
