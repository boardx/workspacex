import { describe, expect, it } from "vitest";
import { findSteelcaseSpace, STEELCASE_20_SPACES } from "@repo/contracts/steelcase-spaces";
import {
  clampPointInsideRoom,
  computeSpatialCameraPose,
  cycleSpatialCameraMode,
  isPointInsideRoom,
  SPATIAL_CAMERA_WALL_MARGIN,
  type SpatialCameraMode,
  type SpatialPlayerPose,
} from "@/lib/workspace-messaging/spatial-office-camera";

const ALL_MODES: readonly SpatialCameraMode[] = ["orbit", "third_person", "first_person"];

describe("3D Spatial Office V-key Camera Modes", () => {
  it("cycles cleanly through orbit -> third_person -> first_person -> orbit", () => {
    expect(cycleSpatialCameraMode("orbit")).toBe("third_person");
    expect(cycleSpatialCameraMode("third_person")).toBe("first_person");
    expect(cycleSpatialCameraMode("first_person")).toBe("orbit");
  });

  it("clamps arbitrary out-of-room points strictly inside room bounds", () => {
    const sc02 = findSteelcaseSpace("sc-02-nordic-deep-desk");
    const dims = sc02.dimensions;

    const behindBackWall = clampPointInsideRoom({ x: 0, y: 2.5, z: -dims.depth }, dims);
    expect(isPointInsideRoom(behindBackWall, dims)).toBe(true);
    expect(behindBackWall.z).toBeCloseTo(-dims.depth / 2 + SPATIAL_CAMERA_WALL_MARGIN, 5);

    const behindLeftWall = clampPointInsideRoom({ x: -dims.width, y: 2.5, z: 0 }, dims);
    expect(isPointInsideRoom(behindLeftWall, dims)).toBe(true);
    expect(behindLeftWall.x).toBeCloseTo(-dims.width / 2 + SPATIAL_CAMERA_WALL_MARGIN, 5);

    const aboveCeiling = clampPointInsideRoom({ x: 0, y: dims.height + 5, z: 0 }, dims);
    expect(isPointInsideRoom(aboveCeiling, dims)).toBe(true);
    expect(aboveCeiling.y).toBeLessThan(dims.height);

    const belowFloor = clampPointInsideRoom({ x: 0, y: -3, z: 0 }, dims);
    expect(isPointInsideRoom(belowFloor, dims)).toBe(true);
    expect(belowFloor.y).toBeGreaterThan(0);
  });

  it("produces finite in-room camera positions and valid lookAt targets across all 20 spaces and all 3 modes", () => {
    for (const space of STEELCASE_20_SPACES) {
      const dims = space.dimensions;
      const samplePoses: SpatialPlayerPose[] = [
        { x: 0, z: 2.2, yaw: Math.PI },
        { x: 0, z: -dims.depth / 2 + 0.85, yaw: 0 },
        { x: -dims.width / 2 + 0.85, z: 0, yaw: Math.PI / 2 },
        { x: dims.width / 2 - 0.85, z: dims.depth / 2 - 0.85, yaw: -Math.PI * 0.75 },
        { x: 0.5, z: 1.4, yaw: Math.PI, seated: true },
        { x: -0.5, z: 1.0, yaw: Math.PI, jumpY: 0.8 },
      ];

      for (const mode of ALL_MODES) {
        for (const player of samplePoses) {
          const pose = computeSpatialCameraPose(mode, dims, player);

          expect(isPointInsideRoom(pose.position, dims)).toBe(true);
          expect(Number.isFinite(pose.lookAt.x)).toBe(true);
          expect(Number.isFinite(pose.lookAt.y)).toBe(true);
          expect(Number.isFinite(pose.lookAt.z)).toBe(true);

          const viewDist = Math.hypot(
            pose.lookAt.x - pose.position.x,
            pose.lookAt.y - pose.position.y,
            pose.lookAt.z - pose.position.z,
          );
          expect(viewDist).toBeGreaterThan(0.4);
        }
      }
    }
  });

  it("hides self avatar & self nameplate and positions eye camera forward of torso in first_person mode", () => {
    const sc02 = findSteelcaseSpace("sc-02-nordic-deep-desk");
    const spawn: SpatialPlayerPose = { x: 0, z: 2.2, yaw: Math.PI };
    const pose = computeSpatialCameraPose("first_person", sc02.dimensions, spawn);

    expect(pose.selfAvatarVisible).toBe(false);
    expect(pose.selfNameplateVisible).toBe(false);
    expect(pose.orbitControlsEnabled).toBe(false);
    // Facing -Z (yaw = PI): camera sits slightly forward of torso (z < 2.2) at eye height
    expect(pose.position.z).toBeLessThan(spawn.z);
    expect(pose.position.y).toBeGreaterThan(1.3);
    expect(pose.position.y).toBeLessThan(sc02.dimensions.height);
    // Looks forward into the room toward the central table & monitors (-Z)
    expect(pose.lookAt.z).toBeLessThan(pose.position.z);
    expect(isPointInsideRoom(pose.lookAt, sc02.dimensions)).toBe(true);
  });

  it("keeps third_person camera inside room bounds even when facing away from the back or left wall", () => {
    const sc02 = findSteelcaseSpace("sc-02-nordic-deep-desk");
    const dims = sc02.dimensions;

    // Player near back wall facing +Z (previously pushed camera behind back wall at z = -6.7!)
    const nearBackWall: SpatialPlayerPose = { x: 0, z: -2.5, yaw: 0 };
    const backPose = computeSpatialCameraPose("third_person", dims, nearBackWall);
    expect(backPose.selfAvatarVisible).toBe(true);
    expect(backPose.selfNameplateVisible).toBe(true);
    expect(backPose.orbitControlsEnabled).toBe(false);
    expect(backPose.position.z).toBeGreaterThan(-dims.depth / 2 + 0.4);
    expect(isPointInsideRoom(backPose.position, dims)).toBe(true);
    expect(isPointInsideRoom(backPose.lookAt, dims)).toBe(true);

    // Player near left wall facing +X (previously pushed camera behind left wall!)
    const nearLeftWall: SpatialPlayerPose = { x: -3.0, z: 0, yaw: Math.PI / 2 };
    const leftPose = computeSpatialCameraPose("third_person", dims, nearLeftWall);
    expect(leftPose.position.x).toBeGreaterThan(-dims.width / 2 + 0.4);
    expect(isPointInsideRoom(leftPose.position, dims)).toBe(true);
  });

  it("re-enables OrbitControls and provides a clear in-room interior overview in orbit mode", () => {
    const sc02 = findSteelcaseSpace("sc-02-nordic-deep-desk");
    const pose = computeSpatialCameraPose("orbit", sc02.dimensions, { x: 0, z: 2.2, yaw: Math.PI });

    expect(pose.orbitControlsEnabled).toBe(true);
    expect(pose.selfAvatarVisible).toBe(true);
    expect(pose.selfNameplateVisible).toBe(true);
    expect(isPointInsideRoom(pose.position, sc02.dimensions)).toBe(true);
    expect(isPointInsideRoom(pose.lookAt, sc02.dimensions)).toBe(true);
    expect(pose.position.y).toBeGreaterThan(pose.lookAt.y);
  });
});
