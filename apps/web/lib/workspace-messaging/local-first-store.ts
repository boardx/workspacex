"use client";

import type { PreviewBoardObject } from "@/components/whiteboard/fabric-preview/board-fabric-surface";
import type { ChannelSummary, WorkspaceMessage } from "./api";
import type { AvatarConfig, SpatialOfficeConfig } from "@repo/contracts/workspace-spatial-3d";
import { findSteelcaseSpace } from "@repo/contracts/steelcase-spaces";

export type LocalSyncState = "local_only" | "synced" | "syncing" | "offline_queued";

export interface LocalSyncQueueItem {
  id: string;
  kind: "send_message" | "save_board" | "save_space" | "save_avatar";
  roomId: string;
  payload: Record<string, unknown>;
  createdAt: string;
  retries: number;
}

const DB_NAME = "wsx-local-first-v1";
const DB_VERSION = 1;
const STORE_KV = "kv";
const LS_PREFIX = "wsx:lf:";

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openLocalDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_KV)) {
            db.createObjectStore(STORE_KV);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function kvGet<T>(key: string): Promise<T | null> {
  const db = await openLocalDb();
  if (db) {
    const val = await new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_KV, "readonly");
        const req = tx.objectStore(STORE_KV).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (val !== null) return val;
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${LS_PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`${LS_PREFIX}${key}`, JSON.stringify(value));
    } catch {
      // ignore localStorage quota overflow; IndexedDB handles larger payloads
    }
  }
  const db = await openLocalDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, "readwrite");
      tx.objectStore(STORE_KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Local-First starter channels so desktop/offline users immediately have
 * a complete, functional WorkspaceX messaging & 3D collaboration workspace
 * covering 经营 / 创新 / 项目管理 / 运营 with zero cloud dependency.
 */
export function buildDefaultLocalChannels(): ChannelSummary[] {
  const now = new Date().toISOString();
  return [
    {
      roomId: "10000000-0000-4000-8000-000000000001",
      kind: "public_channel",
      slug: "executive-ops",
      name: "经营决策 · Executive",
      topic: "季度经营复盘、战略目标与组织驾驶舱（支持本地优先与 3D 会议）",
      description: "经营场景核心频道",
      archived: false,
      memberCount: 6,
      isMember: true,
      notificationMode: "all",
      lastMessage: null,
      unreadCount: 0,
      activeHuddleCount: 0,
      createdAt: now,
    },
    {
      roomId: "10000000-0000-4000-8000-000000000002",
      kind: "public_channel",
      slug: "innovation-lab",
      name: "创新共创 · Innovation",
      topic: "设计思维、Sand3D 原型评审与 AI 创新实验",
      description: "创新场景核心频道",
      archived: false,
      memberCount: 8,
      isMember: true,
      notificationMode: "all",
      lastMessage: null,
      unreadCount: 0,
      activeHuddleCount: 0,
      createdAt: now,
    },
    {
      roomId: "10000000-0000-4000-8000-000000000003",
      kind: "public_channel",
      slug: "project-delivery",
      name: "项目管理 · Delivery",
      topic: "Sprint 冲刺看板、风险评审与跨组里程碑同步",
      description: "项目管理场景核心频道",
      archived: false,
      memberCount: 10,
      isMember: true,
      notificationMode: "all",
      lastMessage: null,
      unreadCount: 0,
      activeHuddleCount: 0,
      createdAt: now,
    },
    {
      roomId: "10000000-0000-4000-8000-000000000004",
      kind: "public_channel",
      slug: "operations-growth",
      name: "日常运营 · Operations",
      topic: "AI 组织大脑监控、增长复盘与客户成功响应",
      description: "运营场景核心频道",
      archived: false,
      memberCount: 12,
      isMember: true,
      notificationMode: "all",
      lastMessage: null,
      unreadCount: 0,
      activeHuddleCount: 0,
      createdAt: now,
    },
  ];
}

export const BOARD_SCENARIO_TEMPLATES: Record<
  "executive" | "innovation" | "project" | "operations",
  { label: string; objects: readonly PreviewBoardObject[] }
> = {
  executive: {
    label: "经营复盘画布",
    objects: [
      { id: "exec-1", kind: "sticky", label: "Q4 核心营收与毛利目标达成 108%", x: 70, y: 80, width: 200, height: 140, fill: "#F8D76E" },
      { id: "exec-2", kind: "sticky", label: "重点客户续费风险清单（Top 3）", x: 300, y: 80, width: 200, height: 140, fill: "#F9C6C9" },
      { id: "exec-3", kind: "sticky", label: "下季度资源倾斜：AI 原生协作与 3D 空间", x: 530, y: 80, width: 210, height: 140, fill: "#CDEBD7" },
    ],
  },
  innovation: {
    label: "创新共创画布",
    objects: [
      { id: "inno-1", kind: "sticky", label: "用户痛点：线上会议缺乏空间临场感", x: 70, y: 80, width: 200, height: 140, fill: "#BBDDF8" },
      { id: "inno-2", kind: "sticky", label: "原型方案：Sand3D + 空间语音近场社交", x: 300, y: 80, width: 200, height: 140, fill: "#D9CDF7" },
      { id: "inno-3", kind: "sticky", label: "本周验证实验：10 人 3D 站会流畅度", x: 530, y: 80, width: 210, height: 140, fill: "#F8D76E" },
    ],
  },
  project: {
    label: "项目管理冲刺板",
    objects: [
      { id: "proj-1", kind: "sticky", label: "[进行中] Local-First 离线同步引擎", x: 70, y: 80, width: 200, height: 140, fill: "#BBDDF8" },
      { id: "proj-2", kind: "sticky", label: "[阻塞] 跨端语音回声消除参数调优", x: 300, y: 80, width: 200, height: 140, fill: "#F9C6C9" },
      { id: "proj-3", kind: "sticky", label: "[已完成] Steelcase 20 套 3D 办公空间", x: 530, y: 80, width: 210, height: 140, fill: "#CDEBD7" },
    ],
  },
  operations: {
    label: "运营指挥画布",
    objects: [
      { id: "ops-1", kind: "sticky", label: "今日 SLA 99.98% · Yjs 同步 P99 14ms", x: 70, y: 80, width: 200, height: 140, fill: "#CDEBD7" },
      { id: "ops-2", kind: "sticky", label: "新客激活漏斗：3D 空间体验转化 +42%", x: 300, y: 80, width: 200, height: 140, fill: "#F8D76E" },
      { id: "ops-3", kind: "sticky", label: "值班待办：跟进 2 个企业私有化部署咨询", x: 530, y: 80, width: 210, height: 140, fill: "#BBDDF8" },
    ],
  },
};

export async function readLocalChannels(): Promise<ChannelSummary[]> {
  const saved = await kvGet<ChannelSummary[]>("channels");
  if (saved && saved.length > 0) return saved;
  const defaults = buildDefaultLocalChannels();
  await kvSet("channels", defaults);
  return defaults;
}

export async function writeLocalChannels(channels: readonly ChannelSummary[]): Promise<void> {
  await kvSet("channels", channels);
}

export async function readLocalMessages(roomId: string): Promise<WorkspaceMessage[]> {
  return (await kvGet<WorkspaceMessage[]>(`messages:${roomId}`)) ?? [];
}

export async function appendLocalMessage(roomId: string, msg: WorkspaceMessage): Promise<WorkspaceMessage[]> {
  const current = await readLocalMessages(roomId);
  if (current.some((m) => m.messageId === msg.messageId)) return current;
  const next = [...current, msg];
  await kvSet(`messages:${roomId}`, next);
  return next;
}

export async function writeLocalMessages(roomId: string, messages: readonly WorkspaceMessage[]): Promise<void> {
  await kvSet(`messages:${roomId}`, messages);
}

export async function readLocalBoard(roomId: string): Promise<PreviewBoardObject[]> {
  const saved = await kvGet<PreviewBoardObject[]>(`board:${roomId}`);
  if (saved && saved.length > 0) return saved;
  return [...BOARD_SCENARIO_TEMPLATES.project.objects];
}

export async function writeLocalBoard(roomId: string, objects: readonly PreviewBoardObject[]): Promise<void> {
  await kvSet(`board:${roomId}`, objects);
}

export async function readLocalSpaceConfig(scopeKind: "personal" | "room", scopeId: string): Promise<SpatialOfficeConfig | null> {
  return kvGet<SpatialOfficeConfig>(`space:${scopeKind}:${scopeId}`);
}

export async function writeLocalSpaceConfig(config: SpatialOfficeConfig): Promise<void> {
  await kvSet(`space:${config.scopeKind}:${config.scopeId}`, config);
}

export async function readLocalAvatar(userId: string): Promise<AvatarConfig | null> {
  return kvGet<AvatarConfig>(`avatar:${userId}`);
}

export async function writeLocalAvatar(userId: string, avatar: AvatarConfig): Promise<void> {
  await kvSet(`avatar:${userId}`, avatar);
}

export async function readSyncQueue(): Promise<LocalSyncQueueItem[]> {
  return (await kvGet<LocalSyncQueueItem[]>("sync-queue")) ?? [];
}

export async function enqueueSyncOp(item: Omit<LocalSyncQueueItem, "id" | "createdAt" | "retries">): Promise<LocalSyncQueueItem[]> {
  const queue = await readSyncQueue();
  const next: LocalSyncQueueItem[] = [
    ...queue,
    {
      ...item,
      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `sync-${Date.now()}`,
      createdAt: new Date().toISOString(),
      retries: 0,
    },
  ];
  await kvSet("sync-queue", next);
  return next;
}

export async function removeSyncOp(id: string): Promise<LocalSyncQueueItem[]> {
  const queue = await readSyncQueue();
  const next = queue.filter((q) => q.id !== id);
  await kvSet("sync-queue", next);
  return next;
}

export function buildFallbackLocalSpaceConfig(scopeKind: "personal" | "room", scopeId: string): SpatialOfficeConfig {
  const tpl = findSteelcaseSpace(scopeKind === "personal" ? "sc-02-nordic-deep-desk" : "sc-07-warm-timber-studio");
  return {
    scopeKind,
    scopeId,
    templateId: tpl.templateId,
    customName: tpl.name,
    ambientLighting: "daylight",
    monitors: [...tpl.defaultMonitors],
    props: [...tpl.defaultProps],
    aiHostEnabled: true,
    socialRadiusMeters: 3.2,
  };
}
