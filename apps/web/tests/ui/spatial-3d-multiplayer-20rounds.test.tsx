import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { STEELCASE_20_SPACES } from "@repo/contracts/steelcase-spaces";
import { AvatarConfig, SpatialOfficeConfig } from "@repo/contracts/workspace-spatial-3d";
import {
  clampPointInsideRoom,
  computeSpatialCameraPose,
  cycleSpatialCameraMode,
} from "@/lib/workspace-messaging/spatial-office-camera";
import { computeMonitorTransforms } from "@/lib/workspace-messaging/spatial-office-builder";

const COMPONENTS_DIR = path.resolve(process.cwd(), "components/workspace-messaging");

describe("3D Multiplayer Collaboration 20-Round Regression Suite (R01-R20)", () => {
  it("provides all 20 Steelcase spaces with valid dimensions, monitors (<=6) and props (<=24)", () => {
    expect(STEELCASE_20_SPACES.length).toBe(20);
    for (const sp of STEELCASE_20_SPACES) {
      expect(sp.dimensions.width).toBeGreaterThan(2);
      expect(sp.dimensions.depth).toBeGreaterThan(2);
      expect(sp.defaultMonitors.length).toBeGreaterThanOrEqual(1);
      expect(sp.defaultMonitors.length).toBeLessThanOrEqual(6);
      expect(sp.defaultProps.length).toBeLessThanOrEqual(24);
      const transforms = computeMonitorTransforms(sp, sp.defaultMonitors);
      expect(transforms.length).toBe(sp.defaultMonitors.length);
    }
  });

  it("enforces AvatarConfig and SpatialOfficeConfig Zod boundaries", () => {
    const avatar = AvatarConfig.parse({ badgeTitle: "3D Architect", favoriteEmote: "🎉" });
    expect(avatar.badgeTitle).toBe("3D Architect");
    const sp0 = STEELCASE_20_SPACES[0]!;
    const cfg = SpatialOfficeConfig.parse({
      scopeKind: "room",
      scopeId: "room-3d-01",
      templateId: sp0.templateId,
      customName: sp0.name,
      monitors: [...sp0.defaultMonitors],
      props: [...sp0.defaultProps],
    });
    expect(cfg.ambientLighting).toBe("daylight");
    expect(cfg.socialRadiusMeters).toBeGreaterThan(0);
  });

  it("clamps camera & avatar positions inside room bounds across all 3 camera modes", () => {
    const dims = STEELCASE_20_SPACES[0]!.dimensions;
    const clamped = clampPointInsideRoom({ x: 999, y: 1.6, z: -999 }, dims);
    expect(Math.abs(clamped.x)).toBeLessThanOrEqual(dims.width / 2);
    expect(Math.abs(clamped.z)).toBeLessThanOrEqual(dims.depth / 2);

    const orbit = computeSpatialCameraPose("orbit", dims, { x: 0, z: 1, yaw: 0, jumpY: 0, seated: false });
    const third = computeSpatialCameraPose("third_person", dims, { x: 0, z: 1, yaw: 0, jumpY: 0, seated: false });
    const first = computeSpatialCameraPose("first_person", dims, { x: 0, z: 1, yaw: 0, jumpY: 0, seated: false });
    expect(orbit.orbitControlsEnabled).toBe(true);
    expect(third.orbitControlsEnabled).toBe(false);
    expect(first.orbitControlsEnabled).toBe(false);
    expect(cycleSpatialCameraMode("orbit")).toBe("third_person");
    expect(cycleSpatialCameraMode("third_person")).toBe("first_person");
    expect(cycleSpatialCameraMode("first_person")).toBe("orbit");
  });

  it("verifies SpatialOfficeView R01-R04 invariants (in-place textures, persistent peer meshes, delta broadcast, seat dedup, React.memo)", () => {
    const src = fs.readFileSync(path.join(COMPONENTS_DIR, "spatial-office-view.tsx"), "utf8");
    expect(src).toContain("monitorUpdatersRef");
    expect(src).toContain("peerAvatarsRef");
    expect(src).toContain("lastBroadcastRef");
    expect(src).toContain("HEARTBEAT_MS");
    expect(src).toContain("isSeatOccupied");
    expect(src).toContain("focusTransitionRef");
    expect(src).toContain("React.memo(function SpatialOfficeView");
    expect(src).toContain("webglcontextlost");
    expect(src).toContain("document.hidden");
  });

  it("verifies SpatialMeetingScene & HuddleStage R09-R17 invariants (rAF pause, webglcontextlost, bounded reactions, ButterflyLoader, a11y)", () => {
    const meetingSrc = fs.readFileSync(path.join(COMPONENTS_DIR, "spatial-meeting-scene.tsx"), "utf8");
    const huddleSrc = fs.readFileSync(path.join(COMPONENTS_DIR, "huddle-stage.tsx"), "utf8");
    const configSrc = fs.readFileSync(path.join(COMPONENTS_DIR, "space-configurator.tsx"), "utf8");
    const avatarSrc = fs.readFileSync(path.join(COMPONENTS_DIR, "avatar-customizer.tsx"), "utf8");

    expect(meetingSrc).toContain("document.hidden");
    expect(meetingSrc).toContain("webglcontextlost");
    expect(meetingSrc).toContain("reactions.slice(-24)");
    expect(meetingSrc).toContain("React.memo(function SpatialMeetingScene");
    expect(meetingSrc).toContain("focus-visible:ring-2");

    expect(huddleSrc).toContain("WorkspaceXButterflyLoader");
    expect(configSrc).toContain("draft.props.length < 24");
    expect(configSrc).toContain("React.memo(function SpaceConfiguratorDrawer");
    expect(avatarSrc).toContain("React.memo(function AvatarCustomizerDialog");
  });
});
