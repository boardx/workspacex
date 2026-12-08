"use client";

import * as React from "react";
import { ArrowUpRight, Check, Clock3, ThumbsDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { KgRecalledMemory } from "@repo/contracts/chat-knowledge-graph";
import type { CitationCorrection, CitationCorrectionKind } from "@/lib/knowledge-graph-api";
import { MemoryCard } from "./memory-card";
import { ConflictPromptCard } from "./conflict-prompt-card";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { HumanActionDisplayError, describeHumanActionFailure } from "@/lib/knowledge-graph-failure";

/** 新说法的上限（契约 `correctCitation.in.replacement`）。 */
const REPLACEMENT_MAX = 2000;

const DONE_NOTE: Record<CitationCorrection["outcome"], MessageKey> = {
  forgotten: "chatKnowledge.citation.done.forgotten",
  superseded: "chatKnowledge.citation.done.superseded",
  expired: "chatKnowledge.citation.done.expired",
};

export type CitationCorrect = (kind: CitationCorrectionKind, replacement?: string) => Promise<CitationCorrection>;

/**
 * S7（#4364）—— 点开一条引用 chip 后的展开行：完整的那句话、「跳到原消息」、以及只给所有者的两个纠正动作。
 *
 * - 「这条不对」：先问一句「正确的是？（可不填）」。
 *   · 不填 ⇒ 出 F17 的**忘掉卡**（同一个 `MemoryCard`，只列这一条）；点「忘掉」才生效。
 *   · 填了 ⇒ 出 #4290 的**改口卡**（同一个 `ConflictPromptCard`，`possible_change`：「用〈新〉取代〈旧〉？」）；点「取代」才生效，
 *     「两条都保留」= 什么都不改。
 * - 「已过时」：先问一句「确认这条已过时？」，点「确认」才生效（`expireClaim`：这条连同它的长期记忆副本有效期到此刻，
 *   不撤——列表里标「已过期」，之后的回答不再用它；review F4）。
 * - 执行都经 `onCorrect`（`correctCitation`，服务端再核一遍这是不是这一轮的引用、你是不是所有者兼提问人）；
 *   失败时抛出的 Error 带给人看的话，卡片 / 按钮原样恢复。
 * - `canCorrect = false`（不是所有者）：只有原话和「跳到原消息」，没有纠正入口。
 *
 * testid 一律不用 `kg-citation-` 前缀：那个前缀按 chip 计数（F15 评测 E2 / E4 的选择器）。
 */
export function CitationDetail({
  memory,
  canCorrect,
  onJump,
  onCorrect,
}: {
  memory: KgRecalledMemory;
  canCorrect: boolean;
  onJump: () => Promise<boolean>;
  onCorrect?: CitationCorrect;
}) {
  const { t, locale } = useI18n();
  const id = memory.claimId;
  const [mode, setMode] = React.useState<"idle" | "wrong" | "expire">("idle");
  const [replacement, setReplacement] = React.useState("");
  const [done, setDone] = React.useState<CitationCorrection["outcome"] | null>(null);
  const inFlight = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<MessageKey | { owned: HumanActionDisplayError } | null>(null);

  const jump = async (): Promise<void> => {
    setNote(null);
    try {
      if (!(await onJump())) setNote("chatKnowledge.citation.sourceMissing");
    } catch {
      setNote("chatKnowledge.citation.sourceFailed");
    }
  };

  const expire = async (): Promise<void> => {
    if (inFlight.current) return;
    setNote(null);
    try {
      await correct("expired");
    } catch (e) {
      setNote(e instanceof HumanActionDisplayError ? { owned: e } : "chatKnowledge.memory.failed");
    }
  };

  const typed = replacement.trim();
  const correctable = canCorrect && onCorrect !== undefined;
  const correct = async (kind: CitationCorrectionKind, text?: string) => {
    if (!correctable || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      setDone((await onCorrect(kind, text)).outcome);
    } catch (error) {
      throw error instanceof HumanActionDisplayError ? error : new HumanActionDisplayError(error);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="mt-1 flex flex-col gap-1.5 rounded-md border border-border-subtle bg-background p-2" data-testid={`kg-cite-detail-${id}`}>
      <p className="text-11 text-background-foreground" data-testid={`kg-cite-statement-${id}`}>{memory.statement}</p>
      {done !== null ? (
        <p role="status" className="flex items-center gap-1 text-10 text-muted-foreground" data-testid={`kg-cite-done-${id}`}>
          <Check aria-hidden className="h-3 w-3 text-success" />
          {t(DONE_NOTE[done])}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="xs" variant="ghost" data-testid={`kg-cite-jump-${id}`} onClick={() => void jump()}>
            <ArrowUpRight aria-hidden className="mr-1 h-3 w-3" />
            {t("chatKnowledge.citation.jump")}
          </Button>
          {correctable ? (
            <>
              <Button
                size="xs"
                variant="outline"
                aria-expanded={mode === "wrong"}
                disabled={busy}
                data-testid={`kg-cite-wrong-${id}`}
                onClick={() => { setNote(null); setMode((m) => (m === "wrong" ? "idle" : "wrong")); }}
              >
                <ThumbsDown aria-hidden className="mr-1 h-3 w-3" />
                {t("chatKnowledge.citation.wrong")}
              </Button>
              <Button
                size="xs"
                variant="outline"
                aria-expanded={mode === "expire"}
                disabled={busy}
                data-testid={`kg-cite-expired-${id}`}
                onClick={() => { setNote(null); setMode((m) => (m === "expire" ? "idle" : "expire")); }}
              >
                <Clock3 aria-hidden className="mr-1 h-3 w-3" />
                {t("chatKnowledge.citation.expired")}
              </Button>
            </>
          ) : null}
        </div>
      )}

      {correctable && done === null && mode === "expire" ? (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-warning bg-warning-tint p-2" data-testid={`kg-cite-expire-confirm-panel-${id}`}>
          <span className="text-10 text-warning-tint-foreground">{t("chatKnowledge.citation.confirmExpired")}</span>
          <Button size="xs" variant="destructive" disabled={busy} data-testid={`kg-cite-expire-confirm-${id}`} onClick={() => void expire()}>
            {t("chatKnowledge.citation.confirm")}
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} data-testid={`kg-cite-expire-cancel-${id}`} onClick={() => setMode("idle")}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : null}

      {correctable && done === null && mode === "wrong" ? (
        <div className="flex flex-col gap-1" data-testid={`kg-cite-wrong-panel-${id}`}>
          <label className="flex flex-col gap-0.5 text-10 text-muted-foreground">
            {t("chatKnowledge.citation.replacement")}
            <Input
              value={replacement}
              maxLength={REPLACEMENT_MAX}
              disabled={busy}
              onChange={(e) => setReplacement(e.target.value)}
              placeholder={t("chatKnowledge.citation.example")}
              data-testid={`kg-cite-replacement-${id}`}
              className="text-11"
            />
          </label>
          {typed === "" ? (
            <MemoryCard
              key="forget"
              card={{ cardId: `cite-${id}`, kind: "forget", items: [{ claimId: id, statement: memory.statement }], state: "open" }}
              canAct
              onAct={async (decision) => {
                const card = { cardId: `cite-${id}`, kind: "forget" as const, items: [{ claimId: id, statement: memory.statement }] };
                if (decision === "dismiss") {
                  setMode("idle");
                  return { ...card, state: "dismissed" as const };
                }
                await correct("wrong");
                return { ...card, state: "done" as const };
              }}
            />
          ) : (
            <ConflictPromptCard
              key={`supersede:${typed}`}
              prompt={{
                promptId: `cite-${id}`, kind: "possible_change",
                newerClaim: { id: "", statement: typed },
                olderClaim: { id, statement: memory.statement, saidAt: memory.saidAt ?? "" },
              }}
              canResolve
              onCancelChange={() => { setMode("idle"); setReplacement(""); }}
              onResolve={async () => { await correct("wrong", typed); }}
            />
          )}
        </div>
      ) : null}

      {busy && mode === "expire" ? <p role="status" className="text-11 text-muted-foreground">{t("chatKnowledge.memory.processing")}</p> : null}
      {note !== null ? (
        <p role="alert" className="text-10 text-destructive" data-testid={`kg-cite-error-${id}`}>{typeof note === "string" ? t(note) : describeHumanActionFailure(note.owned.failure, locale)}</p>
      ) : null}
    </div>
  );
}
