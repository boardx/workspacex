"use client";

/** Shared canonical composer surface. Controllers keep all transport, voice, permission and queue state. */
import { chatComposerSurface } from "@/components/chat/chat-composer-style";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { expandedChatDraft, useChatEntryLayout } from "./chat-entry-layout";
import { OrganizationDecisionReference } from "./organization-decision-reference";
import { cn } from "@/lib/utils";

import { useI18n } from "@/lib/i18n/provider";
import { FirstAiExamples } from "./first-ai-examples";
import { ComposerStatusBar } from "./chat-composer-status-bar";
import { QueuedMessagesPanel } from "@/components/chat/workbench/queued-messages-panel";
import { QueueNextTurnAction } from "@/components/chat/workbench/queue-next-turn-action";
import { ChildCancellationNotice } from "@/components/chat/workbench/child-cancellation-notice";
import { Loader2, ArrowUp, Bot, Mic, Paperclip, PenLine, Sparkles, Square } from "lucide-react";
import { ComposerVoiceControl, describeVoiceDevice } from "@/components/chat/chat-composer-voice-control";
import { useDraftTools } from "./use-draft-tools";
import { ChatComposerTools } from "./chat-composer-tools";
import { useChatPopoverSlot } from "./chat-popover-coordinator";
import { ComposerIconButton } from "@/components/chat/chat-composer-icon-button";
import { appendTranscript } from "@/lib/use-asr-draft";
import { FocusedSkillNameContext } from "./copilotkit-v2-agent-identity";
import { CapabilityPicker } from "@/components/chat/chat-task-workbench-capability-picker";
import { ChatSkillMountPanel } from "@/components/chat/chat-skill-mount-panel";
import { ChatComposerAttachmentStrip } from "@/components/chat/chat-composer-attachments";
import { Button } from "@/components/ui/button";
import { useEdition } from "@/lib/edition";
import { LocalVoiceTurnControl } from "./local-voice-turn-control";
import { PersonalDecisionDraft } from "./personal-decision-draft";
import type { CopilotKitV2PanelViewProps } from "@/components/chat/copilotkit-v2-panel-body";

export type NativeChatComposerProps = Pick<CopilotKitV2PanelViewProps, "EMPTY_INPUT_REASON" | "actingAgentId" | "agent" | "agentOptions" | "archived" | "attach" | "attachDisabled" | "attachOpen" | "canWrite" | "cancellation" | "composerInputRef" | "composerMirrorRef" | "decisionDraftScope" | "emptySendHint" | "flashEmptySendHint" | "initialChatThreadId" | "inputDraft" | "interjectPending" | "isGuestLocal" | "micDevices" | "onComposerScroll" | "onSelectAgent" | "onSkillMentionMounted" | "orgId" | "projectId" | "recomputeMention" | "runIsRunning" | "selectedAgentId" | "send" | "sendDisabled" | "sendDisabledReason" | "sendWhileRunning" | "serverQueue" | "sessionToken" | "setAttachOpen" | "setEmptySendHint" | "setError" | "setInputDraft" | "setMountedSkillIds" | "setMountedSkillsCount" | "setSkillOpenRequest" | "setSkillTrigger" | "skillMention" | "skillOpenRequest" | "skillTrigger" | "speech" | "threadId" | "voice"> & {
  readonly starterTemplates?: ReactNode;
};

export function NativeChatComposer({EMPTY_INPUT_REASON, actingAgentId, agent, agentOptions, archived, attach, attachDisabled, attachOpen, canWrite, cancellation, composerInputRef, composerMirrorRef, decisionDraftScope, emptySendHint, flashEmptySendHint, initialChatThreadId, inputDraft, interjectPending, isGuestLocal, micDevices, onComposerScroll, onSelectAgent, onSkillMentionMounted, orgId, projectId, recomputeMention, runIsRunning, selectedAgentId, send, sendDisabled, sendDisabledReason, sendWhileRunning, serverQueue, sessionToken, setAttachOpen, setEmptySendHint, setError, setInputDraft, setMountedSkillIds, setMountedSkillsCount, setSkillOpenRequest, setSkillTrigger, skillMention, skillOpenRequest, skillTrigger, speech, starterTemplates, threadId, voice}: NativeChatComposerProps): JSX.Element {
  const focusedSkill = useContext(FocusedSkillNameContext);
  const { t, locale } = useI18n();
  const [pasteBlocked, setPasteBlocked] = useState(false);
  const centered = starterTemplates != null;
  const layout = useChatEntryLayout();
  const mainChat = layout !== null || centered;
  const [setupTarget, setSetupTarget] = useState<HTMLDivElement | null>(null);
  const reference = useContext(OrganizationDecisionReference);
  const showInlineDecision = mainChat && !reference;
  const [shortPrompt, setShortPrompt] = useState(false);
  useEffect(() => {
    // A focused textarea clips a long placeholder instead of showing an ellipsis.
    if (!centered || !window.matchMedia) return;
    const phone = window.matchMedia("(max-width: 420px)");
    const update = () => setShortPrompt(phone.matches);
    update();
    phone.addEventListener("change", update);
    return () => phone.removeEventListener("change", update);
  }, [centered]);
  const startPrompt = shortPrompt ? "chatEntry.shortPlaceholder" : "chatEntry.startPlaceholder";
  const placeholder = mainChat
    ? t(centered ? startPrompt : "chatEntry.continuePlaceholder")
    : t("chatComposer.placeholder");
  const inputSpacing = mainChat ? "px-1.5 py-0 leading-6" : "px-0.5 py-0.5 leading-relaxed";
  const toolsRef = useRef<HTMLButtonElement>(null);
  const [deviceOpen, setDeviceOpen] = useChatPopoverSlot("chat-composer-mic-devices");
  const [pickerOpen, setPickerOpen] = useChatPopoverSlot("chat-capability-picker");
  const selectedAgent = agentOptions.status === "ready" ? agentOptions.listings.find((item) => item.id === selectedAgentId) : undefined;
  const pickerDisabled = !canWrite || agentOptions.status !== "ready" || archived;
  const voiceDisabled = !canWrite || archived || agent.isRunning;
  const edition = useEdition();
  const dictating = speech.listening || speech.connecting;
  const voiceDraftInProgress = dictating || voice.phase === "stopping" || voice.phase === "paused";
  const drafts = useDraftTools({ value: inputDraft, set: setInputDraft, editor: composerInputRef,
    disabled: !canWrite || archived || voiceDraftInProgress });
  const hasDraft = inputDraft.trim().length > 0 || attach.attachments.length > 0;
  const decisionInTools = !centered || hasDraft;
  const [decisionDraft, setDecisionDraft] = useState<{ before: string; generated: string; scope: string } | null>(null);
  // An edited decision is ordinary text. Never replace a user's edits on exit.
  const canExitDecision = decisionDraft !== null && decisionDraft.scope === decisionDraftScope && decisionDraft.generated === inputDraft;
  useEffect(() => {
    if (decisionDraft && !canExitDecision) setDecisionDraft(null);
  }, [canExitDecision, decisionDraft]);
  const [skillKeyboard, setSkillKeyboard] = useState(false);
  const effectiveSkillThreadId = initialChatThreadId ?? (isGuestLocal ? threadId : null);
  const effectiveSkillSessionToken = sessionToken ?? (isGuestLocal ? "guest-local-offline" : null);
  const effectiveSkillOrgId = orgId ?? (isGuestLocal ? "guest-local-org" : null);
  const decision = !projectId && canWrite && !archived ? (
    <PersonalDecisionDraft
      key={decisionDraftScope}
      placement={showInlineDecision ? (decisionInTools ? "menu" : "shortcut") : "default"}
      disabled={voiceDraftInProgress || runIsRunning}
      sendBlockedReason={sendDisabledReason && sendDisabledReason !== EMPTY_INPUT_REASON ? t(sendDisabledReason) : undefined}
      inputDraft={inputDraft}
      onDraft={(draft) => {
        if (mainChat) setDecisionDraft({ before: inputDraft, generated: draft, scope: decisionDraftScope });
        setInputDraft(draft);
        if (emptySendHint) setEmptySendHint(false);
      }}
      onSend={(draft) => {
        if (emptySendHint) setEmptySendHint(false);
        void send(draft);
      }}
      focusComposer={() => composerInputRef.current?.focus()}
    />
  ) : null;
  const skillPanel = !focusedSkill && effectiveSkillThreadId !== null && effectiveSkillOrgId !== null && effectiveSkillSessionToken !== null ? (
    <ChatSkillMountPanel
      variant="composer"
      aboveInput={mainChat}
      onReturnToComposer={() => composerInputRef.current?.focus()}
      toolsRef={mainChat ? toolsRef : undefined}
      actingAgentId={actingAgentId}
      threadId={effectiveSkillThreadId}
      orgId={effectiveSkillOrgId}
      bearer={effectiveSkillSessionToken}
      mentionQuery={skillMention?.query ?? null}
      keyboardLaunch={skillKeyboard}
      mentionTriggerChar={skillMention && inputDraft[skillMention.start] === "#" ? "#" : "/"}
      onMentionMounted={onSkillMentionMounted}
      openRequest={skillOpenRequest}
      onTriggerStateChange={setSkillTrigger}
      onMountsChange={setMountedSkillsCount}
      onMountedSkillIdsChange={setMountedSkillIds}
    />
  ) : null;

  /**
    转录方式（设计稿）：文字实时流入输入框——已确认为深色，识别中为浅灰并带光标。
    `textarea` 不能给一段文字单独上色，所以录音期间在它「底下」铺一层同字号的镜像
    （深色 = 基线 ⊕ 已落定，浅灰 = 识别中 + 闪烁光标），textarea 自己的文字透明；
    textarea 仍是真实值的唯一载体（e2e 读的是 `inputValue()`），镜像只是颜色。
  */
  const expandFirstDraft = centered && layout?.noConversations && expandedChatDraft(inputDraft);
  const editor = (
    <div className={cn("relative min-w-0", mainChat && "my-1.5 flex-1",
      mainChat && inputDraft.length > 0 && "max-[360px]:order-first max-[360px]:my-0 max-[360px]:basis-full",
      expandFirstDraft && "max-sm:order-first max-sm:my-0 max-sm:basis-full")}>
      {dictating ? (() => {
        const dark = appendTranscript(speech.baseText, speech.committedText);
        const full = appendTranscript(dark, speech.partialText);
        return (
          <div
            aria-hidden
            ref={composerMirrorRef}
            data-testid="chat-task-workbench-composer-live-transcript"
            /* `overflow-hidden` 不给它自己的滚动条（滚动条归 `<textarea>`），
               但 `scrollTop` 依旧可写——由 `syncComposerMirrorScroll` 跟随输入框。 */
            className={cn("pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words text-16", inputSpacing)}
          >
            <span className="text-card-foreground">{dark}</span>
            <span className="text-muted-foreground">{full.slice(dark.length)}</span>
            <span aria-hidden className="ml-px inline-block h-4 w-0.5 animate-pulse bg-primary align-middle" />
          </div>
        );
      })() : null}
      <textarea
        ref={composerInputRef}
        data-chat-input=""
        data-testid="copilotkit-v2-input"
        // issue #3022② —— 没有 `aria-label` 时可及名只能回落到 `placeholder`，而下面
        // 那个 placeholder 会随状态在三句话之间变（常态 / 运行中 / 归档）：屏幕阅读器
        // 读到的控件名会跟着状态变。名字与旧屏 `chat-live-message-panel.tsx` 逐字相同，
        // 迁移过来的 e2e 可以直接用回 `getByRole("textbox", { name: "消息内容" })`。
        aria-label={t("chatComposer.messageContent")}
        aria-description={mainChat && !archived ? drafts.hint : undefined}
        aria-keyshortcuts={mainChat && !archived ? (drafts.modifier ? "Control+Enter Meta+Enter" : "Enter Shift+Enter") : undefined}
        onPaste={(event) => {
          // Snapshot before the browser clears clipboardData. Text-only paste stays native.
          if (!mainChat || !event.clipboardData.files.length) return;
          setPasteBlocked(attachDisabled);
          if (attachDisabled) return;
          const files = Array.from(event.clipboardData.files);
          if (!event.clipboardData.getData("text/plain")) event.preventDefault();
          attach.pickFiles(files);
        }}
        // 2026-09-08 人类反馈「这个框的高度，默认有一行就可以了」——默认 1 行，
        // 内容变多时由 `syncComposerHeight` 按 scrollHeight 自动长高（封顶
        // `COMPOSER_MAX_HEIGHT_PX`，超出后内部滚动）。
        rows={1}
        className={[
          // 2026-09-08 人类反馈「选中的时候，不要有新的边框出来」——内层
          // `<textarea>` 聚焦不再画任何 ring（`focus-visible:ring-0`），焦点由
          // 外层卡片常驻边框 + 光标承载，焦点环的全局 offset 也要一起清除。
          inputSpacing,
          mainChat ? "min-h-6 placeholder:truncate" : "",
          "block w-full min-w-0 resize-none overflow-y-auto rounded-md bg-transparent text-16 transition-colors duration-fast placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 disabled:text-disabled-foreground",
          dictating ? "text-transparent caret-transparent" : "text-card-foreground",
        ].join(" ")}
        disabled={archived}
        // Local previews and final results replace the draft from the recording's starting text.
        readOnly={edition === "local" && (dictating || speech.stopping)}
        placeholder={
          archived
            ? t("chatComposer.archived")
            : dictating
              ? ""
              : runIsRunning
                ? t("chatComposer.runningPlaceholder")
                : placeholder
        }
        value={inputDraft}
        // 录音期镜像层跟着输入框滚（否则透明文字滚了、可见文字不动）。
        onScroll={onComposerScroll}
        onChange={(e) => {
          setInputDraft(e.target.value);
          if (emptySendHint) setEmptySendHint(false);
          // issue #2020 —— 与旧 composer 同一对挂点（onChange + onKeyUp）：
          // 光标移动（方向键/点击）不触发 onChange，只有 onKeyUp 能覆盖。
          recomputeMention(e.target.value, e.target.selectionStart);
        }}
        onKeyUp={(e) => recomputeMention(e.currentTarget.value, e.currentTarget.selectionStart)}
        onClick={(e) => recomputeMention(e.currentTarget.value, e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          // issue #2130（TW-P0-5①）—— 纯 Enter 发送，Shift+Enter 换行；输入法拼字中的
          // Enter（`isComposing`）是在确认候选词，不是要发送。
          if (e.key === "Enter" && !e.shiftKey && (!mainChat || !drafts.modifier || e.ctrlKey || e.metaKey)) {
            // WebKit can clear isComposing before the IME confirmation keyup.
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            e.preventDefault();
            if (e.repeat || interjectPending) return;
            // 空输入按 Enter = 用户在试图发送：这一刻才把禁用理由亮出来（见 `emptySendHint`）。
            if (sendDisabledReason === EMPTY_INPUT_REASON) { flashEmptySendHint(); return; }
            // 其余禁用理由（录音中 / 归档 / 上传中 / 无写权限）：Enter 与发送按钮一致，一律不发。
            if (sendDisabledReason !== null) return;
            if (runIsRunning) { void sendWhileRunning(); return; }
            void send();
          }
        }}
      />
    </div>
  );

  const fileAndSkill = (
    <>
      <span className={mainChat ? "block" : "shrink-0"} data-testid="chat-task-workbench-composer-attach">
        <ComposerIconButton
          menuItem={mainChat}
          label={t(mainChat ? "chatComposer.addFile" : "chatComposer.materials")}
          title={mainChat ? t("chatEntry.pasteText") : t("chatComposer.materials")}
          aria-label={t(mainChat ? "chatComposer.addFile" : "chatComposer.materials")}
          aria-description={mainChat ? t("chatEntry.pasteText") : undefined}
          detail={mainChat ? t("chatEntry.pasteText") : undefined}
          data-testid="chat-attachment-input"
          aria-haspopup="dialog"
          aria-expanded={attachOpen}
          disabled={attachDisabled}
          badge={mainChat ? undefined : attach.attachments.length}
          badgeTestId="chat-attachment-count"
          onClick={() => setAttachOpen(true)}
        >
          <Paperclip aria-hidden className="h-4 w-4" />
        </ComposerIconButton>
      </span>
      {/* issue #2130（TW-P0-5②「/技能」入口）—— 触发 `ChatSkillMountPanel` 的候选浮层；
          新对话还没有线程时如实禁用（`data-placeholder-reason`），不渲染一个
          "看起来能挂、提交必然 404"的假入口。输入框里敲 `/` 同样能打开。 */}
      {!focusedSkill ? (
        <span className={mainChat ? "block" : "shrink-0"} data-testid="chat-task-workbench-composer-mention-skill">
          <ComposerIconButton
            menuItem={mainChat}
            label={t(mainChat ? "chatComposer.chooseSkill" : "chatComposer.skills")}
            detail={mainChat && effectiveSkillThreadId !== null ? t("chatComposer.skillsHint") : undefined}
            title={
              effectiveSkillThreadId === null || effectiveSkillSessionToken === null
                ? t("chatComposer.skillsUnavailable", { reason: effectiveSkillSessionToken === null ? t("chatComposer.loginRequired") : t("chatComposer.conversationRequired") })
                : skillTrigger.mountedCount > 0 ? t("chatComposer.skillsMounted", { count: skillTrigger.mountedCount }) : t("chatComposer.skillsHint")
            }
            data-testid="chat-skill-mount"
            data-mounted-count={skillTrigger.mountedCount}
            data-placeholder-reason={
              effectiveSkillSessionToken === null ? "login" : effectiveSkillThreadId === null ? "no-thread" : undefined
            }
            aria-haspopup="dialog"
            disabled={!canWrite || archived || effectiveSkillThreadId === null || effectiveSkillSessionToken === null || !skillTrigger.canOpen}
            badge={skillTrigger.mountedCount}
            onClick={(event) => {
              setSkillKeyboard(event.detail === 0);
              setSkillOpenRequest((n) => n + 1);
            }}
          >
            {mainChat ? <Sparkles aria-hidden className="h-4 w-4" /> : <PenLine aria-hidden className="h-4 w-4" />}
          </ComposerIconButton>
        </span>
      ) : null}
    </>
  );
  const picker = focusedSkill ? (
    <span className="max-w-[30%] truncate text-12 text-muted-foreground" title={focusedSkill}>{focusedSkill}</span>
  ) : (
    <>
      <span className={cn("min-w-0", mainChat && "max-w-[30%]", mainChat && !selectedAgent && "[@container(max-width:28rem)]:hidden")} data-testid="chat-task-workbench-composer-mention-agent">
        <CapabilityPicker
          compact={mainChat}
          toolsRef={mainChat ? toolsRef : undefined}
          listings={agentOptions.status === "ready" ? agentOptions.listings : null}
          status={agentOptions.status === "ready" ? "ready" : agentOptions.status}
          selectedAgentId={selectedAgentId}
          onSelect={(agentId) => onSelectAgent(agentId)}
          onListingsChanged={agentOptions.status === "ready" ? agentOptions.reload : undefined}
          setupTarget={setupTarget}
          disabled={pickerDisabled}
        />
      </span>
      {!mainChat ? skillPanel : null}
    </>
  );

  const firstTask = centered && layout?.noConversations && !initialChatThreadId && !isGuestLocal &&
    canWrite && !archived && !focusedSkill && !reference && !voiceDraftInProgress && !attachOpen && !pickerOpen && !runIsRunning;
  const showExamples = firstTask && !hasDraft && !inputDraft;
  const showDraftHint = firstTask && expandFirstDraft;
  return (
    <>
        {showDraftHint && (
          <p className="mb-3 text-center text-13 leading-relaxed text-muted-foreground" data-testid="first-ai-draft">
            {locale === "zh-CN" ? "检查草稿，确认后再发送。使用 AI 可能消耗额度。" : "Review your draft before sending. AI use may consume credits."}
          </p>
        )}
        {showExamples && <FirstAiExamples onChoose={(text) => {
          if (inputDraft || attach.attachments.length || runIsRunning) return;
          setInputDraft(text);
          setEmptySendHint(false);
          composerInputRef.current?.focus();
        }} />}
        <div
          className={cn(
            chatComposerSurface,
            "flex flex-col shadow-md transition-colors duration-fast",
            // 2026-09-08 人类反馈（真栈截图）「选中的时候，不要有新的边框出来，就保持就可以了」——
            // 去掉 `focus-within:border-primary/60`：聚焦前后外框颜色一致，光标本身就是焦点提示。
            mainChat && "rounded-3xl border-border",
            centered && "peer/composer",
            archived && "bg-disabled",
          )}
          data-testid="chat-task-workbench-composer"
          data-voice-phase={voice.phase}
          onClick={(event) => {
            const target = event.target;
            if (!mainChat || !(target instanceof HTMLElement) || target.tagName !== "DIV") return;
            // Only unused space in the composer, never a child control or a portalled dialog.
            if (target !== event.currentTarget && target.parentElement !== event.currentTarget) return;
            if (window.getSelection()?.isCollapsed !== false) composerInputRef.current?.focus();
          }}
        >
          <div className={cn(
            "flex min-w-0 flex-col",
            mainChat
              ? "gap-2 px-2 py-2 sm:px-2.5"
              : "gap-4 px-3 pb-3 pt-5 sm:px-5",
          )}>
            {pasteBlocked && attach.attachments.length === 0 && (
              <div role="status" data-testid="chat-paste-blocked" className="flex items-center gap-2 px-2 text-12 text-muted-foreground">
                <span className="flex-1">{t("chatComposer.pasteUnavailable")}</span>
                <button type="button" className="rounded-control p-1 transition-colors duration-fast hover:bg-muted" onClick={() => setPasteBlocked(false)}>{t("common.close")}</button>
              </div>
            )}
            {canExitDecision && decisionDraft && (
              <button type="button" data-testid="chat-decision-exit" disabled={voiceDraftInProgress || runIsRunning}
                className="transition-colors duration-fast self-start rounded-control bg-muted px-2 py-1 text-12 text-card-foreground hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  setInputDraft(decisionDraft.before);
                  setDecisionDraft(null);
                  composerInputRef.current?.focus();
                }}>
                {t("chatComposer.leaveDecision")}
              </button>
            )}
            {!showInlineDecision && decision ? <div className="self-start">{decision}</div> : null}
            {/*
              issue #3373 —— 待发附件住进 composer 卡片内部、输入框正上方，视觉上属于
              「我正在写的这条消息」；此前它是浮在卡片上方的一张独立宽卡片，图片没有缩略图、
              点了也不能预览。渲染件换成 `ChatComposerAttachmentStrip`（紧凑 chip + 真实缩略图
              + 点击放大预览），吃的仍是同一个 `attach` 控制器、同一条 pending 队列——
              没有第二份状态（#3346 的缺陷形状），只是换了个渲染。

              归档线程也照样渲染（不再 `archived ? null`），按 #3347 的约定禁用并写出理由：
              一条已归档的线程若还留着没发出去的附件，直接让它凭空消失比禁用更难理解。
            */}
            {attach.attachments.length > 0 || (mainChat && attach.lastRemoved) ? (
              <ChatComposerAttachmentStrip
                ctl={attach}
                compact={mainChat}
                onRemoved={mainChat ? () => composerInputRef.current?.focus() : undefined}
                canRetry={canWrite && !archived}
                disabled={archived || agent.isRunning}
                disabledReason={archived ? t("chatComposer.archivedAttachments") : undefined}
              />
            ) : null}
            {agentOptions.status === "error" ? (
              <span className="text-11 text-destructive" data-testid="copilotkit-v2-agent-options-error">
                {agentOptions.message}
                <button
                  type="button"
                  className="ml-1 underline"
                  data-testid="copilotkit-v2-agent-options-retry"
                  onClick={agentOptions.retry}
                >
                  {t("ui.retry")}
                </button>
              </span>
            ) : null}
            {!isGuestLocal && !focusedSkill && canWrite && !archived && agentOptions.status === "ready" && agentOptions.agents.length === 0
              ? <div ref={setSetupTarget} /> : null}
            {mainChat ? null : editor}
            <div className="min-w-0">
              {mainChat ? skillPanel : null}
              <div className={cn(
                "flex min-w-0 [container-type:inline-size]",
                mainChat ? "relative flex-wrap items-end gap-1" : "items-center justify-between gap-2 sm:gap-3",
              )}>
                {mainChat ? (
                  <>
                    <ChatComposerTools
                      triggerRef={toolsRef}
                      attachmentOpen={attachOpen}
                      disabled={!canWrite || archived}
                    >
                      {fileAndSkill}
                      {showInlineDecision && decisionInTools && decision ? (
                        <div role="group" aria-label={t("chatComposer.taskMode")} className="mt-1 border-t border-border-subtle pt-1">
                          <div className="px-2.5 text-11 text-muted-foreground">{t("chatComposer.taskMode")}</div>
                          {decision}
                        </div>
                      ) : null}
                      <div aria-hidden className="my-1 h-px bg-border-subtle" />
                      {!focusedSkill && !selectedAgent ? (
                        <ComposerIconButton
                          menuItem
                          className="[@container(width>28rem)]:hidden"
                          label={t("chatComposer.autoAssistant")}
                          data-testid="chat-composer-tools-agent"
                          aria-haspopup="listbox"
                          aria-expanded={pickerOpen}
                          disabled={pickerDisabled}
                          onClick={() => setPickerOpen(true)}
                        >
                          <Bot aria-hidden className="h-4 w-4" />
                        </ComposerIconButton>
                      ) : null}
                      {drafts.menu}
                      <ComposerIconButton
                        menuItem
                        label={t("chatComposer.inputDevice")}
                        aria-label={t("chatComposer.inputDevice")}
                        detail={describeVoiceDevice(micDevices.devices, micDevices.selectedDeviceId, locale)}
                        title={t("chatComposer.deviceTitle", { device: describeVoiceDevice(micDevices.devices, micDevices.selectedDeviceId, locale) })}
                        data-testid="chat-task-workbench-composer-mic-devices"
                        aria-haspopup="menu"
                        aria-expanded={deviceOpen}
                        disabled={voiceDisabled}
                        onClick={() => setDeviceOpen(true)}
                      >
                        <Mic aria-hidden className="h-4 w-4" />
                      </ComposerIconButton>
                    </ChatComposerTools>
                    {editor}
                    {picker}
                  </>
                ) : (
                  <div className="relative flex min-w-0 items-center gap-1.5 sm:gap-2.5">
                    {fileAndSkill}
                    {picker}
                  </div>
                )}
                <div className={cn(
                  "ml-auto flex shrink-0 items-center gap-1.5",
                  mainChat ? "max-w-full flex-wrap justify-end gap-1" : "sm:gap-3",
                )}>
                  <LocalVoiceTurnControl
                    enabled={edition === "local"}
                    disabled={!canWrite || archived || runIsRunning || sessionToken === null || attach.attachments.length > 0}
                    inputDraft={inputDraft}
                    voice={voice}
                    send={send}
                    messages={() => agent.messages}
                  />
                  {/* Temporarily hidden:
                  <ChatRealtimeVoiceEntry
                    disabled={!canWrite || archived || agent.isRunning || sessionToken === null}
                    agent={selectedVoiceAgent}
                    resolveThreadId={voiceThread.resolveThreadId}
                    onEnded={voiceThread.onEnded}
                  />
                  */}
                  <ComposerVoiceControl
                    compact={mainChat}
                    toolsRef={mainChat ? toolsRef : undefined}
                    transport={speech.transport}
                    devices={micDevices.devices}
                    selectedDeviceId={micDevices.selectedDeviceId}
                    onSelectDevice={micDevices.select}
                    refreshDevices={micDevices.refresh}
                    status={speech.status}
                    phase={voice.phase}
                    reconnecting={speech.reconnecting}
                    elapsedSeconds={voice.totalSeconds}
                    level={speech.level}
                    disabled={voiceDisabled}
                    onStart={voice.start}
                    onStop={voice.finish}
                    onResume={voice.start}
                    onRequireSession={() => true}
                    autoPause={voice.autoPause}
                    inline={{
                      pause: voice.pause,
                      discard: voice.discard,
                      undo: voice.undo,
                      silenceHint: voice.silenceHint,
                      transcribedChars: voice.transcribedChars,
                      error: speech.error,
                      errorReason: speech.errorReason,
                    }}
                  />
                  <QueueNextTurnAction visible={runIsRunning && inputDraft.trim().length > 0} disabled={sendDisabled || interjectPending} onQueue={() => void sendWhileRunning({ forceQueue: true })} />
                  {(runIsRunning || cancellation.requested) && canWrite && !archived && inputDraft.trim() === "" ? (
                    /* 设计稿：Agent 处理中，发送按钮变为「停止」（同一个位置、同一个锚点）。
                       `data-send-state="running"` 供 e2e 判"是否仍卡在运行中"，不再读 title。
                       2026-09-06：只在输入框为空时是「停止」——一旦用户敲了字，它就是「发送」
                       （运行中走 `sendWhileRunning`），否则 agent 问的「A/B」用户答不了。 */
                    <button
                      type="button"
                      data-testid="copilotkit-v2-send"
                      data-send-state="running"
                      aria-label={cancellation.requested ? t("chatComposer.stopping") : t("chatComposer.stopGeneration")}
                      title={cancellation.requested ? t("chatComposer.awaitStop") : t("chatComposer.stopGeneration")}
                      onClick={() => void cancellation.cancel()}
                      disabled={cancellation.requested || !cancellation.canCancel}
                      className={cn(
                        "flex shrink-0 items-center justify-center rounded-pill transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        mainChat
                          ? "h-9 w-9 bg-primary text-primary-foreground hover:bg-primary-hover disabled:bg-disabled disabled:text-disabled-foreground"
                          : "h-8 w-8 border border-border bg-panel-alt text-card-foreground hover:bg-muted",
                      )}
                    >
                      {cancellation.requested ? <Loader2 aria-hidden className="h-3 w-3 animate-spin" /> : <Square aria-hidden className="h-3 w-3 fill-current" />}
                    </button>
                  ) : (
                    <Button
                      data-testid="copilotkit-v2-send"
                      data-send-state={sendDisabled ? "disabled" : "ready"}
                      type="button"
                      size="icon"
                      variant="primary"
                      className={cn("shrink-0 rounded-pill", mainChat && "h-9 w-9 shadow-none")}
                      disabled={sendDisabled || interjectPending}
                      title={sendDisabledReason ? t(sendDisabledReason) : t("chatComposer.send")}
                      aria-label={t("chatComposer.send")}
                      onClick={() => void (runIsRunning ? sendWhileRunning() : send())}
                    >
                      <ArrowUp aria-hidden className={mainChat ? "h-5 w-5" : "h-4 w-4"} />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
          {mainChat && drafts.detail}
          {attach.hasUploading && !archived ? (
            <ComposerStatusBar
              tone="neutral"
              testId="chat-task-workbench-composer-uploading"
              icon={<Loader2 className="h-4 w-4 animate-spin" />}
              title={t("chatComposer.uploading")}
              description={t("chatComposer.uploadingHint")}
            />
          ) : null}
          <ChildCancellationNotice text={cancellation.childNotice} />
          <QueuedMessagesPanel
            {...serverQueue}
            error={sendDisabledReason === "chatEntry.offline" ? null : serverQueue.error}
            canWrite={canWrite && sendDisabledReason !== "chatEntry.offline"}
          />
        </div>
        {centered ? (
          <div
            className={cn(
              "mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 peer-has-[[aria-expanded=true]]/composer:invisible sm:gap-x-4",
              (hasDraft || voiceDraftInProgress || attachOpen) && "invisible [@media(max-height:520px)]:hidden",
            )}
            data-testid="chat-starter-actions"
          >
            {starterTemplates}
            {showInlineDecision && !decisionInTools ? decision : null}
          </div>
        ) : null}
    </>
  );
}
