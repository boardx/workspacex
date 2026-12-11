import { describe, expect, it } from "vitest";
import { STEELCASE_20_SPACES } from "@repo/contracts/steelcase-spaces";
import { BOARD_SCENARIO_TEMPLATES, buildDefaultLocalChannels } from "@/lib/workspace-messaging/local-first-store";
import { computeWorldSpatialAudio } from "@/lib/workspace-messaging/webrtc-voice-mesh";

describe("Local-First Workspace, 3D WebRTC Spatial Audio & Steelcase 4-Scenario Coverage", () => {
  it("provides 4 default Local-First channels and board templates covering 经营 / 创新 / 项目管理 / 运营", () => {
    const channels = buildDefaultLocalChannels();
    expect(channels).toHaveLength(4);
    expect(channels.map((c) => c.slug)).toEqual([
      "executive-ops",
      "innovation-lab",
      "project-delivery",
      "operations-growth",
    ]);

    expect(Object.keys(BOARD_SCENARIO_TEMPLATES).sort()).toEqual([
      "executive",
      "innovation",
      "operations",
      "project",
    ]);
    for (const tpl of Object.values(BOARD_SCENARIO_TEMPLATES)) {
      expect(tpl.objects.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("covers all 4 core business scenarios across the 20 Steelcase 3D spaces", () => {
    expect(STEELCASE_20_SPACES).toHaveLength(20);
    const scenarios = new Set(STEELCASE_20_SPACES.map((s) => s.businessScenario));
    expect([...scenarios].sort()).toEqual(["executive", "innovation", "operations", "project_management"]);
  });

  it("computes accurate directional stereo pan, distance attenuation, and social zone membership", () => {
    const self = { x: 0, z: 0, yaw: 0 };
    const closeRight = computeWorldSpatialAudio(self, { x: 1.5, z: 0 }, 3.5);
    expect(closeRight.inSocialZone).toBe(true);
    expect(closeRight.pan).toBeGreaterThan(0);
    expect(closeRight.gain).toBeGreaterThan(0.6);

    const closeLeft = computeWorldSpatialAudio(self, { x: -1.5, z: 0 }, 3.5);
    expect(closeLeft.inSocialZone).toBe(true);
    expect(closeLeft.pan).toBeLessThan(0);

    const farAway = computeWorldSpatialAudio(self, { x: 12, z: 10 }, 3.5);
    expect(farAway.inSocialZone).toBe(false);
    expect(farAway.gain).toBeLessThan(0.3);
  });
});
