export type SpatialCameraMode = "orbit" | "third_person" | "first_person";

export interface SpatialRoomDimensions {
  width: number;
  depth: number;
  height: number;
}

export interface SpatialPlayerPose {
  x: number;
  z: number;
  yaw: number;
  jumpY?: number;
  seated?: boolean;
}

export interface SpatialVec3 {
  x: number;
  y: number;
  z: number;
}

export interface SpatialCameraPose {
  position: SpatialVec3;
  lookAt: SpatialVec3;
  orbitControlsEnabled: boolean;
  selfAvatarVisible: boolean;
  selfNameplateVisible: boolean;
}

export const SPATIAL_CAMERA_WALL_MARGIN = 0.55;
export const SPATIAL_CAMERA_FLOOR_MARGIN = 0.35;
export const SPATIAL_CAMERA_CEILING_MARGIN = 0.35;

export function cycleSpatialCameraMode(current: SpatialCameraMode): SpatialCameraMode {
  if (current === "orbit") return "third_person";
  if (current === "third_person") return "first_person";
  return "orbit";
}

export function clampPointInsideRoom(
  point: SpatialVec3,
  dims: SpatialRoomDimensions,
  wallMargin = SPATIAL_CAMERA_WALL_MARGIN,
): SpatialVec3 {
  const halfW = Math.max(0.5, dims.width / 2);
  const halfD = Math.max(0.5, dims.depth / 2);
  const safeMarginX = Math.min(wallMargin, Math.max(0.1, halfW - 0.1));
  const safeMarginZ = Math.min(wallMargin, Math.max(0.1, halfD - 0.1));
  const minY = SPATIAL_CAMERA_FLOOR_MARGIN;
  const maxY = Math.max(minY + 0.25, dims.height - SPATIAL_CAMERA_CEILING_MARGIN);

  return {
    x: Math.max(-halfW + safeMarginX, Math.min(halfW - safeMarginX, point.x)),
    y: Math.max(minY, Math.min(maxY, point.y)),
    z: Math.max(-halfD + safeMarginZ, Math.min(halfD - safeMarginZ, point.z)),
  };
}

export function isPointInsideRoom(
  point: SpatialVec3,
  dims: SpatialRoomDimensions,
  epsilon = 0.05,
): boolean {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) {
    return false;
  }
  const halfW = dims.width / 2 - epsilon;
  const halfD = dims.depth / 2 - epsilon;
  return (
    point.x >= -halfW &&
    point.x <= halfW &&
    point.z >= -halfD &&
    point.z <= halfD &&
    point.y >= epsilon &&
    point.y <= dims.height - epsilon
  );
}

/**
 * Computes a guaranteed in-room camera pose and lookAt target for all 3 camera modes:
 * - `orbit`: elevated 3/4 interior overview from the open front-right corner, OrbitControls enabled.
 * - `third_person`: behind-the-shoulder follow camera strictly clamped inside room bounds so it never clips behind walls.
 * - `first_person`: eye-level camera slightly forward of the avatar torso along facing yaw, with self avatar & nameplate hidden.
 */
export function computeSpatialCameraPose(
  mode: SpatialCameraMode,
  dims: SpatialRoomDimensions,
  player: SpatialPlayerPose,
): SpatialCameraPose {
  const fwdX = Math.sin(player.yaw);
  const fwdZ = Math.cos(player.yaw);
  const jumpY = Number.isFinite(player.jumpY) ? (player.jumpY as number) : 0;
  const seatOffset = player.seated ? -0.22 : 0;

  if (mode === "first_person") {
    const eyeY = 1.52 + seatOffset + jumpY;
    const forwardOffset = 0.26;
    const position = clampPointInsideRoom(
      {
        x: player.x + fwdX * forwardOffset,
        y: eyeY,
        z: player.z + fwdZ * forwardOffset,
      },
      dims,
      SPATIAL_CAMERA_WALL_MARGIN,
    );

    const lookDistance = Math.min(3.5, Math.max(1.8, Math.min(dims.width, dims.depth) * 0.4));
    const lookY = Math.max(0.8, Math.min(dims.height - SPATIAL_CAMERA_CEILING_MARGIN, position.y - 0.08));
    const rawLookAt: SpatialVec3 = {
      x: position.x + fwdX * lookDistance,
      y: lookY,
      z: position.z + fwdZ * lookDistance,
    };
    const clampedLookAt = clampPointInsideRoom(rawLookAt, dims, 0.22);
    const horizontalDist = Math.hypot(clampedLookAt.x - position.x, clampedLookAt.z - position.z);
    const lookAt: SpatialVec3 =
      horizontalDist >= 0.45
        ? clampedLookAt
        : {
            x: position.x + fwdX * 1.5,
            y: lookY,
            z: position.z + fwdZ * 1.5,
          };

    return {
      position,
      lookAt,
      orbitControlsEnabled: false,
      selfAvatarVisible: false,
      selfNameplateVisible: false,
    };
  }

  if (mode === "third_person") {
    const followDistance = Math.min(3.2, Math.max(2.0, Math.min(dims.width, dims.depth) * 0.34));
    const desiredCamY = Math.min(dims.height - 0.42, 2.25 + jumpY * 0.5);
    let position = clampPointInsideRoom(
      {
        x: player.x - fwdX * followDistance,
        y: desiredCamY,
        z: player.z - fwdZ * followDistance,
      },
      dims,
      SPATIAL_CAMERA_WALL_MARGIN,
    );

    // If wall clamping pushed the camera almost directly on top of the avatar,
    // offset slightly sideways toward the room center so it never sits inside the head/nameplate.
    const horizDistToPlayer = Math.hypot(position.x - player.x, position.z - player.z);
    if (horizDistToPlayer < 0.85) {
      const sideSign = player.x >= 0 ? -1 : 1;
      const rightX = -fwdZ;
      const rightZ = fwdX;
      position = clampPointInsideRoom(
        {
          x: position.x + rightX * sideSign * 0.9,
          y: Math.min(dims.height - SPATIAL_CAMERA_CEILING_MARGIN, desiredCamY + 0.2),
          z: position.z + rightZ * sideSign * 0.9,
        },
        dims,
        SPATIAL_CAMERA_WALL_MARGIN,
      );
    }

    const lookAt = clampPointInsideRoom(
      {
        x: player.x + fwdX * 1.1,
        y: 1.35 + seatOffset * 0.5 + jumpY * 0.5,
        z: player.z + fwdZ * 1.1,
      },
      dims,
      0.3,
    );

    return {
      position,
      lookAt,
      orbitControlsEnabled: false,
      selfAvatarVisible: true,
      selfNameplateVisible: true,
    };
  }

  // "orbit" (自由视角) & resetCamera: guaranteed in-room elevated 3/4 interior overview
  const position = clampPointInsideRoom(
    {
      x: dims.width * 0.38,
      y: Math.min(dims.height - 0.42, Math.max(2.3, dims.height * 0.82)),
      z: dims.depth * 0.4,
    },
    dims,
    SPATIAL_CAMERA_WALL_MARGIN,
  );
  const lookAt = clampPointInsideRoom(
    {
      x: 0,
      y: 1.25,
      z: -dims.depth * 0.12,
    },
    dims,
    0.3,
  );

  return {
    position,
    lookAt,
    orbitControlsEnabled: true,
    selfAvatarVisible: true,
    selfNameplateVisible: true,
  };
}
