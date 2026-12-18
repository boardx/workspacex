"use client";

import * as React from "react";
import {
  CloudDownload, Cpu, FolderPlus, HardDrive, Lock, Moon, RefreshCw,
  Search, ShieldCheck, Sparkles, Trash2, UploadCloud,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import type { PersonalKnowledge } from "@/lib/knowledge-graph-api";
import { claimKindLabel } from "@/lib/knowledge-graph-view";
import {
  addEdgeWatchedFolder,
  getEdgeKgStatus,
  listEdgeWatchedFolders,
  previewEdgeSanitizedPromotion,
  promoteEdgeClaimsUpstream,
  recallEdgeKgHybrid,
  removeEdgeWatchedFolder,
  rescanEdgeWatchedFolder,
  runEdgeSleepConsolidation,
  syncOrgBrainOfflineMirror,
  type EdgeKgGovernorStatus,
  type EdgeRecalledItem,
  type EdgeSanitizedPreview,
  type EdgeWatchedFolder,
} from "@/lib/edge-knowledge-graph-api";

export function EdgeBrainConsole({
  personal,
  onChanged,
}: {
  personal: PersonalKnowledge;
  onChanged: () => Promise<unknown>;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";

  const [status, setStatus] = React.useState<EdgeKgGovernorStatus | null>(null);
  const [folders, setFolders] = React.useState<readonly EdgeWatchedFolder[]>([]);
  const [folderPath, setFolderPath] = React.useState("");
  const [folderLabel, setFolderLabel] = React.useState("");
  const [privacyLock, setPrivacyLock] = React.useState(true);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [recallQuery, setRecallQuery] = React.useState("");
  const [recallHits, setRecallHits] = React.useState<readonly EdgeRecalledItem[] | null>(null);

  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [promoteTarget, setPromoteTarget] = React.useState<"org" | "project">("org");
  const [sanitizePreview, setSanitizePreview] = React.useState<EdgeSanitizedPreview | null>(null);

  const loadEdgeData = React.useCallback(async () => {
    try {
      const [st, wf] = await Promise.all([getEdgeKgStatus(), listEdgeWatchedFolders()]);
      setStatus(st);
      setFolders(wf.folders);
    } catch {
      /* Cloud-only runtime without local Rust core gracefully hides or shows empty */
    }
  }, []);

  React.useEffect(() => {
    void loadEdgeData();
  }, [loadEdgeData]);

  const handleConsolidate = async () => {
    setBusyAction("consolidate");
    setFeedback(null);
    try {
      const res = await runEdgeSleepConsolidation();
      setFeedback(
        isZh
          ? `睡眠记忆整理完成（${res.durationMs}ms）：消化队列 ${res.outboxDrained} 项 · 合并同名实体 ${res.mergedObjects} 个 · 归纳个人长期记忆 ${res.promotedPersonal} 条`
          : `Sleep consolidation complete (${res.durationMs}ms): drained ${res.outboxDrained}, merged ${res.mergedObjects} entities, promoted ${res.promotedPersonal} claims`,
      );
      await Promise.all([loadEdgeData(), onChanged()]);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : isZh ? "整理失败" : "Consolidation failed");
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPath.trim()) return;
    setBusyAction("add-folder");
    setFeedback(null);
    try {
      const res = await addEdgeWatchedFolder({
        folderPath: folderPath.trim(),
        label: folderLabel.trim() || undefined,
        privacyLock,
      });
      setFolderPath("");
      setFolderLabel("");
      const scan = res.initialScan;
      setFeedback(
        scan
          ? (isZh
            ? `已挂载本地目录并完成增量扫描：扫描 ${scan.scannedFiles} 个文件，新入库 ${scan.newlyIndexed} 个，抽取知识结论 ${scan.claimsAdded} 条`
            : `Folder mounted: scanned ${scan.scannedFiles} files, indexed ${scan.newlyIndexed}, extracted ${scan.claimsAdded} claims`)
          : (isZh ? "本地目录挂载成功" : "Folder mounted"),
      );
      await Promise.all([loadEdgeData(), onChanged()]);
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : isZh
            ? "挂载目录失败，请确认本机路径存在"
            : "Failed to mount folder; verify the local path exists",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRescan = async (id: string) => {
    setBusyAction(`scan-${id}`);
    setFeedback(null);
    try {
      const scan = await rescanEdgeWatchedFolder(id);
      setFeedback(
        isZh
          ? `增量扫描完成：新变更 ${scan.newlyIndexed} 个文件，未变更跳过 ${scan.skippedUnchanged} 个，新增结论 ${scan.claimsAdded} 条`
          : `Incremental scan: ${scan.newlyIndexed} updated, ${scan.skippedUnchanged} unchanged, ${scan.claimsAdded} new claims`,
      );
      await Promise.all([loadEdgeData(), onChanged()]);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveFolder = async (id: string) => {
    setBusyAction(`del-${id}`);
    try {
      await removeEdgeWatchedFolder(id);
      await loadEdgeData();
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recallQuery.trim()) return;
    setBusyAction("recall");
    try {
      const res = await recallEdgeKgHybrid({ query: recallQuery.trim(), topK: 6 });
      setRecallHits(res.items);
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreviewSanitize = async () => {
    const ids = selectedIds.length > 0 ? selectedIds : personal.claims.slice(0, 5).map((c) => c.id);
    if (ids.length === 0) return;
    setBusyAction("sanitize");
    try {
      const prev = await previewEdgeSanitizedPromotion(ids);
      setSanitizePreview(prev);
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmPromoteOrg = async () => {
    if (!sanitizePreview) return;
    setBusyAction("promote-org");
    try {
      const ids = sanitizePreview.items.map((it) => it.claimId);
      await promoteEdgeClaimsUpstream({ claimIds: ids, targetScope: promoteTarget });
      setSanitizePreview(null);
      setSelectedIds([]);
      const targetName = promoteTarget === "org"
        ? (isZh ? "组织大脑（L3）" : "Organization Brain (L3)")
        : (isZh ? "项目大脑（L2）" : "Project Brain (L2)");
      setFeedback(
        isZh
          ? `已完成端侧 PII 脱敏并晋升 ${ids.length} 条蒸馏结论至${targetName}（0 字节原始敏感文件上传）`
          : `Promoted ${ids.length} PII-scrubbed claims to ${targetName} (0 raw file bytes uploaded)`,
      );
      await Promise.all([loadEdgeData(), onChanged()]);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncOrgMirror = async () => {
    setBusyAction("mirror");
    setFeedback(null);
    try {
      const res = await syncOrgBrainOfflineMirror();
      setFeedback(
        isZh
          ? `组织大脑离线镜像同步完成：实体 ${res.objectsSynced} 个 · 结论 ${res.claimsSynced} 条 · 关系边 ${res.edgesSynced} 条（断网亦可毫秒级检索）`
          : `Offline Org Brain mirror synced: ${res.objectsSynced} objects, ${res.claimsSynced} claims, ${res.edgesSynced} edges`,
      );
      await loadEdgeData();
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : isZh
            ? "同步离线镜像失败"
            : "Failed to sync offline mirror",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const modeBadge = (() => {
    if (!status) return null;
    if (status.mode === "interactive_foreground") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-info/15 px-2.5 py-0.5 text-11 font-medium text-info">
          {isZh ? "前台交互优先（后台建图已让路）" : "Foreground Priority"}
        </span>
      );
    }
    if (status.mode === "light_indexing") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-11 font-medium text-primary">
          {isZh ? "闲时微批建图中" : "Idle Micro-Batch Indexing"}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2.5 py-0.5 text-11 font-medium text-success">
        {isZh ? "深度睡眠整理就绪" : "Deep Sleep Consolidation Ready"}
      </span>
    );
  })();

  return (
    <div className="flex flex-col gap-5" data-testid="edge-brain-console">
      {feedback ? (
        <div
          role="status"
          data-testid="edge-brain-feedback"
          className="rounded-card border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-12 font-medium text-foreground"
        >
          {feedback}
        </div>
      ) : null}

      {/* 1. Idle Compute Governor & Sleep Consolidation */}
      <section className="rounded-container border border-border-subtle bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Cpu aria-hidden className="h-4 w-4 text-primary" />
              <h2 className="text-14 font-semibold text-foreground">
                {isZh ? "本机 AI 算力调度与睡眠记忆整理" : "Edge Compute Governor & Sleep Consolidation"}
              </h2>
              {modeBadge}
            </div>
            <p className="text-12 text-muted-foreground">
              {isZh
                ? "前台对话、语音与生图毫秒级抢占算力；空闲时段自动调用本地模型消化队列、合并同名实体并归纳长期画像。"
                : "Foreground tasks preempt within <100ms; idle compute drains the extraction queue and consolidates long-term memory."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              data-testid="edge-sync-org-mirror-btn"
              onClick={() => void handleSyncOrgMirror()}
              className="gap-1.5"
            >
              <CloudDownload aria-hidden className="h-3.5 w-3.5" />
              <span>{isZh ? "同步组织大脑离线镜像" : "Sync Offline Org Mirror"}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={busyAction !== null}
              data-testid="edge-run-consolidation-btn"
              onClick={() => void handleConsolidate()}
              className="gap-1.5"
            >
              <Moon aria-hidden className="h-3.5 w-3.5" />
              <span>{busyAction === "consolidate" ? (isZh ? "整理中…" : "Consolidating…") : (isZh ? "立即执行睡眠整理" : "Run Sleep Consolidation")}</span>
            </Button>
          </div>
        </div>

        {status ? (
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-card border border-border-subtle bg-muted/30 p-2.5">
              <p className="text-11 text-muted-foreground">{isZh ? "本机知识结论" : "Local Claims"}</p>
              <p className="mt-0.5 text-18 font-semibold tabular-nums text-foreground">{status.totalClaims}</p>
            </div>
            <div className="rounded-card border border-border-subtle bg-muted/30 p-2.5">
              <p className="text-11 text-muted-foreground">{isZh ? "知识图谱实体" : "Graph Entities"}</p>
              <p className="mt-0.5 text-18 font-semibold tabular-nums text-foreground">{status.totalObjects}</p>
            </div>
            <div className="rounded-card border border-border-subtle bg-muted/30 p-2.5">
              <p className="text-11 text-muted-foreground">{isZh ? "本机挂载目录" : "Watched Folders"}</p>
              <p className="mt-0.5 text-18 font-semibold tabular-nums text-foreground">{status.watchedFoldersCount}</p>
            </div>
            <div className="rounded-card border border-border-subtle bg-muted/30 p-2.5">
              <p className="text-11 text-muted-foreground">{isZh ? "算力内存预算" : "RAM Budget"}</p>
              <p className="mt-0.5 text-13 font-semibold tabular-nums text-foreground">
                {status.memory.allocatedMb} / {status.memory.budgetMb} MB ({status.memory.tier})
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {/* 2. Local Watched Folders */}
      <section className="rounded-container border border-border-subtle bg-card p-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <HardDrive aria-hidden className="h-4 w-4 text-primary" />
            <h2 className="text-14 font-semibold text-foreground">
              {isZh ? "本地知识文件夹挂载（SHA-256 增量索引 + 本地 OCR）" : "Local Watched Knowledge Folders"}
            </h2>
          </div>
          <p className="text-12 text-muted-foreground">
            {isZh
              ? "挂载本机工作目录（PDF / Markdown / Word / Excel / 图片），原始文件留在本地磁盘，使用本地模型免费抽取图谱。"
              : "Mount local folders (PDF / Markdown / Office / Images). Raw files stay on disk while local AI builds your graph."}
          </p>
        </div>

        <form onSubmit={handleAddFolder} className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <Input
            value={folderPath}
            onChange={(e) => setFolderPath(e.currentTarget.value)}
            placeholder={isZh ? "输入本机绝对路径，例如 /Users/you/Documents/项目资料" : "/Users/you/Documents/Notes"}
            aria-label={isZh ? "本地文件夹路径" : "Local folder path"}
            data-testid="edge-watched-folder-path"
            className="flex-1"
          />
          <Input
            value={folderLabel}
            onChange={(e) => setFolderLabel(e.currentTarget.value)}
            placeholder={isZh ? "目录别名（可选）" : "Alias (optional)"}
            aria-label={isZh ? "挂载目录别名" : "Folder alias"}
            data-testid="edge-watched-folder-label"
            className="sm:w-40"
          />
          <label className="inline-flex shrink-0 items-center gap-1.5 text-12 text-foreground">
            <input
              type="checkbox"
              checked={privacyLock}
              onChange={(e) => setPrivacyLock(e.currentTarget.checked)}
              className="rounded border-border"
            />
            <Lock aria-hidden className="h-3.5 w-3.5 text-success" />
            <span>{isZh ? "严格锁本机（原文件不出网）" : "Lock raw files on device"}</span>
          </label>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!folderPath.trim() || busyAction !== null}
            data-testid="edge-add-folder-btn"
            className="gap-1.5"
          >
            <FolderPlus aria-hidden className="h-3.5 w-3.5" />
            <span>{isZh ? "挂载并索引" : "Mount & Index"}</span>
          </Button>
        </form>

        {folders.length > 0 ? (
          <div className="mt-3 space-y-2">
            {folders.map((f) => (
              <div
                key={f.id}
                data-testid={`edge-watched-folder-${f.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border-subtle bg-muted/20 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-13 font-medium text-foreground">{f.label}</span>
                    {f.privacyLock ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-10 font-medium text-success">
                        <Lock aria-hidden className="h-2.5 w-2.5" />
                        {isZh ? "原文件锁本机" : "On-Device Locked"}
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-11 text-muted-foreground" title={f.folderPath}>
                    {f.folderPath} · {isZh ? `已索引 ${f.indexedCount}/${f.fileCount} 文件 · 沉淀 ${f.claimCount} 条结论` : `${f.indexedCount}/${f.fileCount} files · ${f.claimCount} claims`}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={busyAction !== null}
                    onClick={() => void handleRescan(f.id)}
                    className="gap-1"
                  >
                    <RefreshCw aria-hidden className="h-3 w-3" />
                    <span>{isZh ? "增量重扫" : "Rescan"}</span>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={busyAction !== null}
                    aria-label={isZh ? `移除挂载目录 ${f.label}` : `Remove watched folder ${f.label}`}
                    title={isZh ? `移除挂载目录 ${f.label}` : `Remove watched folder ${f.label}`}
                    onClick={() => void handleRemoveFolder(f.id)}
                  >
                    <Trash2 aria-hidden className="h-3 w-3 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* 3. 5-Way Hybrid Local Recall Playground */}
      <section className="rounded-container border border-border-subtle bg-card p-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Search aria-hidden className="h-4 w-4 text-primary" />
            <h2 className="text-14 font-semibold text-foreground">
              {isZh ? "本地五路混合检索验证台（FTS5 + 语义向量 + 2-Hop 图遍历 + 冲突成对召回）" : "5-Way Hybrid Local Graph Recall"}
            </h2>
          </div>
          <p className="text-12 text-muted-foreground">
            {isZh
              ? "联合检索会话记忆、个人大脑与本机缓存的组织大脑镜像，毫秒级返回可溯源证据与图路径。"
              : "Federated sub-15ms RRF search across session, personal brain, and offline organization mirror."}
          </p>
        </div>

        <form onSubmit={handleRecall} className="mt-3 flex gap-2">
          <Input
            value={recallQuery}
            onChange={(e) => setRecallQuery(e.currentTarget.value)}
            placeholder={isZh ? "输入关键词或问题测试本机图谱五路召回…" : "Test local 5-way hybrid graph recall…"}
            data-testid="edge-recall-input"
            className="flex-1"
          />
          <Button type="submit" size="sm" variant="outline" disabled={!recallQuery.trim() || busyAction !== null}>
            {isZh ? "检索图谱" : "Recall"}
          </Button>
        </form>

        {recallHits !== null ? (
          <div className="mt-3 space-y-2" data-testid="edge-recall-results">
            {recallHits.length === 0 ? (
              <p className="text-12 text-muted-foreground">{isZh ? "未命中相关本地知识条目。" : "No matching local claims."}</p>
            ) : (
              recallHits.map((hit) => (
                <div key={hit.claimId} className="rounded-card border border-border-subtle bg-muted/20 p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 text-10 font-semibold text-primary">
                        {(isZh
                          ? ({ chat_session: "会话", personal: "个人大脑", project: "项目大脑", org: "组织大脑" } as Record<string, string>)[hit.scope]
                          : ({ chat_session: "Session", personal: "Personal", project: "Project", org: "Org Brain" } as Record<string, string>)[hit.scope]) ?? hit.scope}
                        {" · "}
                        {(isZh
                          ? ({ decision: "决定", goal: "目标", preference: "偏好", fact: "事实", todo: "待办", risk: "风险", hypothesis: "猜测" } as Record<string, string>)[hit.kind]
                          : ({ decision: "Decision", goal: "Goal", preference: "Preference", fact: "Fact", todo: "To-do", risk: "Risk", hypothesis: "Hypothesis" } as Record<string, string>)[hit.kind]) ?? hit.kind}
                      </span>
                      {hit.channels.map((ch) => {
                        const channelLabel = isZh
                          ? ({
                              fts: "全文检索",
                              vector: "语义向量",
                              graph: "双跳图谱",
                              entity: "实体对齐",
                              contested_pair: "冲突成对",
                            } as Record<string, string>)[ch] ?? ch
                          : ({
                              fts: "FTS",
                              vector: "Vector",
                              graph: "2-Hop Graph",
                              entity: "Entity",
                              contested_pair: "Conflict Pair",
                            } as Record<string, string>)[ch] ?? ch;
                        return (
                          <span key={ch} className="rounded border border-border-subtle bg-card px-1.5 py-0.5 text-10 text-muted-foreground">
                            {channelLabel}
                          </span>
                        );
                      })}
                    </div>
                    <span className="text-10 tabular-nums text-muted-foreground">RRF {hit.score}</span>
                  </div>
                  <p className="mt-1.5 text-12 text-foreground">{hit.statement}</p>
                  {hit.graphPath && hit.graphPath.length > 0 ? (
                    <p className="mt-1 text-10 text-muted-foreground">
                      {hit.graphPath.map((g) => `${g.from} —[${g.relation}]→ ${g.to}`).join(" · ")}
                    </p>
                  ) : null}
                </div>
              ))
            )}
          </div>
        ) : null}
      </section>

      {/* 4. Local PII Sanitizer & Distilled Promotion to Organization Brain */}
      <section className="rounded-container border border-border-subtle bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck aria-hidden className="h-4 w-4 text-success" />
              <h2 className="text-14 font-semibold text-foreground">
                {isZh ? "端侧隐私脱敏与蒸馏晋升组织大脑" : "On-Device PII Scrubbing & Org Brain Promotion"}
              </h2>
            </div>
            <p className="text-12 text-muted-foreground">
              {isZh
                ? "在出网前由本机自动抹除手机号、邮箱、证件号与 API 密钥，只上传脱敏后的结构化结论，原始敏感文档 0 字节上传。"
                : "Automatically scrubs emails, phone numbers, IDs, and API keys on-device before promoting distilled claims."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-control border border-border-subtle bg-muted/40 p-0.5 text-11" role="group" aria-label={isZh ? "晋升目标层级" : "Promotion target scope"}>
              <button
                type="button"
                data-testid="edge-promote-target-org"
                onClick={() => setPromoteTarget("org")}
                className={`rounded-control px-2 py-1 font-medium transition-colors duration-fast ${promoteTarget === "org" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {isZh ? "组织大脑 L3" : "Org Brain L3"}
              </button>
              <button
                type="button"
                data-testid="edge-promote-target-project"
                onClick={() => setPromoteTarget("project")}
                className={`rounded-control px-2 py-1 font-medium transition-colors duration-fast ${promoteTarget === "project" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {isZh ? "项目大脑 L2" : "Project Brain L2"}
              </button>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={personal.claims.length === 0 || busyAction !== null}
              data-testid="edge-preview-sanitize-btn"
              onClick={() => void handlePreviewSanitize()}
              className="gap-1.5"
            >
              <Sparkles aria-hidden className="h-3.5 w-3.5 text-primary" />
              <span>
                {selectedIds.length > 0
                  ? (isZh ? `预览脱敏已选 (${selectedIds.length})` : `Preview Selected (${selectedIds.length})`)
                  : (isZh ? "预览端侧脱敏并晋升" : "Preview PII Scrub & Promote")}
              </span>
            </Button>
          </div>
        </div>

        {personal.claims.length > 0 && !sanitizePreview ? (
          <div className="mt-3 space-y-1.5" data-testid="edge-selectable-claims-list">
            <div className="flex items-center justify-between gap-2 text-11 text-muted-foreground">
              <span>{isZh ? "勾选需蒸馏晋升的个人结论（未勾选时默认预览最新 5 条）：" : "Select personal claims to scrub & promote (defaults to latest 5):"}</span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  data-testid="edge-select-all-claims-btn"
                  onClick={() => setSelectedIds(personal.claims.slice(0, 8).map((c) => c.id))}
                  className="text-11 text-primary transition-colors duration-fast hover:underline"
                >
                  {isZh ? "全选本页" : "Select All"}
                </button>
                {selectedIds.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="text-11 text-muted-foreground transition-colors duration-fast hover:text-foreground hover:underline"
                  >
                    {isZh ? "清空选择" : "Clear"}
                  </button>
                ) : null}
              </div>
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
              {personal.claims.slice(0, 8).map((c) => {
                const checked = selectedIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className="flex cursor-pointer items-start gap-2 rounded-md border border-border-subtle bg-muted/15 px-2.5 py-1.5 text-12 transition-colors duration-fast hover:bg-muted/30"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      data-testid={`edge-claim-checkbox-${c.id}`}
                      onChange={(e) => {
                        const next = e.currentTarget.checked
                          ? [...selectedIds, c.id]
                          : selectedIds.filter((id) => id !== c.id);
                        setSelectedIds(next);
                      }}
                      className="mt-0.5 rounded border-border"
                    />
                    <span className="line-clamp-2 flex-1 text-foreground">{c.statement}</span>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-10 text-muted-foreground">
                      {claimKindLabel(c.kind, locale)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}

        {sanitizePreview ? (
          <div className="mt-3 space-y-3 rounded-card border border-border bg-muted/20 p-3" data-testid="edge-sanitize-preview-card">
            <div className="flex flex-wrap items-center justify-between gap-2 text-12">
              <span className="font-medium text-foreground">
                {isZh
                  ? `待晋升 ${sanitizePreview.totalClaims} 条结论 · 自动脱敏 ${sanitizePreview.totalRedactions} 处敏感信息 · 原始文件上传 0 字节`
                  : `${sanitizePreview.totalClaims} claims · ${sanitizePreview.totalRedactions} PII redactions · 0 raw file bytes`}
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" size="xs" variant="ghost" onClick={() => setSanitizePreview(null)}>
                  {isZh ? "取消" : "Cancel"}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="primary"
                  disabled={busyAction !== null}
                  data-testid="edge-confirm-promote-btn"
                  onClick={() => void handleConfirmPromoteOrg()}
                  className="gap-1"
                >
                  <UploadCloud aria-hidden className="h-3 w-3" />
                  <span>{isZh ? "确认脱敏晋升至组织大脑" : "Confirm Distilled Promotion"}</span>
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              {sanitizePreview.items.map((it) => (
                <div key={it.claimId} className="rounded-md border border-border-subtle bg-card p-2.5 text-12">
                  <p className="text-foreground">{it.sanitizedStatement}</p>
                  <p className="mt-1 text-10 text-muted-foreground">
                    {it.sourceLabel}
                    {it.redactionCount > 0
                      ? ` · ${isZh ? `已抹除 ${it.redactionCount} 处 (${it.redactionKinds.join(", ")})` : `Redacted ${it.redactionCount}`}`
                      : ` · ${isZh ? "未检出敏感字段" : "Clean"}`}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
