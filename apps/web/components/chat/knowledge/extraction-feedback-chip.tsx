"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { graphClaimKindLabel } from "@/lib/knowledge-graph-copy";
import { Sparkles } from "lucide-react";
import {
  applyHumanAction, fetchMessageExtraction, fetchThreadKnowledge, knowledgeGraphErrorCode, revisePersonalClaim, undoAutoPersonalCopy,
  type MessageExtraction,
} from "@/lib/knowledge-graph-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { describeHumanActionFailure } from "@/lib/knowledge-graph-failure";
import { truncateStatement } from "@/lib/knowledge-graph-recall";
import { requestKnowledgeReload, requestRememberStatement, useKnowledgeSnapshot } from "@/lib/knowledge-graph-events";
import { isHandoffControlStatement } from "@/lib/agent-handoff";
import { TURN_MEMORY_REPOLL_DELAYS_MS } from "./turn-memory-line";

/**
 * issue #4180 —— 发送这条消息的用户下方，一句「刚被抽取出新知识」的轻量反馈：
 * 「已记下{类型}：{claim 摘要} · 撤销」（issue #4343 起带类型：「已记下目标：…」「已记下决定：…」）。
 *
 * ## 这不是 F09 的 `TurnMemoryLine`
 *
 * `TurnMemoryLine`（`turn-memory-line.tsx`）挂在**回答**下方，`captured` 按「回答 + 它前面
 * 紧邻的用户消息」这一整轮算，说的是「这一轮记下了几条」。这里挂在**用户自己发的那条消息**
 * 下方，只问「这一条消息自己」产生了什么——两者数据来源不同（`getMessageExtraction` vs
 * `getTurnMemory`），互不替代：用户发完消息后，AI 通常已经在答了，回答下方的「已记下 N 条」
 * 要等抽取跑完才有；而这条反馈直接挂在用户自己的消息上，不用等一整轮答完。
 *
 * ## 轮询：复用 `TurnMemoryLine` 同一套「有限次补读」，不新开一条通道
 *
 * 抽取是异步的（2 秒轮询 + 模型调用），消息刚发出去时通常还没抽完。这里与
 * `TurnMemoryLine` 共用同一个补读延迟表 `TURN_MEMORY_REPOLL_DELAYS_MS`——同一份「最多补读
 * 几次、不做常驻轮询」的纪律，不另建一套时间表。挂载条件（只对本会话真的发出去的用户消息）
 * 由调用方（`copilotkit-v2-user-message.tsx`）判断，这个组件本身不关心「是不是本会话发的」。
 *
 * ## 撤销：复用 F10 `applyHumanAction{revokeClaim}`，不新开一条撤销路径
 *
 * 与 `AnswerMemoryLine`（F10 既有实现）同一条纪律：版本号在点击时现取（`fetchThreadKnowledge`），
 * 不用挂载时的旧快照；`KG_CLAIM_NOT_FOUND`（已经被别处撤销 / 忘掉）视为已撤销，不报错。
 *
 * ## 「不再出现」：撤销后天然消失，未撤销时按 claimId 记在这个标签页里
 *
 * 撤销会让这条结论不再是「活的」（`revoked_at` 非空），下次 `getMessageExtraction` 自然
 * 不会再把它读出来——不需要额外记账。用户点了「撤销」但请求还没回来之前，以及为了不在同一次
 * 会话里对同一条消息反复闪现，已经处理过的 claimId 在这个组件实例的本地状态里排除，
 * 不持久化到别处（同 `ConflictPromptCard`/`AnswerMemoryLine` 对「已处理」只在本地状态里
 * 记一次的既有做法，见两者头注）。
 *
 * ## issue #4283：「已记入个人记忆」
 *
 * 本人说出的决定会被系统自动记进**本人**的个人空间（仍是「AI 记下的」，未确认）。`personalCopyClaimId`
 * 非空时这一行多一句「已记入个人记忆」，撤销按钮也对作者本人出现（哪怕他不是会话所有者）。点「撤销」：
 *   1. 先撤个人空间那份（`undoAutoPersonalCopy`）——这是人类决定里点名必须能撤的那一半；
 *   2. 再在调用者是会话所有者时撤会话里的原结论（F10 `revokeClaim`，与改动前同一条路）。
 * 所有者点一下两份都撤——「撤销」的意思就是「别记这句话」；不是所有者的作者只撤自己空间里那份（会话的知识
 * 归会话所有者，F10 R5）。顺序上先撤个人副本：第二步撞上版本冲突时，最要紧的那份已经撤掉，再点一次
 * 第一步读到 `KG_CLAIM_NOT_FOUND` 视为已撤、直接走第二步。
 *
 * ## issue #4352：「这句没有需要记的 · 记一条」
 *
 * 契约 `status`（契约字段先行实现、签核后补）说这条消息抽完了、但没有可记的（`empty`）且没有活结论时，
 * 一行淡提示「这句没有需要记的 · 记一条」。点「记一条」把这条消息的原文交给 F17 已有的「记住」确认卡路径
 * （`requestRememberStatement`，同面板「+ 记一条」、消息菜单「记住这句」）——只是请求，是否真的记住仍由随后
 * 出现的确认卡上的人工点击决定。抽出了东西（`written`）、失败（`failed`）、有意跳过（`skipped`）、从没排进抽取
 * （`none`）都不显示这一行。「记一条」只给会话所有者（同面板「+ 记一条」）；别人只看到那半句说明。
 * 补读：还在 `pending` 就按同一张有限次补读表继续读，读到终态为止（不再以「claims 为空」为继续的条件——
 * 那样 `empty` 的消息会白白读满整张表）。
 */
export function ExtractionFeedbackChip({
  threadId,
  messageId,
  statement,
  showEmptyNotice = true,
  hasRememberAction = false,
}: {
  readonly threadId: string;
  readonly messageId: string;
  /**
   * uiux-r3 #5.4 / 人类决策：数字人对话里不出「这句没有需要记的 · 记一条」这行——三轮评审都读成
   * 没人解释的记忆术语。`false` ⇒ 没抽到东西时什么都不画（抽到了仍照常显示「已记下…」）。
   */
  readonly showEmptyNotice?: boolean;
  readonly hasRememberAction?: boolean;
  /** 这条消息的原文：「记一条」把它预填进「记住」确认卡。不给 ⇒ 只显示说明，不给「记一条」。 */
  readonly statement?: string;
}) {
  const { t, locale } = useI18n();
  const [claims, setClaims] = React.useState<MessageExtraction["claims"]>([]);
  const [status, setStatus] = React.useState<MessageExtraction["status"] | null>(null);
  const [rememberRequested, setRememberRequested] = React.useState(false);
  const [handled, setHandled] = React.useState<ReadonlySet<string>>(() => new Set());
  const [undoingId, setUndoingId] = React.useState<string | null>(null);
  const [busyMutationId, setBusyMutationId] = React.useState<string | null>(null);
  const [confirmedIds, setConfirmedIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const [personalCopyOverride, setPersonalCopyOverride] = React.useState<Readonly<Record<string, string>>>({});
  const [statementOverride, setStatementOverride] = React.useState<Readonly<Record<string, string>>>({});
  const [editingClaim, setEditingClaim] = React.useState<{ readonly claimId: string; readonly text: string } | null>(null);
  const [errorFor, setErrorFor] = React.useState<Readonly<Record<string, { cause: unknown }>>>({});
  const snapshot = useKnowledgeSnapshot(threadId);
  const canUndo = snapshot?.canEdit === true;
  const isZh = locale === "zh-CN";

  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    setClaims([]);
    setStatus(null);
    setRememberRequested(false);
    setConfirmedIds(new Set());
    setPersonalCopyOverride({});
    setStatementOverride({});
    setEditingClaim(null);

    const attempt = (index: number): void => {
      fetchMessageExtraction(threadId, messageId, controller.signal).then(
        (value) => {
          if (cancelled) return;
          const delay = TURN_MEMORY_REPOLL_DELAYS_MS[index];
          // 还没抽完（排队 / 进行中）⇒ 按补读表继续；刚发出去那一刻消息可能还没落库、也还没排进来（none），同样再等等。
          if (value.claims.length === 0 && (value.status === "pending" || value.status === "none") && delay !== undefined) {
            timer = setTimeout(() => attempt(index + 1), delay);
            return;
          }
          setClaims(value.claims);
          setStatus(value.status);
        },
        () => {
          if (!cancelled) { setClaims([]); setStatus(null); }
        },
      );
    };
    attempt(0);

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== null) clearTimeout(timer);
    };
  }, [threadId, messageId]);

  const undo = React.useCallback(async (claimId: string, personalCopyClaimId: string | null): Promise<void> => {
    setUndoingId(claimId);
    setErrorFor((cur) => {
      if (!(claimId in cur)) return cur;
      const next = { ...cur };
      delete next[claimId];
      return next;
    });
    try {
      if (personalCopyClaimId !== null) {
        try {
          await undoAutoPersonalCopy(threadId, claimId);
        } catch (e) {
          // 已经不在（别处撤过 / 已确认过）：视为这一步已完成，不报错。
          if (knowledgeGraphErrorCode(e) !== "KG_CLAIM_NOT_FOUND") throw e;
        }
      }
      if (canUndo) {
        // 版本号点击时现取：同 `AnswerMemoryLine.undo` 的既有纪律，拿快照里的旧版本号
        // 去撤销第一次必撞 KG_REVISION_CHANGED。
        const revision = (await fetchThreadKnowledge(threadId)).revision;
        await applyHumanAction(threadId, revision, { type: "revokeClaim", claimId });
      }
      setHandled((cur) => (cur.has(claimId) ? cur : new Set(cur).add(claimId)));
    } catch (e) {
      if (knowledgeGraphErrorCode(e) === "KG_CLAIM_NOT_FOUND") {
        setHandled((cur) => (cur.has(claimId) ? cur : new Set(cur).add(claimId)));
      } else {
        setErrorFor((cur) => ({ ...cur, [claimId]: { cause: e } }));
      }
    } finally {
      setUndoingId(null);
      requestKnowledgeReload(threadId);
    }
  }, [threadId, canUndo]);

  const confirmExtracted = React.useCallback(
    async (claimId: string, currentStatement: string, personalCopyId: string | null): Promise<void> => {
      if (busyMutationId !== null || undoingId !== null) return;
      setBusyMutationId(claimId);
      setErrorFor((cur) => {
        if (!(claimId in cur)) return cur;
        const next = { ...cur };
        delete next[claimId];
        return next;
      });
      try {
        if (personalCopyId !== null) {
          const revised = await revisePersonalClaim(personalCopyId, currentStatement);
          setPersonalCopyOverride((cur) => ({ ...cur, [claimId]: revised.claimId }));
        }
        if (canUndo) {
          const revision = (await fetchThreadKnowledge(threadId)).revision;
          await applyHumanAction(threadId, revision, { type: "confirmClaim", claimId });
        }
        setConfirmedIds((cur) => new Set(cur).add(claimId));
      } catch (e) {
        setErrorFor((cur) => ({ ...cur, [claimId]: { cause: e } }));
      } finally {
        setBusyMutationId(null);
        requestKnowledgeReload(threadId);
      }
    },
    [busyMutationId, canUndo, threadId, undoingId],
  );

  const saveCorrection = React.useCallback(
    async (claimId: string, nextRaw: string, personalCopyId: string | null): Promise<void> => {
      const nextText = nextRaw.trim();
      if (!nextText || busyMutationId !== null || undoingId !== null) return;
      setBusyMutationId(claimId);
      setErrorFor((cur) => {
        if (!(claimId in cur)) return cur;
        const next = { ...cur };
        delete next[claimId];
        return next;
      });
      try {
        if (personalCopyId !== null) {
          const revised = await revisePersonalClaim(personalCopyId, nextText);
          setPersonalCopyOverride((cur) => ({ ...cur, [claimId]: revised.claimId }));
        }
        if (canUndo) {
          const revision = (await fetchThreadKnowledge(threadId)).revision;
          await applyHumanAction(threadId, revision, {
            type: "reviseClaim",
            claimId,
            statement: nextText,
          });
        }
        setStatementOverride((cur) => ({ ...cur, [claimId]: nextText }));
        setConfirmedIds((cur) => new Set(cur).add(claimId));
        setEditingClaim(null);
      } catch (e) {
        setErrorFor((cur) => ({ ...cur, [claimId]: { cause: e } }));
      } finally {
        setBusyMutationId(null);
        requestKnowledgeReload(threadId);
      }
    },
    [busyMutationId, canUndo, threadId, undoingId],
  );

  const visible = claims.filter((c) => !handled.has(c.claimId));
  const rememberText = statement?.trim() ?? "";
  // UIUX r2 屏 4 #5：转交的控制消息（请求转交 / 转交草稿）不是陈述，不挂「没有记入记忆」这类说明。
  if (visible.length === 0 && claims.length === 0 && status === "empty" && isHandoffControlStatement(statement)) return null;
  if (visible.length === 0 && claims.length === 0 && status === "empty") {
    const requested = /^(?:(?:请|帮我|请帮我|请你|麻烦你)\s*)?(?:记住|记下|记好|记一下|记到记忆里|记在记忆里|(?:please\s+)?remember\b)/i.test(rememberText);
    if (hasRememberAction && requested) {
      return <p role="status" data-testid="kg-extraction-empty" className="mt-1 text-12 text-muted-foreground">
        {t("chatKnowledge.extraction.empty")}
      </p>;
    }
    if (!showEmptyNotice) return null;
    if (hasRememberAction) {
      return (
        <details className="mt-1 text-12 text-muted-foreground">
          <summary className="cursor-pointer">{t("chatKnowledge.recall.details")}</summary>
          <p data-testid="kg-extraction-empty">{t("chatKnowledge.extraction.empty")}</p>
        </details>
      );
    }
    return (
      <p
        className="mt-1 flex items-center gap-1 text-10 text-muted-foreground/70"
        data-testid="kg-extraction-empty"
        title={t("chatKnowledge.extraction.emptyHint")}
      >
        {t("chatKnowledge.extraction.empty")}
        {canUndo && rememberText !== "" ? (
          <>
            <span aria-hidden>·</span>
            <button
              type="button"
              className="text-muted-foreground underline-offset-2 transition-colors duration-base hover:underline disabled:cursor-not-allowed disabled:text-disabled-foreground disabled:hover:no-underline"
              data-testid="kg-extraction-empty-remember"
              disabled={rememberRequested}
              onClick={() => { setRememberRequested(true); requestRememberStatement(rememberText); }}
            >
              {t("chatKnowledge.extraction.manual")}
            </button>
          </>
        ) : null}
      </p>
    );
  }
  if (visible.length === 0) return null;

  return (
    <div className="mt-1 flex flex-col gap-1" data-testid="kg-extraction-feedback">
      {visible.map((c) => {
        const displayStatement = statementOverride[c.claimId] ?? c.statement;
        const effectivePersonalId = personalCopyOverride[c.claimId] ?? c.personalCopyClaimId;
        const isConfirmed = confirmedIds.has(c.claimId) || c.triState === "confirmed";
        const isEditing = editingClaim?.claimId === c.claimId;
        const canManage = canUndo || effectivePersonalId !== null;
        return (
          <div key={c.claimId} className="flex flex-col gap-1">
            <p className="flex flex-wrap items-center gap-1 text-10 text-muted-foreground" data-testid={`kg-extraction-line-${c.claimId}`}>
              <Sparkles aria-hidden className="h-3 w-3" />
              {/* 一整段放进同一个 span：这一行是 flex + gap，分开的文字节点之间会被拉出空隙 */}
              <span>
                {t("chatKnowledge.extraction.savedPrefix")}
                <span data-testid={`kg-extraction-kind-${c.claimId}`}>{graphClaimKindLabel(c.kind, locale)}</span>
                {t("chatKnowledge.extraction.separator")}
                {truncateStatement(displayStatement)}
              </span>
              {effectivePersonalId !== null ? (
                <>
                  <span aria-hidden>·</span>
                  <span data-testid={`kg-extraction-personal-${c.claimId}`}>{t("chatKnowledge.extraction.personal")}</span>
                </>
              ) : null}
              {isConfirmed ? (
                <>
                  <span aria-hidden>·</span>
                  <span className="text-foreground" data-testid={`kg-extraction-confirmed-${c.claimId}`}>
                    {isZh ? "你确认过" : "Confirmed by you"}
                  </span>
                </>
              ) : null}
              {canManage ? (
                <>
                  {!isConfirmed ? (
                    <>
                      <span aria-hidden>·</span>
                      <button
                        type="button"
                        className="text-muted-foreground underline-offset-2 transition-colors duration-base hover:underline disabled:cursor-not-allowed disabled:text-disabled-foreground disabled:hover:no-underline"
                        data-testid={`kg-extraction-confirm-${c.claimId}`}
                        disabled={busyMutationId === c.claimId || undoingId === c.claimId}
                        onClick={() => void confirmExtracted(c.claimId, displayStatement, effectivePersonalId)}
                      >
                        {isZh ? "确认" : "Confirm"}
                      </button>
                    </>
                  ) : null}
                  <span aria-hidden>·</span>
                  <button
                    type="button"
                    className="text-muted-foreground underline-offset-2 transition-colors duration-base hover:underline disabled:cursor-not-allowed disabled:text-disabled-foreground disabled:hover:no-underline"
                    data-testid={`kg-extraction-correct-${c.claimId}`}
                    disabled={busyMutationId === c.claimId || undoingId === c.claimId}
                    onClick={() => setEditingClaim({ claimId: c.claimId, text: displayStatement })}
                  >
                    {isZh ? "纠正" : "Correct"}
                  </button>
                  <span aria-hidden>·</span>
                  <button
                    type="button"
                    className="text-muted-foreground underline-offset-2 transition-colors duration-base hover:underline disabled:cursor-not-allowed disabled:text-disabled-foreground disabled:hover:no-underline"
                    data-testid={`kg-extraction-undo-${c.claimId}`}
                    disabled={undoingId === c.claimId || busyMutationId === c.claimId}
                    onClick={() => void undo(c.claimId, c.personalCopyClaimId)}
                  >
                    {undoingId === c.claimId ? t("chatKnowledge.notice.undoing") : t("chatKnowledge.memory.undo")}
                  </button>
                </>
              ) : null}
            </p>
            {c.excerpt ? (
              <p className="text-10 text-muted-foreground" data-testid={`kg-extraction-excerpt-${c.claimId}`}>
                {isZh ? `原话：「${truncateStatement(c.excerpt)}」` : `Original quote: "${truncateStatement(c.excerpt)}"`}
              </p>
            ) : null}
            {isEditing ? (
              <form
                className="flex flex-wrap items-center gap-1.5"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  void saveCorrection(c.claimId, editingClaim.text, effectivePersonalId);
                }}
              >
                <Input
                  value={editingClaim.text}
                  onChange={(ev) => setEditingClaim({ claimId: c.claimId, text: ev.target.value })}
                  aria-label={isZh ? "用一句话纠正记忆" : "Correct memory in one sentence"}
                  className="h-7 min-w-0 flex-1 text-12"
                  data-testid={`kg-extraction-correct-input-${c.claimId}`}
                />
                <Button
                  size="xs"
                  variant="primary"
                  type="submit"
                  disabled={busyMutationId === c.claimId || editingClaim.text.trim() === ""}
                  data-testid={`kg-extraction-correct-save-${c.claimId}`}
                >
                  {isZh ? "保存" : "Save"}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  type="button"
                  disabled={busyMutationId === c.claimId}
                  onClick={() => setEditingClaim(null)}
                  data-testid={`kg-extraction-correct-cancel-${c.claimId}`}
                >
                  {isZh ? "取消" : "Cancel"}
                </Button>
              </form>
            ) : null}
            {errorFor[c.claimId] !== undefined ? (
              <p role="alert" className="text-10 text-destructive" data-testid={`kg-extraction-undo-error-${c.claimId}`}>
                {describeHumanActionFailure(errorFor[c.claimId]?.cause, locale)}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
