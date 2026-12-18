"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import type { Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import Link from "next/link";
import { History, Lock, MessageSquare, Plus, Search } from "lucide-react";
import { apiRequest } from "@/lib/api-client";
import { KG_TODO_STATUS_LABEL_ZH, KgTodoStatus as KgTodoStatusEnum, type KgClaimKind, type KgTodoStatus } from "@repo/contracts/chat-knowledge-graph";
import { ClaimTimeBadges, formatClaimDate } from "@/components/chat/knowledge/claim-time-badges";
import { ClaimTriStateBadge } from "@/components/chat/knowledge/claim-tri-state-badge";
import { StateShell } from "@/components/state/state-shell";
import { ShareToProject } from "@/components/brain/share-to-project";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { forgetFromBrain, undoSupersedeFromBrain } from "@/lib/brain-memory-actions";
import {
  countByKind, earliestSaidAt, filterPersonalClaims, forgetPlan, originsByClaim, replacedByClaim,
  type PersonalClaimOrigin, type PersonalReplaced,
} from "@/lib/brain-view";
import { chatMemoryHref } from "@/lib/chat-memory-link";
import type { PersonalKnowledge } from "@/lib/knowledge-graph-api";
import { BRAIN_FORGET_STILL_LIVE_ZH, KG_RELOAD_ON_FAILURE, describeBrainActionFailure } from "@/lib/knowledge-graph-failure";
import { knowledgeGraphErrorCode, setTodoStatus } from "@/lib/knowledge-graph-api";
import { personalOriginLabel } from "@/lib/knowledge-graph-recall";
import { claimKindLabel, groupClaimsByKind, objectKindLabel } from "@/lib/knowledge-graph-view";

const KG_TODO_STATUS_LABEL_EN: Record<KgTodoStatus, string> = {
  open: "Open",
  done: "Done",
  dropped: "Dropped",
};

type Claim = PersonalKnowledge["claims"][number];
/** 正在进行 / 刚失败的那一个动作：忘掉某条，或撤销某条旧记忆的取代。 */
type Pending =
  | { readonly kind: "forget"; readonly claimId: string }
  | { readonly kind: "undo"; readonly oldClaimId: string }
  | { readonly kind: "todo"; readonly claimId: string };
interface ActionError { readonly claimId: string; readonly message: string }

/**
 * 我的长期记忆（个人空间）：按类型分组、可搜、每条带「来自你 {M/D} 的对话」并能点回出自的对话。
 * issue #4302（人类决定 2026-09-26）：被改口取代的旧记忆折叠在新的那条下面（「取代了：…」），被忘掉的不显示；
 * 每条可以「忘掉这条」，折叠的旧记忆可以「撤销取代」——两者都复用对话里的既有动作（lib/brain-memory-actions.ts）。
 * 动作一点就先在界面上生效（乐观），成功后静默重读；失败就放回原样，并在那一条下面说清原因。
 */
export function PersonalMemory({
  personal, origins, onShowSessions, onChanged,
}: {
  personal: PersonalKnowledge;
  origins: readonly PersonalClaimOrigin[];
  onShowSessions: () => void;
  /** 改过之后静默重读两份数据（use-brain-data 的 refresh），返回重读到的长期记忆 */
  onChanged: () => Promise<PersonalKnowledge>;
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = React.useState("");
  const [kind, setKind] = React.useState<KgClaimKind | null>(null);
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [error, setError] = React.useState<ActionError | null>(null);
  const [quickStatement, setQuickStatement] = React.useState("");
  const [quickKind, setQuickKind] = React.useState<KgClaimKind>("preference");
  const [quickAdding, setQuickAdding] = React.useState(false);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickStatement.trim();
    if (!trimmed || quickAdding) return;
    setQuickAdding(true);
    setError(null);
    try {
      await apiRequest("/knowledge-graph/personal/actions", {
        method: "POST",
        body: {
          basedOnRevision: personal.revision,
          action: {
            type: "createClaim",
            kind: quickKind,
            statement: trimmed,
            sourceKind: "chat_message",
            sourceRef: "brain-manual-note",
          },
        },
      });
      setQuickStatement("");
      await onChanged().catch(() => undefined);
    } catch (err) {
      setError({ claimId: "__quick_add__", message: describeBrainActionFailure(err) });
    } finally {
      setQuickAdding(false);
    }
  };
  const byClaim = React.useMemo(() => originsByClaim(origins), [origins]);
  const replaced = React.useMemo(() => replacedByClaim(personal.replaced), [personal.replaced]);
  // 乐观：正在忘掉的那条先不显示（失败再放回来）
  const claims = React.useMemo(
    () => personal.claims.filter((c) => !(pending?.kind === "forget" && pending.claimId === c.id)),
    [personal.claims, pending],
  );
  const kinds = React.useMemo(() => countByKind(claims), [claims]);
  const visible = React.useMemo(() => filterPersonalClaims(claims, query, kind), [claims, query, kind]);
  const objects = personal.objects.filter((o) => o.claimCount > 0);

  const run = async (
    next: Pending, anchorClaimId: string, act: (progress: (n: number) => void) => Promise<void>,
    /** 成功后按重读结果核对：返回一句话 ⇒ 动作没有真的生效，如实说在那一条下面 */
    check: (fresh: PersonalKnowledge) => string | null = () => null,
  ) => {
    if (pending !== null) return;
    setError(null);
    setPending(next);
    let progressed = 0;
    try {
      await act((n) => { progressed = n; });
      const fresh = await onChanged().catch(() => null);
      const notDone = fresh === null ? null : check(fresh);
      if (notDone !== null) setError({ claimId: anchorClaimId, message: notDone });
    } catch (e) {
      setError({ claimId: anchorClaimId, message: describeBrainActionFailure(e) });
      // 服务端已经和界面不一致（这一条变了 / 版本变了），或多个来源里已经做掉了几个 ⇒ 重读看真实结果
      const code = knowledgeGraphErrorCode(e);
      if (progressed > 0 || (code !== null && (KG_RELOAD_ON_FAILURE.has(code) || code === "KG_PROMPT_NOT_FOUND"))) {
        await onChanged().catch(() => undefined);
      }
    } finally {
      setPending(null);
    }
  };
  const forget = (c: Claim) => {
    const steps = forgetPlan(c, byClaim.get(c.id) ?? []);
    if (steps === null) return;
    void run(
      { kind: "forget", claimId: c.id }, c.id, (p) => forgetFromBrain(steps, p),
      (fresh) =>
        fresh.claims.some((x) => x.id === c.id)
          ? (locale === "en" ? "This memory is still active after refresh; please try again." : BRAIN_FORGET_STILL_LIVE_ZH)
          : null,
    );
  };
  // issue #4363（S6）：待办状态（只有所有者能改——长期记忆本来就只有本人看得到）；成功后重读，同一件待办在对话里那份一起变
  const setTodo = (c: Claim, status: KgTodoStatus) => {
    if (c.todoStatus === status) return;
    void run({ kind: "todo", claimId: c.id }, c.id, async () => { await setTodoStatus(c.id, status); });
  };
  const undoSupersede = (by: Claim, r: PersonalReplaced) => {
    if (r.undo === null) return;
    const undo = r.undo;
    void run({ kind: "undo", oldClaimId: r.replaces.claimId }, by.id, () => undoSupersedeFromBrain(undo));
  };

  return (
    <div className="flex flex-col gap-4" data-testid="brain-personal">
      <div className="flex items-start gap-2 rounded-lg border border-border bg-muted p-3" data-testid="brain-personal-notice">
        <Lock aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <p className="text-12 text-muted-foreground">
          {t("englishCleanup.memoryPrivacy")}
        </p>
      </div>

      <form
        onSubmit={handleQuickAdd}
        data-testid="brain-personal-quick-add"
        className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-card p-3 sm:flex-row sm:items-center"
      >
        <select
          aria-label={locale === "zh-CN" ? "记忆类型" : "Memory kind"}
          data-testid="brain-personal-quick-kind"
          value={quickKind}
          onChange={(e) => setQuickKind(e.target.value as KgClaimKind)}
          className="h-9 rounded-control border border-border bg-background px-2.5 text-12 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {(["preference", "goal", "decision", "fact", "todo"] as const).map((k) => (
            <option key={k} value={k}>
              {claimKindLabel(k, locale)}
            </option>
          ))}
        </select>
        <Input
          value={quickStatement}
          onChange={(e) => setQuickStatement(e.target.value)}
          maxLength={260}
          placeholder={
            locale === "zh-CN"
              ? "直接记录一条长期记忆（工作偏好 / 目标 / 决策 / 待办）…"
              : "Quick-add a personal memory (preference, goal, decision, or to-do)…"
          }
          aria-label={locale === "zh-CN" ? "快速记录长期记忆" : "Quick-add personal memory"}
          data-testid="brain-personal-quick-input"
          className="flex-1"
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={!quickStatement.trim() || quickAdding}
          data-testid="brain-personal-quick-submit"
          className="shrink-0 gap-1"
        >
          <Plus aria-hidden className="h-3.5 w-3.5" />
          <span>
            {quickAdding
              ? (locale === "zh-CN" ? "保存中…" : "Saving…")
              : (locale === "zh-CN" ? "记入大脑" : "Add Memory")}
          </span>
        </Button>
      </form>

      {/* 出错的那一条已经不在列表里了（例如在别处被忘掉）：原因说在列表上方 */}
      {error !== null && !claims.some((c) => c.id === error.claimId) ? (
        <p role="alert" className="text-11 text-destructive" data-testid="brain-action-error">{error.message}</p>
      ) : null}

      {claims.length === 0 ? (
        <div className="flex flex-col gap-2" data-testid="brain-personal-empty">
          <StateShell state="empty" emptyHint={t("englishCleanup.memoryEmpty")}>{null}</StateShell>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button asChild size="sm" variant="primary" data-testid="brain-personal-start-chat">
              <Link
                href={`/chat?prefill=${encodeURIComponent(
                  locale === "zh-CN"
                    ? "请记住我的工作偏好：我更喜欢结论先行、结构化的回复，并帮我记录今天最重要的三项工作目标。"
                    : "Please remember my work preference: I prefer concise, structured answers with conclusions first, and help me note my top three goals for today.",
                )}`}
              >
                {locale === "zh-CN" ? "在对话中记录第一条记忆" : "Record your first memory in Chat"}
              </Link>
            </Button>
            <Button size="sm" variant="outline" onClick={onShowSessions} data-testid="brain-personal-go-sessions">
              {t("englishCleanup.sessionMemories")}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("englishCleanup.memorySearch")}
                aria-label={t("englishCleanup.memorySearch")}
                className="pl-7"
                data-testid="brain-personal-search"
              />
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label={t("englishCleanup.filterKind")}>
              <KindChip active={kind === null} onClick={() => setKind(null)} testId="brain-kind-all">
                {locale === "zh-CN" ? `全部 ${claims.length}` : `All ${claims.length}`}
              </KindChip>
              {kinds.map((k) => (
                <KindChip key={k.kind} active={kind === k.kind} onClick={() => setKind(k.kind)} testId={`brain-kind-${k.kind}`}>
                  {claimKindLabel(k.kind, locale)} {k.count}
                </KindChip>
              ))}
            </div>
          </div>

          {visible.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-6 text-center text-12 text-muted-foreground" data-testid="brain-personal-no-match">
              {t("englishCleanup.noMemoryMatch")}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {groupClaimsByKind(visible, locale).map((g) => (
                <section key={g.kind} className="flex flex-col gap-2" data-testid={`brain-personal-group-${g.kind}`}>
                  <h2 className="text-11 font-semibold text-muted-foreground">{g.label} · {g.claims.length}</h2>
                  <ul className="flex flex-col gap-2">
                    {g.claims.map((c) => {
                      const from = byClaim.get(c.id) ?? [];
                      const canForget = forgetPlan(c, from) !== null;
                      const folded = (replaced.get(c.id) ?? [])
                        .filter((r) => !(pending?.kind === "undo" && pending.oldClaimId === r.replaces.claimId));
                      return (
                        <li key={c.id} className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3" data-testid="brain-personal-item">
                          <div className="flex items-start gap-2">
                            <p className="min-w-0 flex-1 text-13">{c.statement}</p>
                            <ClaimTriStateBadge status={c.status} locale={locale} />
                          </div>
                          <ClaimTimeBadges claim={c} />
                          {c.todoStatus ? (
                            <TodoStatusControl
                              claimId={c.id}
                              status={c.todoStatus}
                              disabled={pending !== null}
                              locale={locale}
                              onSet={(s) => setTodo(c, s)}
                            />
                          ) : null}
                          <OriginLinks origins={from} locale={locale} />
                          {folded.map((r) => (
                            <div
                              key={r.replaces.claimId}
                              className="flex flex-wrap items-center gap-1.5 rounded-md border border-border-subtle bg-panel px-2 py-1 text-11 text-muted-foreground"
                              data-testid="brain-replaced"
                            >
                              <History aria-hidden className="h-3 w-3 shrink-0" />
                              {/* issue #4363（S6）：链式历史，从新到旧；step ≥ 2 是被「取代了它的那条」再取代的更早一环 */}
                              <span className="min-w-0 flex-1" data-testid="brain-replaced-text" data-step={r.step ?? 1}>
                                {t((r.step ?? 1) > 1 ? "chatKnowledge.history.earlier" : "chatKnowledge.history.replaced", { statement: r.replaces.statement })}
                                {r.supersededAt ? <time dateTime={r.supersededAt} className="ml-2" data-testid="brain-replaced-at">
                                  {formatClaimDate(r.supersededAt, locale)}
                                </time> : null}
                              </span>
                              {r.undo !== null ? (
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  disabled={pending !== null}
                                  onClick={() => undoSupersede(c, r)}
                                  data-testid="brain-undo-supersede"
                                >
                                  {t("chatKnowledge.history.undo")}
                                </Button>
                              ) : null}
                            </div>
                          ))}
                          <div className="flex justify-end gap-1">
                            {/* S10（#4367）：显式分享到项目（先看范围，再确认；可撤回） */}
                            <ShareToProject claimId={c.id} testIdPrefix="brain-share" />
                            {canForget ? (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={pending !== null}
                                onClick={() => forget(c)}
                                data-testid="brain-forget"
                              >
                                {locale === "zh-CN" ? "忘掉这条" : "Forget"}
                              </Button>
                            ) : null}
                          </div>
                          {error?.claimId === c.id ? (
                            <p role="alert" className="text-11 text-destructive" data-testid="brain-action-error">{error.message}</p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}

          {objects.length > 0 ? (
            <section className="flex flex-col gap-2" data-testid="brain-personal-objects">
              <h2 className="text-11 font-semibold text-muted-foreground">
                {locale === "zh-CN" ? "涉及的人和事" : "People & Things"} · {objects.length}
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {objects.map((o) => (
                  <span key={o.id} className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-panel px-2 py-1 text-12" data-testid="brain-personal-object">
                    {o.name}
                    <span className="text-10 text-muted-foreground">{objectKindLabel(o.kind, locale)} · {o.claimCount}</span>
                  </span>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function KindChip({ active, onClick, testId, children }: { active: boolean; onClick: () => void; testId: string; children: React.ReactNode }) {
  return (
    <Button size="xs" variant={active ? "primary" : "ghost"} aria-pressed={active} onClick={onClick} data-testid={testId}>
      {children}
    </Button>
  );
}

/** issue #4363（S6）：待办的三个状态，当前那个按下（aria-pressed）；文案取契约单源。 */
function TodoStatusControl({ claimId, status, disabled, locale, onSet }: {
  claimId: string; status: KgTodoStatus; disabled: boolean; locale: Locale; onSet: (s: KgTodoStatus) => void;
}) {
  const isZh = locale === "zh-CN";
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={isZh ? "待办状态" : "To-do status"} data-testid={`brain-todo-status-${claimId}`}>
      {KgTodoStatusEnum.options.map((s) => (
        <Button
          key={s}
          size="xs"
          variant={s === status ? "primary" : "ghost"}
          aria-pressed={s === status}
          disabled={disabled}
          onClick={() => onSet(s)}
          data-testid={`brain-todo-set-${s}`}
        >
          {isZh ? KG_TODO_STATUS_LABEL_ZH[s] : KG_TODO_STATUS_LABEL_EN[s]}
        </Button>
      ))}
    </div>
  );
}

/** 「来自你 {M/D} 的对话」（与对话里召回 chip 同一个文案函数）；来源都没有时间时只说「来自对话」。 */
function originLabel(origins: readonly PersonalClaimOrigin[], locale: Locale): string {
  const saidAt = earliestSaidAt(origins);
  return saidAt === null ? translate(locale, "aboutMemory.origin.fromConversation") : personalOriginLabel({ scope: "personal", saidAt }, locale) ?? translate(locale, "aboutMemory.origin.fromConversation");
}

/** issue #4360：「关于我」同样用它显示「来自你 {M/D} 的对话」与跳回原话的链接（同一份实现）。 */
export function OriginLinks({ origins, locale = "zh-CN" }: { origins: readonly PersonalClaimOrigin[]; locale?: Locale }) {
  if (origins.length === 0) {
    return (
      <p className="text-11 text-muted-foreground" data-testid="brain-origin-gone">
        {translate(locale, "aboutMemory.origin.gone")}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-11 text-muted-foreground">
      <span data-testid="brain-origin-time">{originLabel(origins, locale)}</span>
      {origins.map((o) => (
        <Link
          key={`${o.threadId}:${o.sourceClaimId}`}
          href={chatMemoryHref({ threadId: o.threadId, projectId: o.projectId, claimId: o.sourceClaimId })}
          className="inline-flex items-center gap-1 rounded px-1 text-primary underline-offset-2 transition-colors hover:underline"
          data-testid="brain-origin-link"
        >
          <MessageSquare aria-hidden className="h-3 w-3" />
          {o.threadTitle.trim() === "" ? translate(locale, "aboutMemory.origin.untitled") : o.threadTitle}
        </Link>
      ))}
      <Badge tone="outline">{translate(locale, "aboutMemory.origin.view")}</Badge>
    </div>
  );
}
