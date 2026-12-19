"use client";
import Link from "next/link";
import { ManagementContext } from "@/components/admin/management-context";
import { useI18n } from "@/lib/i18n/provider";
import { FeedbackTagsInput, commitFeedbackTags } from "@/components/feedback/feedback-tags";
import { feedbackLoop } from "@repo/contracts";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import * as React from "react";
import { Plus, X, Trash2, MessageSquare, Paperclip, Send, ShieldAlert, PlugZap, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RESOURCE_PAGE_CLASS, ResourcePageHeader } from "@/components/ui/resource-card";
import { Input } from "@/components/ui/input";
import { AdminModal } from "@/components/admin/panel";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { UiState } from "@/lib/ui-state";
import { ApiError } from "@/lib/api-client";
import { describeFailure } from "@/lib/design-failure";
import { humanTime } from "@/lib/human-time";
import {
  FEEDBACK_ATTACHMENT_LABEL,
  FEEDBACK_KINDS,
  deleteFeedbackDraft,
  listMyFeedbackDrafts,
  submitFeedbackDraft,
  updateFeedbackDraft,
  type FeedbackDraft,
  type FeedbackKind,
} from "@/lib/live-feedback";
import { FeedbackStructuredView } from "@/components/feedback/feedback-structured";
import { useDialogFocus } from "./use-dialog-focus";

/**
 * UC-17.8 B1 —— 反馈草稿屏（真栈：`feedback-loop` 契约的六条 `*FeedbackDraft*` 操作）。
 *
 * ## 三态是数据驱动的，不是 `state` prop 驱动的
 *
 * `state` prop 只给取材页/七态矩阵强制展示 loading / denied / dep-failed 用；`default` 下
 * 屏自己 `listMyFeedbackDrafts()`：读取中 ⇒ `loading`、失败 ⇒ `dep-failed`（说清「草稿没有丢」，
 * 可重试）、空 ⇒ `empty`——三者是三种不同的事实，不许把失败画成空态。
 *
 * ## 「继续完善」浮层里**没有一句是前端造的 AI 文案**
 *
 * 发送 = `updateFeedbackDraft({ appendChat: { role: "user", kind: "message", text } })`，
 * 然后用服务端回的**整条** `draft.chat` 重渲染。首次澄清问题与回执都由服务端追加
 * （契约 `refineSeeded`），前端不再本地 seed——原型期那份 `REFINE_SEED`/`REFINE_ACK` 已删。
 * UC-17.8 B5.1：AI 记录带 `source`（`designAiCollab.AiReplySource`）——`fallback` 时在气泡里
 * 挂一个「固定回执」小标识，布局不变；文案仍全部来自服务端。
 *
 * ## `DRAFT_EMPTY` 要翻成可行动的话
 *
 * 空正文的草稿在提交口被拒（契约 `submitFeedbackDraft.err`）。屏上要说的是「先写点正文」并给
 * 一个能点的「去编辑」，不是把 reasonCode 原样丢给用户。
 */

const DETAIL_MAX = feedbackLoop.operations.updateFeedbackDraft.in.shape.detail.unwrap().maxLength!;

type ListState =
  | { kind: "loading" }
  | { kind: "ready"; items: readonly FeedbackDraft[] }
  | { kind: "failed"; reason: string };

/**
 * 迭代 33：这三处（工作台首页 / 草稿列表 / 收件箱）原来各抄了一份
 * 「reasonCode 取不到就拼 HTTP 状态、再不行 String(err)」。迭代 27 只把详情页那一份
 * 换成了人话表，而这三屏恰恰是用户**第一眼**看到的地方。同一事实不得声明在两处：
 * 统一走 `lib/design-failure.ts`，并由 `lint-user-facing-error-text` 机械挡住回潮。
 */

function isDraftEmpty(err: unknown): boolean {
  return err instanceof ApiError && err.reasonCode === "DRAFT_EMPTY";
}

export function DesignLoopDraftsScreen({
  state = "default",
  onNewDraft,
  onDraftRemoved,
  onSubmitted,
}: {
  state?: UiState;
  onNewDraft?: () => void;
  onDraftRemoved?: () => void;
  /** 草稿提交成收件箱条目之后——参数是**反馈** id（不再是草稿 id）。 */
  onSubmitted?: (feedbackId: string) => void;
}) {
  const managed = React.useContext(ManagementContext);
  const { t, locale } = useI18n();
  const [attachmentsOnly, setAttachmentsOnly] = React.useState(false);
  const [order, setOrder] = React.useState("newest");
  const [query, setQuery] = React.useState("");
  const [kind, setKind] = React.useState("");
  const [pending, setPending] = React.useState<FeedbackDraft | null>(null);
  const [list, setList] = React.useState<ListState>({ kind: "loading" });
  const [editId, setEditId] = React.useState<string | null>(null);
  const [refineId, setRefineId] = React.useState<string | null>(null);
  /** 提交/删除失败——按草稿记，不是全局一条：用户要知道**哪一条**没成功。 */
  const [actionError, setActionError] = React.useState<{ draftId: string; empty: boolean; reason: string } | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  /**
   * 迭代 34：**删草稿之前先问一句**。
   *
   * 草稿是用户手里**唯一**的那一份（没有回收站、没有撤销，契约里也没有 `restoreFeedbackDraft` 这样的恢复操作），
   * 而删除入口有两个：卡片右下角那个垃圾桶图标（挨着「直接提交」，4px 间距），
   * 以及编辑抽屉底部的「删除草稿」。两个都是点一下就没。
   * 确认只做一层：谁点的都落到这同一个确认，不在两处各写一遍。
   */
  const [confirmDelete, setConfirmDelete] = React.useState<string | null>(null);
  const deleteTrigger = React.useRef<HTMLButtonElement | null>(null);

  const load = React.useCallback(async () => {
    setList({ kind: "loading" });
    try {
      setList({ kind: "ready", items: await listMyFeedbackDrafts() });
    } catch (err) {
      setList({ kind: "failed", reason: describeFailure(err) });
    }
  }, []);

  React.useEffect(() => {
    if (state !== "default") return;
    void load();
  }, [load, state]);

  const replaceDraft = (next: FeedbackDraft) =>
    setList((prev) => (prev.kind === "ready" ? { kind: "ready", items: prev.items.map((d) => (d.id === next.id ? next : d)) } : prev));
  const removeDraft = (id: string) => {
    setList((prev) => (prev.kind === "ready" ? { kind: "ready", items: prev.items.filter((d) => d.id !== id) } : prev));
    onDraftRemoved?.();
  };

  const submit = async (draftId: string) => {
    setBusyId(draftId);
    setActionError(null);
    try {
      const out = await submitFeedbackDraft(draftId);
      removeDraft(draftId);
      setRefineId(null);
      setEditId(null);
      onSubmitted?.(out.feedbackId);
    } catch (err) {
      setActionError({ draftId, empty: isDraftEmpty(err), reason: describeFailure(err) });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (draftId: string) => {
    setBusyId(draftId);
    setActionError(null);
    try {
      await deleteFeedbackDraft(draftId);
      removeDraft(draftId);
      if (editId === draftId) setEditId(null);
      if (refineId === draftId) setRefineId(null);
    } catch (err) {
      setActionError({ draftId, empty: false, reason: describeFailure(err) });
    } finally {
      setConfirmDelete(null);
      setBusyId(null);
    }
  };

  if (state === "loading" || (state === "default" && list.kind === "loading")) {
    return (
      <div className="flex flex-col gap-2 p-6" data-testid="loading">
        {[0, 1, 2].map((n) => (
          <div key={n} className="h-20 animate-pulse rounded-card bg-muted" />
        ))}
      </div>
    );
  }
  if (state === "denied") {
    return (
      <div className="flex flex-col items-center gap-2 p-16 text-center" data-testid="denied">
        <ShieldAlert aria-hidden className="h-8 w-8 text-muted-foreground" />
        <p className="text-14 font-medium">反馈管理仅本人与运营可见</p>
        <p className="max-w-sm text-12 text-muted-foreground">草稿是你私有的中间态，别人看不到。登录后即可管理自己的草稿。</p>
      </div>
    );
  }
  if (state === "dep-failed" || (state === "default" && list.kind === "failed")) {
    const reason = state === "default" && list.kind === "failed" ? list.reason : null;
    return (
      <div className="flex flex-col items-center gap-2 p-16 text-center" data-testid="dep-failed">
        <PlugZap aria-hidden className="h-8 w-8 text-muted-foreground" />
        <p className="text-14 font-medium">草稿列表暂时读不到</p>
        <p className="max-w-sm text-12 text-muted-foreground">
          你的草稿没有丢，只是这次没取到{reason !== null ? `（${reason}）` : ""}。稍后重试。
        </p>
        <Button size="sm" variant="outline" className="mt-1" onClick={() => void load()} data-testid="drafts-retry">重试</Button>
      </div>
    );
  }

  const drafts: readonly FeedbackDraft[] = state === "default" && list.kind === "ready" ? list.items : [];
  const deleting = drafts.find(d => d.id === confirmDelete);
  const clearFilters = () => { setQuery(""); setKind(""); setAttachmentsOnly(false); };
  const needle = query.normalize("NFKC").trim().toLowerCase();
  const filtered = drafts.filter(d => (!kind || d.kind === kind) &&
    (!attachmentsOnly || d.attachments.length > 0) &&
    (!needle || [d.title, d.detail, ...(d.tags ?? [])].some(text => text?.normalize("NFKC").toLowerCase().includes(needle))));
  filtered.sort((a, b) => {
    if (order === "title") return (a.title || a.detail).localeCompare(b.title || b.detail, locale, { numeric: true });
    const diff = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
    return order === "oldest" ? diff : -diff;
  });
  const editing = drafts.find((d) => d.id === editId) ?? null;
  const refining = drafts.find((d) => d.id === refineId) ?? null;

  return (
    <div className={cn(managed ? "mx-auto w-full max-w-screen-2xl px-4 py-5 sm:px-6 lg:px-9 lg:py-8" : RESOURCE_PAGE_CLASS, "flex min-h-full flex-col gap-4")} data-testid="design-loop-drafts">
      <ResourcePageHeader title={t("englishCleanup.drafts")} description={t("englishCleanup.draftsIntro")} action={
        <div className="flex flex-wrap items-center gap-2">
          {managed && <Link className="rounded-control border px-3 py-2 text-13 transition-colors duration-fast hover:bg-muted" href="/platform-admin/inbox">
            {t("adminNavigation.item.inbox")}
          </Link>}
          <Button variant="primary" onClick={onNewDraft} disabled={busyId !== null} data-testid="drafts-new">
          <Plus aria-hidden className="size-4" />{t("englishCleanup.newDraft")}
          </Button>
        </div>
      } />

      {drafts.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Input type="search" data-testid="drafts-search" className="h-9 w-full sm:max-w-sm"
            value={query} placeholder={t("adminNavigation.draftSearch")} aria-label={t("adminNavigation.draftSearch")}
            onChange={e => setQuery(e.target.value)} />
          <select value={kind} onChange={e => setKind(e.target.value)} className="h-9 rounded-control border bg-card px-3 text-13"
            aria-label={t("adminNavigation.draftKind")} data-testid="drafts-filter">
            <option value="">{t("adminNavigation.draftKind")}</option>
            {FEEDBACK_KINDS.map(value => <option key={value} value={value}>
              {t(value === "缺陷" ? "feedbackOverlay.kind.bug" : "feedbackOverlay.kind.request")}
            </option>)}
          </select>
          <select value={order} onChange={e => setOrder(e.target.value)} className="h-9 max-w-full rounded-control border bg-card px-3 text-13"
            aria-label={t("adminNavigation.draftOrder")} data-testid="drafts-order">
            <option value="newest">{t("adminNavigation.draftNewest")}</option>
            <option value="oldest">{t("adminNavigation.draftOldest")}</option>
            <option value="title">{t("adminNavigation.draftByTitle")}</option>
          </select>
          <label className="flex min-h-9 items-center gap-2 text-13">
            <input type="checkbox" data-testid="drafts-attachments" checked={attachmentsOnly} onChange={e => setAttachmentsOnly(e.target.checked)} />
            {t("adminNavigation.draftWithAttachments")}
          </label>
          {(query || kind || attachmentsOnly) && filtered.length > 0 &&
            <Button size="sm" variant="ghost" onClick={clearFilters}>{t("adminNavigation.clear")}</Button>}
          <span className="ml-auto text-13 text-muted-foreground" role="status">{t("adminNavigation.draftCount", { count: filtered.length })}</span>
        </div>
      )}
      {pending && (
        <AdminModal title={t("adminNavigation.submitTitle")} testid="drafts-submit-confirm" onClose={() => setPending(null)}
          subtitle={t("adminNavigation.submitHint")}
          footer={<>
            <Button variant="outline" onClick={() => setPending(null)}>{t("aiCatalog.cancel")}</Button>
            <Button variant="primary" disabled={busyId !== null} onClick={() => { setPending(null); setRefineId(null); void submit(pending.id); }}>{t("adminNavigation.confirm")}</Button>
          </>}>
          <p className="line-clamp-3 break-words">{pending.title || pending.detail}</p>
        </AdminModal>
      )}
      {actionError !== null && actionError.draftId !== editId && (
        <div
          className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-card border border-destructive/40 bg-destructive/5 px-3 py-2 text-12"
          role="alert"
          data-testid={actionError.empty ? "drafts-submit-empty" : "drafts-action-error"}
        >
          {actionError.empty ? (
            <>
              <span>这条草稿的正文还是空的，收件箱不收空反馈——先写一句发生了什么，再提交。</span>
              <Button size="xs" variant="outline" onClick={() => { setActionError(null); setEditId(actionError.draftId); }} data-testid="drafts-submit-empty-edit">
                去写正文
              </Button>
            </>
          ) : (
            <span>没能完成这次操作（{actionError.reason}）。草稿没有被改动，可以再试一次。</span>
          )}
          <button type="button" className="ml-auto rounded-control p-0.5 text-muted-foreground transition-colors duration-fast hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="关闭提示" onClick={() => setActionError(null)}>
            <X aria-hidden className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {deleting && (
        <AdminModal title={t("adminNavigation.draftRemove")} subtitle={t("adminNavigation.draftRemoveHint")}
          testid="drafts-delete-confirm" returnFocusRef={deleteTrigger}
          onClose={() => { if (!busyId) setConfirmDelete(null); }}
          footer={<>
            <Button variant="outline" disabled={busyId !== null} onClick={() => setConfirmDelete(null)} data-testid="drafts-delete-confirm-no">
              {t("aiCatalog.cancel")}
            </Button>
            <Button variant="outline" className="text-destructive" disabled={busyId !== null}
              onClick={() => void remove(deleting.id)} data-testid="drafts-delete-confirm-yes">
              {busyId === deleting.id && <Loader2 aria-hidden className="h-3 w-3 animate-spin" />}
              {t("adminNavigation.draftDelete")}
            </Button>
          </>}>
          <p className="line-clamp-3 break-words">{deleting.title || deleting.detail || t("adminNavigation.draftUntitled")}</p>
        </AdminModal>
      )}

      {drafts.length === 0 ? (
        <div className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border px-4 py-6 text-center" data-testid="empty">
          <p className="text-14 font-medium">{t("englishCleanup.noDrafts")}</p>
        </div>
      ) : !filtered.length ? (
        <div className="grid min-h-48 place-content-center justify-items-center gap-3 rounded-card border text-14">
          {t("adminNavigation.draftEmpty")}
          <Button variant="outline" onClick={clearFilters}>{t("adminNavigation.clear")}</Button>
        </div>
      ) : (
        <ul className="divide-y rounded-card border" data-testid="drafts-list">
          {filtered.map((draft) => (
            <DraftCard
              key={draft.id}
              draft={draft}
              busy={busyId === draft.id}
              locked={busyId !== null}
              onEdit={() => { setActionError(null); setEditId(draft.id); }}
              onRefine={() => setRefineId(draft.id)}
              onDelete={target => { deleteTrigger.current = target; setConfirmDelete(draft.id); }}
              onSubmit={() => managed ? setPending(draft) : void submit(draft.id)}
            />
          ))}
        </ul>
      )}

      {editing !== null && (
        <EditDrawer
          key={editing.id}
          draft={editing}
          confirming={deleting?.id === editing.id}
          deleteError={actionError?.draftId === editing.id ? actionError.reason : null}
          clearDeleteError={() => setActionError(null)}
          onClose={() => { setActionError(null); setEditId(null); }}
          onSaved={replaceDraft}
          onDelete={target => { deleteTrigger.current = target; setActionError(null); setConfirmDelete(editing.id); }}
          onRefine={() => { setActionError(null); setEditId(null); setRefineId(editing.id); }}
        />
      )}

      {refining !== null && !pending && (
        <RefineOverlay
          draft={refining}
          busy={busyId === refining.id}
          onClose={() => setRefineId(null)}
          onSubmit={() => {
            if (!managed) { void submit(refining.id); return; }
            setPending(refining);
          }}
          onUpdated={replaceDraft}
        />
      )}
    </div>
  );
}

function DraftCard({
  draft, busy, locked, onEdit, onRefine, onDelete, onSubmit,
}: {
  draft: FeedbackDraft;
  busy: boolean;
  locked: boolean;
  onEdit: () => void;
  onRefine: () => void;
  onDelete: (target: HTMLButtonElement) => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  const title = draft.title?.trim() || t("adminNavigation.draftUntitled");
  const Icon = draft.attachments.length > 0 ? Paperclip : MessageSquare;
  return (
    <li
      data-testid={`draft-card-${draft.id}`}
      className="flex flex-col items-stretch gap-3 p-4 transition-colors duration-fast hover:bg-muted/40 lg:flex-row lg:items-center"
    >
      <button type="button" disabled={locked} onClick={onEdit} className="flex min-w-0 flex-1 items-start gap-3 text-left" data-testid={`draft-open-${draft.id}`}>
        <span aria-hidden className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-control bg-panel text-muted-foreground">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="rounded-control border border-border px-1.5 py-0.5 text-10 text-muted-foreground">{t(draft.kind === "缺陷" ? "feedbackOverlay.kind.bug" : "feedbackOverlay.kind.request")}</span>
            <span className="truncate text-14 font-medium" title={title}>{title}</span>
          </div>
          <p className="mt-1 line-clamp-2 break-words text-13 text-muted-foreground">{draft.detail}</p>
          <p className="mt-2 text-12 text-muted-foreground">
            {/*
              * 迭代 34：原来是 `toLocaleDateString("zh-CN")`——**连时分都没有**，
              * 今天刚改的和上周改的在屏上长得一样，而草稿列表最需要的就是"哪条是我刚写的"。
              * 时间格式走 `lib/human-time` 这一份（版本历史 / 分享弹窗 / 访客页 / 对话气泡同源），
              * 这是第四处收敛进来的副本。
              */}
            <time dateTime={draft.updatedAt} title={new Date(draft.updatedAt).toLocaleString()}>{t("adminNavigation.draftUpdated", { time: humanTime(draft.updatedAt) })}</time>
            {draft.chat.length > 0 && "　" + t("adminNavigation.draftRounds", { count: Math.ceil(draft.chat.length / 2) })}
            {draft.attachments.length > 0 && "　" + t("adminNavigation.draftFiles", { count: draft.attachments.length })}
          </p>
        </div>
      </button>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        <Button variant="ai" size="xs" onClick={onRefine} disabled={locked} data-testid={`draft-refine-${draft.id}`}>{t("adminNavigation.draftRefine")}</Button>
        <div className="flex gap-1">
          {/*
            * 迭代 34：「直接提交」此前不说提交之后会发生什么。页头写着「草稿只有你自己看得到」，
            * 那么提交恰恰是**把它从"只有你看得到"变成别人看得到**的那一步——这件事得在按下之前说。
            */}
          <Button variant="outline" size="xs" onClick={onSubmit} disabled={locked} title={t("adminNavigation.draftActionHint")} data-testid={`draft-submit-${draft.id}`}>
            {busy && <Loader2 aria-hidden className="h-3 w-3 animate-spin" />}
            {t("adminNavigation.draftSubmit")}
          </Button>
          <Button variant="ghost" size="icon" className="size-9 text-destructive" onClick={event => onDelete(event.currentTarget)} disabled={locked} aria-label={t("adminNavigation.draftDelete") + " · " + title} data-testid={`draft-delete-${draft.id}`}>
            <Trash2 aria-hidden className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </li>
  );
}

function EditDrawer({
  draft, confirming, deleteError, clearDeleteError, onClose, onSaved, onDelete, onRefine,
}: {
  draft: FeedbackDraft;
  confirming: boolean;
  deleteError: string | null;
  clearDeleteError: () => void;
  onClose: () => void;
  onSaved: (draft: FeedbackDraft) => void;
  onDelete: (target: HTMLButtonElement) => void;
  onRefine: () => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = React.useState<FeedbackKind>(draft.kind);
  const [detail, setDetail] = React.useState(draft.detail);
  const [tags, setTags] = React.useState<readonly string[]>(draft.tags ?? []);
  const [tagDraft, setTagDraft] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  /**
   * 迭代 34：**关掉抽屉就把改动丢了，而且一个字都不说。**
   *
   * 点遮罩、按 Esc、点右上角 ×——三条路都是直接 `onClose()`，用户刚写的一段正文瞬间消失。
   * 草稿本来就是"写一半的想法"，写一半正是它的常态；这一屏最不该做的事就是悄悄扔掉它。
   *
   * 修法不是弹二次确认打断他，而是**先替他存下来**：关闭时若有未保存改动就跑一次 `save()`，
   * 存成功才关。存失败则留在原地并把原因显示出来（`error` 那条已有的提示），不假装存好了。
   */
  const savingRef = React.useRef(false);
  const bodyRef = React.useRef<HTMLTextAreaElement>(null);
  const opener = React.useRef<HTMLElement | null>(null);
  const openingConfirmation = React.useRef(false);
  const tooLong = detail.length > DETAIL_MAX;
  const nextTags = React.useMemo(() => {
    try { return commitFeedbackTags(tags, tagDraft); }
    catch { return null; }
  }, [tags, tagDraft]);
  const tagsChanged = JSON.stringify(nextTags) !== JSON.stringify(draft.tags ?? []);
  const dirty = kind !== draft.kind || detail !== draft.detail || tagsChanged;
  const invalid = tooLong || !nextTags;
  function clearError() {
    setError(null);
    if (deleteError !== null) clearDeleteError();
  }

  /** 只发**改了**的字段（契约四个都 optional）；什么都没改就不打空请求，直接算保存成功。 */
  const save = async (): Promise<boolean> => {
    if (savingRef.current || confirming) return false;
    if (tooLong) { bodyRef.current?.focus(); return false; }
    if (!nextTags) return false;
    const patch: { kind?: FeedbackKind; detail?: string; tags?: string[] } = {};
    if (tagsChanged) patch.tags = nextTags;
    if (kind !== draft.kind) patch.kind = kind;
    if (detail !== draft.detail) patch.detail = detail;
    if (Object.keys(patch).length === 0) return true;
    savingRef.current = true;
    setSaving(true);
    clearError();
    try {
      const saved = await updateFeedbackDraft(draft.id, patch);
      setTags(saved.tags ?? []);
      setTagDraft("");
      setDetail(saved.detail);
      setKind(saved.kind);
      onSaved(saved);
      return true;
    } catch (err) {
      setError(describeFailure(err));
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const requestClose = () => {
    if (savingRef.current || openingConfirmation.current) return;
    if (!dirty) { onClose(); return; }
    void save().then((ok) => { if (ok) onClose(); });
  };

  // Keep the edits in React, but never leave two focus traps or Escape handlers mounted.
  if (confirming) return null;
  return (
    <Dialog open onOpenChange={open => { if (!open) requestClose(); }}>
      <DialogContent hideClose aria-describedby={undefined} aria-busy={saving}
        onOpenAutoFocus={event => {
          event.preventDefault();
          if (!openingConfirmation.current && document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
          openingConfirmation.current = false;
          bodyRef.current?.focus();
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (!openingConfirmation.current && opener.current?.isConnected) opener.current.focus();
        }}
        data-testid="draft-edit-drawer"
        className="bottom-0 left-auto right-0 top-[54px] max-h-none w-[26rem] max-w-full translate-x-0 translate-y-0 gap-0 rounded-none border-y-0 border-r-0 bg-card p-0"
      >
        <header className="flex items-center justify-between border-b border-border p-4">
          <DialogTitle className="text-14 font-semibold">{t("adminNavigation.draftEdit")}</DialogTitle>
          <Button variant="ghost" size="icon" disabled={saving} onClick={requestClose} aria-label={t("common.close")} data-testid="draft-edit-close">
            <X aria-hidden className="h-4 w-4" />
          </Button>
        </header>
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="flex flex-col gap-1">
            <span className="text-11 font-medium text-muted-foreground">{t("adminNavigation.draftType")}</span>
            <Select options={FEEDBACK_KINDS.map(value => ({ value, label: t(value === "缺陷" ? "feedbackOverlay.kind.bug" : "feedbackOverlay.kind.request") }))}
              value={kind} aria-label={t("adminNavigation.draftType")} disabled={saving}
              onValueChange={(v) => { setKind(v as FeedbackKind); clearError(); }} data-testid="draft-edit-type" />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="draft-edit-body" className="text-11 font-medium text-muted-foreground">{t("adminNavigation.draftBody")}</label>
            <Textarea id="draft-edit-body" ref={bodyRef} value={detail} readOnly={saving} aria-invalid={tooLong}
              aria-describedby={tooLong ? "draft-edit-length draft-edit-limit" : "draft-edit-length"}
              onChange={(e) => { setDetail(e.target.value); clearError(); }} rows={8} data-testid="draft-edit-body" />
            <span id="draft-edit-length" className="text-right text-11 tabular-nums text-muted-foreground">{detail.length}/{DETAIL_MAX}</span>
            {tooLong && <p id="draft-edit-limit" role="alert" className="text-11 text-destructive">
              {t("adminNavigation.draftTooLong", { count: detail.length - DETAIL_MAX })}
            </p>}
          </div>
          <FeedbackTagsInput tags={tags} onChange={next => { setTags(next); clearError(); }} draft={tagDraft}
            onDraftChange={next => { setTagDraft(next); clearError(); }} disabled={saving} />
          {deleteError !== null && <p role="alert" className="text-11 text-destructive" data-testid="drafts-action-error">
            {t("adminNavigation.draftDeleteFailed", { reason: deleteError })}
          </p>}
          {draft.structured !== null && (
            <div className="flex flex-col gap-1">
              <span className="text-11 font-medium text-muted-foreground">结构化字段</span>
              <FeedbackStructuredView kind={draft.kind} structured={draft.structured} testid={`draft-edit-structured-${draft.id}`} />
            </div>
          )}
          {draft.attachments.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-11 font-medium text-muted-foreground">附件</span>
              <ul className="flex flex-col gap-1">
                {draft.attachments.map((a) => (
                  <li key={a.id} className="flex items-center gap-1.5 rounded-control bg-panel px-2 py-1 text-11 text-muted-foreground">
                    <Paperclip aria-hidden className="h-3 w-3" />
                    {/* 迭代 34：契约里没有 `attachmentFileName`，屏上唯一能说明"这是什么"的就是类型——那就别写 MIME。 */}
                    {FEEDBACK_ATTACHMENT_LABEL[a.mime]}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {dirty && !invalid && (
            <p className="text-10 text-muted-foreground" data-testid="draft-edit-dirty">
              {t("adminNavigation.draftAutosave")}
            </p>
          )}
          {error !== null && (
            <p role="alert" className="text-11 text-destructive" data-testid="draft-edit-error">{t("adminNavigation.draftSaveFailed", { reason: error })}</p>
          )}
        </div>
        <footer className="flex items-center justify-between border-t border-border p-4">
          <Button variant="ghost" size="sm" className="text-destructive" disabled={saving}
            onClick={event => { openingConfirmation.current = true; onDelete(event.currentTarget); }} data-testid="draft-edit-delete">
            <Trash2 aria-hidden className="h-3.5 w-3.5" /> {t("adminNavigation.draftDelete")}
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={saving || invalid || !dirty} onClick={() => void save()} data-testid="draft-edit-save">
              {saving && <Loader2 aria-hidden className="h-3 w-3 animate-spin" />}
              {t("common.save")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={saving || invalid}
              onClick={() => void save().then((ok) => { if (ok) onRefine(); })}
              data-testid="draft-edit-refine"
            >
              {t("adminNavigation.draftRefine")}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function RefineOverlay({
  draft, busy, onClose, onSubmit, onUpdated,
}: {
  draft: FeedbackDraft;
  busy: boolean;
  onClose: () => void;
  onSubmit: () => void;
  onUpdated: (draft: FeedbackDraft) => void;
}) {
  const [text, setText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [sendError, setSendError] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  /** B6.5：焦点进浮层 / Esc 关闭 / 关闭后焦点回到触发按钮（见 `use-dialog-focus.ts`）。 */
  const panelRef = React.useRef<HTMLDivElement>(null);
  useDialogFocus(panelRef, onClose);

  React.useEffect(() => {
    const node = scrollRef.current;
    // jsdom 没有 `scrollTo`；滚到底只是便利，不是功能。
    if (node && typeof node.scrollTo === "function") node.scrollTo({ top: node.scrollHeight });
  }, [draft.chat.length]);

  const send = async () => {
    const trimmed = text.trim();
    if (trimmed === "" || sending || busy) return;
    setSending(true);
    setSendError(null);
    try {
      onUpdated(await updateFeedbackDraft(draft.id, { appendChat: { role: "user", kind: "message", text: trimmed } }));
      setText("");
    } catch (err) {
      // 发失败：这句话还留在输入框里，不清空。
      setSendError(describeFailure(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" data-testid="draft-refine-overlay">
      <div className="absolute inset-0 bg-inverse/40" onClick={onClose} aria-hidden />
      {/* B6.5（U8）：md 以下左右两栏改为上下堆叠——375 下 2/5 宽的原文栏只剩 ~130px，结构化字段的
          dd 被压到 0 宽（实测被三档溢出断言抓到）。原文栏限高 38% 自身滚动，对话栏占剩余高度。 */}
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="继续完善草稿"
        className="relative flex h-[min(680px,88vh)] w-full max-w-4xl flex-col overflow-hidden rounded-card border border-border bg-card shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:flex-row"
      >
        {/* 左：草稿原文 */}
        <div className="flex max-h-[38%] shrink-0 flex-col gap-3 overflow-y-auto border-b border-border bg-panel p-4 md:max-h-none md:w-2/5 md:border-b-0 md:border-r">
          <div className="flex items-center gap-1.5">
            <span className="rounded-control border border-border px-1.5 py-0.5 text-10 text-muted-foreground">{draft.kind}</span>
            <h3 className="text-14 font-semibold">{draft.title ?? "（未命名草稿）"}</h3>
          </div>
          <p className="whitespace-pre-wrap text-12 text-card-foreground">{draft.detail}</p>
          {draft.structured !== null && (
            <FeedbackStructuredView kind={draft.kind} structured={draft.structured} testid={`draft-refine-structured-${draft.id}`} compact />
          )}
          {draft.attachments.length > 0 && (
            <p className="text-11 text-muted-foreground">附件 {draft.attachments.length} 个</p>
          )}
        </div>
        {/* 右：设计协作对话——每一句都是服务端 `draft.chat` 里的，前端不造 AI 文案 */}
        <div className="flex min-h-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-border p-3">
            <h4 className="text-13 font-medium">设计协作</h4>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭" data-testid="draft-refine-close">
              <X aria-hidden className="h-4 w-4" />
            </Button>
          </header>
          <div ref={scrollRef} className="flex flex-1 flex-col gap-2 overflow-y-auto p-3" data-testid="draft-refine-chat">
            {draft.chat.length === 0 && (
              <p className="text-11 text-muted-foreground" data-testid="draft-refine-chat-empty">
                还没有对话。说说这条反馈的边界、优先级、影响范围，AI 会先问你一个澄清问题。
              </p>
            )}
            {draft.chat.map((turn, i) => (
              <div
                key={`${turn.at}-${i}`}
                data-testid={`draft-refine-turn-${turn.role}-${turn.kind}`}
                className={cn(
                  "max-w-[85%] rounded-card px-2.5 py-1.5 text-12",
                  turn.role === "user" ? "self-end bg-primary text-primary-foreground" : "self-start bg-panel text-card-foreground",
                  turn.kind === "edit" && "italic opacity-80",
                )}
              >
                {turn.kind === "edit" ? `（改了正文）${turn.text}` : turn.text}
                {/* B5.1：模型不可用时服务端退回固定回执并标 source=fallback——如实显示，不装成模型说的 */}
                {turn.role === "ai" && turn.source === "fallback" && (
                  <span className="ml-1.5 rounded-control border border-border px-1 text-10 text-muted-foreground" data-testid="draft-refine-turn-fallback">
                    固定回执
                  </span>
                )}
              </div>
            ))}
          </div>
          {sendError !== null && (
            <p className="px-3 text-11 text-destructive" data-testid="draft-refine-send-error">没能发出去（{sendError}）。这句话还在输入框里。</p>
          )}
          <div className="flex items-end gap-2 border-t border-border p-3">
            <Textarea
              value={text}
              readOnly={sending || busy}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              placeholder="补充边界、优先级、影响范围…"
              data-testid="draft-refine-input"
              className="flex-1"
            />
            <Button
              variant="outline"
              size="icon"
              disabled={text.trim() === "" || sending || busy}
              onClick={() => void send()}
              aria-label="发送"
              data-testid="draft-refine-send"
            >
              {sending ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Send aria-hidden className="h-4 w-4" />}
            </Button>
          </div>
          <div className="flex justify-end gap-2 border-t border-border p-3">
            <Button variant="ghost" size="sm" onClick={onClose}>先关闭</Button>
            <Button variant="primary" size="sm" disabled={busy || sending || text.trim() !== ""} onClick={onSubmit} data-testid="draft-refine-submit">
              {busy && <Loader2 aria-hidden className="h-3 w-3 animate-spin" />}
              {text.trim() && !sending ? "请先发送或清空补充内容" : "准备好，提交到收件箱"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
