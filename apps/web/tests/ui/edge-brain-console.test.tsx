import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { EdgeBrainConsole } from "@/components/brain/edge-brain-console";

vi.mock("@/lib/edge-knowledge-graph-api", () => ({
  getEdgeKgStatus: vi.fn().mockResolvedValue({
    ok: true,
    mode: "light_indexing",
    idleSeconds: 45,
    exclusiveGpuBusy: false,
    memory: { tier: "pro-32gb", budgetMb: 20000, allocatedMb: 3800, availableMb: 16200 },
    outboxQueued: 0,
    outboxFailed: 0,
    totalClaims: 14,
    totalObjects: 6,
    watchedFoldersCount: 1,
  }),
  listEdgeWatchedFolders: vi.fn().mockResolvedValue({
    ok: true,
    folders: [
      {
        id: "wf-1",
        folderPath: "/Users/demo/Documents/Architecture",
        label: "Architecture",
        scopeKind: "personal",
        scopeId: "local-guest-user",
        privacyLock: true,
        enabled: true,
        fileCount: 8,
        indexedCount: 8,
        claimCount: 14,
        lastScanAt: "2026-12-18T12:00:00Z",
        createdAt: "2026-12-18T11:00:00Z",
      },
    ],
  }),
  runEdgeSleepConsolidation: vi.fn().mockResolvedValue({
    ok: true,
    outboxDrained: 2,
    mergedObjects: 1,
    promotedPersonal: 3,
    activeConflicts: 0,
    durationMs: 18,
  }),
  addEdgeWatchedFolder: vi.fn().mockResolvedValue({
    ok: true,
    folder: {
      id: "wf-2",
      folderPath: "/Users/demo/Notes",
      label: "Notes",
      scopeKind: "personal",
      scopeId: "local-guest-user",
      privacyLock: true,
      enabled: true,
      fileCount: 4,
      indexedCount: 4,
      claimCount: 7,
      lastScanAt: "2026-12-18T12:05:00Z",
      createdAt: "2026-12-18T12:05:00Z",
    },
    initialScan: { scannedFiles: 4, newlyIndexed: 4, skippedUnchanged: 0, claimsAdded: 7 },
  }),
  rescanEdgeWatchedFolder: vi.fn().mockResolvedValue({
    ok: true,
    scannedFiles: 8,
    newlyIndexed: 0,
    skippedUnchanged: 8,
    claimsAdded: 0,
  }),
  removeEdgeWatchedFolder: vi.fn().mockResolvedValue({ ok: true }),
  recallEdgeKgHybrid: vi.fn().mockResolvedValue({
    ok: true,
    items: [
      {
        claimId: "clm-1",
        statement: "我们决定采用 SQLite FTS5 加本地向量做端侧五路混合检索。",
        kind: "decision",
        triState: "confirmed",
        scope: "personal",
        saidAt: "2026-12-18T12:00:00Z",
        channels: ["fts", "vector", "graph"],
        score: 0.052,
        graphPath: [{ from: "SQLite FTS5", relation: "about", to: "关联结论" }],
      },
    ],
  }),
  previewEdgeSanitizedPromotion: vi.fn().mockResolvedValue({
    ok: true,
    totalClaims: 1,
    totalRedactions: 2,
    lockedRawFilesCount: 1,
    rawBytesUploaded: 0,
    items: [
      {
        claimId: "clm-1",
        kind: "decision",
        originalStatement: "联系 alice@company.com 密钥 sk-secret",
        sanitizedStatement: "联系 [已脱敏邮箱] 密钥 [已脱敏密钥]",
        sanitizedExcerpt: "",
        redactionCount: 2,
        redactionKinds: ["email", "api_key"],
        rawFileLockedOnDevice: true,
        sourceFingerprint: "abc123",
        sourceLabel: "本机受保护知识源（仅同步脱敏结论）",
      },
    ],
  }),
  promoteEdgeClaimsUpstream: vi.fn().mockResolvedValue({ ok: true }),
  syncOrgBrainOfflineMirror: vi.fn().mockResolvedValue({
    ok: true,
    objectsSynced: 5,
    claimsSynced: 12,
    edgesSynced: 9,
  }),
}));

describe("EdgeBrainConsole", () => {
  it("renders governor metrics, runs sleep consolidation, hybrid recall, PII sanitization & org mirror sync", async () => {
    const onChanged = vi.fn().mockResolvedValue({});
    render(
      <I18nProvider initialLocale="zh-CN">
        <EdgeBrainConsole
          personal={{
            scope: { kind: "personal", id: "local-guest-user" },
            revision: 1,
            objects: [],
            claims: [
              {
                id: "clm-1",
                scope: { kind: "personal", id: "local-guest-user" },
                kind: "decision",
                statement: "联系 alice@company.com",
                status: "accepted",
                triState: "confirmed",
                confidence: 0.9,
                createdBy: "human",
                reviewedBy: null,
                supersedesClaimId: null,
                derivedFromClaimId: null,
                aboutObjectIds: [],
                supportingCount: 1,
                contradictingCount: 0,
                createdAt: "2026-12-18T12:00:00Z",
              },
            ],
            edges: [],
            replaced: [],
          }}
          onChanged={onChanged}
        />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByText("14")).toBeVisible());
    expect(screen.getByText("Architecture")).toBeVisible();
    expect(screen.getByText("原文件锁本机")).toBeVisible();

    // 1. Trigger Sleep Consolidation
    fireEvent.click(screen.getByTestId("edge-run-consolidation-btn"));
    await waitFor(() => expect(screen.getByTestId("edge-brain-feedback")).toHaveTextContent("睡眠记忆整理完成"));

    // 2. Test 5-way Hybrid Recall
    fireEvent.change(screen.getByTestId("edge-recall-input"), { target: { value: "SQLite FTS5" } });
    fireEvent.submit(screen.getByTestId("edge-recall-input").closest("form")!);
    await waitFor(() => expect(screen.getByTestId("edge-recall-results")).toHaveTextContent("SQLite FTS5 加本地向量"));

    // 3. Test On-Device PII Sanitizer & Promotion
    fireEvent.click(screen.getByTestId("edge-preview-sanitize-btn"));
    await waitFor(() => expect(screen.getByTestId("edge-sanitize-preview-card")).toHaveTextContent("[已脱敏邮箱]"));
    fireEvent.click(screen.getByTestId("edge-confirm-promote-btn"));
    await waitFor(() => expect(screen.getByTestId("edge-brain-feedback")).toHaveTextContent("0 字节原始敏感文件上传"));

    // 4. Test Offline Org Brain Mirror Sync
    fireEvent.click(screen.getByTestId("edge-sync-org-mirror-btn"));
    await waitFor(() => expect(screen.getByTestId("edge-brain-feedback")).toHaveTextContent("组织大脑离线镜像同步完成"));
  });
});
