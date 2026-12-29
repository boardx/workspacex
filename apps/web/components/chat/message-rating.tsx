"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { ThumbsUp, ThumbsDown, Check } from "lucide-react";
import { ApiError } from "@/lib/api-client";
import { rateMessage, type RatingVerdict } from "@/lib/live-message-rating";

/**
 * F176 —— AI 消息上的 👍/👎 评价控件（F68 契约 `rateMessage`；UC-3.6 R3 阶段一）。
 *
 * 落点就是 `contracts/skills/ui.md` 屏 F（`uc-3-6-feedback`）逐字描述的**采集侧**：
 * 「AI 消息下 `[👍 有用]` `[👎 待改进（可填理由）]`」。
 *
 * ## 三条它**不**做的事
 *
 *   ① **不传归因**。归因由服务端从 `agent_runs` 查——见 `live-message-rating.ts` 头注。
 *   ② **不做乐观更新**。点完先等服务端回，成功了才显示「已记录」。
 *      评价是要落库的账；先显示成功再发请求，一旦失败用户会以为自己已经评过了，
 *      而实际上没有——他不会再点第二次。
 *   ③ **不隐藏「未计入 skill 满意度」**。服务端回的 `attribution.skillVersionId === null`
 *      表示这条评价只计 agent 级（I-20）。契约注释逐字要求它「进数据质量报表」，
 *      而对评价的人来说，最起码要知道自己这一票没有落到某个 skill 上。
 *      ⚠ 这个判断**只从 attribution 推**，没有第二个字段——服务端也不发第二个字段。
 *
 * ## 为什么 👎 的理由是可选的
 *
 * 契约 `reason: z.string().nullable()`。强制填理由会把「我就是想标一下这条不好」
 * 变成一次要动脑子的表单，于是大多数人不点——采集侧的样本量本来就是满意度
 * 「样本不足」的成因。
 */
/**
 * CK-P3（issue #2054）—— 两个图标按钮的显形规则做成可选项，默认保持旧轨道行为。
 *
 * 旧轨道把它们画成 `invisible … group-hover:visible`：平时藏起来，hover 整条消息行
 * （`chat-live-message-panel.tsx` 在最外层 `<li>` 上挂了 `group`）才显形。这套写法
 * **依赖一个 `group` 祖先存在**——CopilotKit v2 轨道的气泡由框架
 * （`CopilotChatAssistantMessage`）渲染，它的 toolbar 本身就是常驻可见的，链路上
 * 没有任何 `group`。照搬过去的后果不是"藏起来"，是**永远不出现**：真栈 e2e 第一轮
 * 当场抓到（`element is not visible`，点不下去）。
 *
 * 所以给一个显式开关，而不是在 v2 那边包一层假的 `group`（hover 一个 `invisible`
 * 的元素本身就不成立，那只会把这个 bug 变得更难看出来）。
 */
export function MessageRating({
  messageId,
  revealOnHover = true,
}: {
  messageId: string;
  /** `false` = 常驻可见（没有 `group` 祖先的宿主，如 CopilotKit v2 的框架 toolbar）。 */
  revealOnHover?: boolean;
}) {
  const { t } = useI18n();
  const iconButtonClassName = [
    "inline-grid h-5 w-5 place-items-center rounded text-muted-foreground transition-colors duration-fast",
    "hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    revealOnHover ? "invisible focus-visible:visible group-hover:visible" : "",
  ]
    .filter((c) => c !== "")
    .join(" ");

  const [submitted, setSubmitted] = React.useState<{
    verdict: RatingVerdict; attributedToSkill: boolean;
  } | null>(null);
  const [pendingDown, setPendingDown] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const trigger = React.useRef<HTMLButtonElement>(null);
  const editor = React.useRef<HTMLTextAreaElement>(null);
  const reasonId = React.useId();
  const inFlight = React.useRef(false);
  const collapse = () => {
    if (inFlight.current) return;
    setPendingDown(false);
    trigger.current?.focus();
  };
  React.useEffect(() => {
    if (pendingDown) editor.current?.focus();
  }, [pendingDown]);

  const send = async (verdict: RatingVerdict, withReason: string | null) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const out = await rateMessage({ messageId, verdict, reason: withReason });
      setSubmitted({ verdict, attributedToSkill: out.attribution.skillVersionId !== null });
      setPendingDown(false);
    } catch (err) {
      setError(err instanceof ApiError ? (err.reasonCode ?? `http_${err.status}`) : String(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (submitted) {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-10 text-muted-foreground"
           role="status" data-testid="chat-message-rating-done" data-message-id={messageId}>
        <Check aria-hidden className="h-3 w-3 text-primary" />
        <span>{submitted.verdict === "up" ? t("chatInteractions.ratingUpRecorded") : t("chatInteractions.ratingDownRecorded")}</span>
        {!submitted.attributedToSkill && (
          // I-20：只计 agent 级。说出来，而不是让这一票悄悄消失在满意度之外。
          <span data-testid="chat-message-rating-unattributed">
            {t("chatInteractions.ratingUnattributed")}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1" aria-busy={busy} data-testid="chat-message-rating" data-message-id={messageId}>
      <div className="flex items-center gap-1" role="group" aria-label={t("chatInteractions.rateReply")}>
        <button
          type="button"
          disabled={busy}
          onClick={() => void send("up", null)}
          data-testid="chat-message-rating-up"
          aria-label={t("chatInteractions.ratingHelpful")}
          title={t("chatInteractions.helpfulTitle")}
          className={iconButtonClassName}
        >
          <ThumbsUp aria-hidden className="h-3 w-3" />
        </button>
        <button
          type="button"
          disabled={busy}
          ref={trigger}
          aria-expanded={pendingDown}
          aria-controls={pendingDown ? reasonId : undefined}
          onClick={() => setPendingDown((open) => !open)}
          data-testid="chat-message-rating-down"
          aria-label={t("chatInteractions.ratingImprove")}
          title={t("chatInteractions.ratingImproveTitle")}
          className={iconButtonClassName}
        >
          <ThumbsDown aria-hidden className="h-3 w-3" />
        </button>
      </div>

      {pendingDown && (
        <div
          id={reasonId}
          className="flex min-w-0 flex-wrap items-center gap-2"
          data-testid="chat-message-rating-reason"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || busy || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            event.preventDefault();
            event.stopPropagation();
            collapse();
          }}
        >
          <textarea
            rows={2}
            aria-describedby={reasonId + "-scope"}
            ref={editor}
            readOnly={busy}
            value={reason}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              event.preventDefault();
              event.stopPropagation();
              if (!busy && !event.repeat) void send("down", reason.trim() || null);
            }}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("chatInteractions.ratingPlaceholder")}
            aria-label={t("chatInteractions.ratingReason")}
            data-testid="chat-message-rating-reason-input"
            className="w-full min-w-0 resize-none rounded-control border border-input bg-panel px-3 py-2 text-14 leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <span id={reasonId + "-scope"} className="min-w-0 grow basis-52 text-12 text-muted-foreground">
            {t("chatInteractions.ratingScope")}
          </span>
          <button type="button" disabled={busy} onClick={collapse}
            data-testid="chat-message-rating-collapse"
            className="transition-colors duration-fast rounded-control px-2 text-13 text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {t("chatInteractions.collapseRating")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("down", reason.trim() === "" ? null : reason.trim())}
            data-testid="chat-message-rating-reason-submit"
            className="rounded border border-border-subtle px-1.5 py-0.5 text-10 transition-colors duration-fast hover:bg-muted active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("chatInteractions.ratingSubmit")}
          </button>
        </div>
      )}

      {error && (
        <span role="alert" className="text-10 text-muted-foreground" data-testid="chat-message-rating-error">
          {t("chatInteractions.ratingFailed", { error })}
        </span>
      )}
    </div>
  );
}
