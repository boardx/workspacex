/**
 * RT2-503: 3D 虚拟办公与会议空间导航状态机（键盘/点击移动 + 工位预设 + 零第三方品牌文案）。
 */

export type MeetingSpaceStationId =
  | "focus-studio"
  | "cocreate-hall"
  | "executive-briefing"
  | "ops-command";

export interface Vec3Tuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MeetingSpaceStationPreset {
  readonly id: MeetingSpaceStationId;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly cameraPosition: Vec3Tuple;
  readonly avatarSpawn: Vec3Tuple;
  readonly screenCount: number;
}

export const MEETING_SPACE_STATIONS: readonly MeetingSpaceStationPreset[] = [
  {
    id: "focus-studio",
    labelZh: "专注工作室",
    labelEn: "Focus Studio",
    cameraPosition: { x: 0, y: 11.8, z: 13.8 },
    avatarSpawn: { x: 0, y: 0, z: 2.2 },
    screenCount: 2,
  },
  {
    id: "cocreate-hall",
    labelZh: "创新共创大厅",
    labelEn: "Co-Creation Hall",
    cameraPosition: { x: 0, y: 12.6, z: 15.2 },
    avatarSpawn: { x: -2.4, y: 0, z: 1.5 },
    screenCount: 4,
  },
  {
    id: "executive-briefing",
    labelZh: "经营决策室",
    labelEn: "Decision Room",
    cameraPosition: { x: 0, y: 13.2, z: 16.0 },
    avatarSpawn: { x: 2.0, y: 0, z: 1.8 },
    screenCount: 6,
  },
  {
    id: "ops-command",
    labelZh: "运营指挥中心",
    labelEn: "Operations Hub",
    cameraPosition: { x: 0, y: 12.8, z: 15.6 },
    avatarSpawn: { x: 0, y: 0, z: 3.0 },
    screenCount: 5,
  },
];

const ROOM_BOUNDS = { minX: -8, maxX: 8, minZ: -6, maxZ: 6 } as const;

export function moveAvatarByKeyboard(
  current: Vec3Tuple,
  key: string,
  stepSize = 0.65,
): Vec3Tuple {
  let dx = 0;
  let dz = 0;
  const k = key.toLowerCase();
  if (k === "w" || k === "arrowup") dz = -stepSize;
  else if (k === "s" || k === "arrowdown") dz = stepSize;
  else if (k === "a" || k === "arrowleft") dx = -stepSize;
  else if (k === "d" || k === "arrowright") dx = stepSize;

  return {
    x: Math.max(ROOM_BOUNDS.minX, Math.min(ROOM_BOUNDS.maxX, Number((current.x + dx).toFixed(2)))),
    y: current.y,
    z: Math.max(ROOM_BOUNDS.minZ, Math.min(ROOM_BOUNDS.maxZ, Number((current.z + dz).toFixed(2)))),
  };
}
