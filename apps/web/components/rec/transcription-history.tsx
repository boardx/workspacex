"use client";
import { useBrowserTitle } from "@/components/system/browser-title";
import { RESOURCE_GRID_CLASS, RESOURCE_PAGE_CLASS } from "@/components/ui/resource-card";

import * as React from "react";
import Link from "next/link";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuItem, DropdownMenuContent, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { ArrowRight, CalendarDays, CircleCheck, Clock3, LayoutGrid, Mic, MoreHorizontal, Pencil, SearchX, Square, Trash2, X } from "lucide-react";
import type { PersonalTranscriptionSegment } from "@/lib/transcript-local-synthesis";
import { readLinkedTranscriptBoards } from "@/lib/transcript-whiteboard-bridge";
import { WorkflowActionButton } from "@/components/research-studio/research-workflow-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StudioHistoryHeader, StudioHistoryFilters, StudioHistoryCard, type HistorySort } from "@/components/studio/studio-history";
import { useOptionalSession } from "@/components/session/session-provider";
import {
  createPersonalTranscription,
  deletePersonalTranscription,
  listPersonalTranscriptions,
  listPersonalTranscriptionTags,
  readPersonalTranscription,
  stopPersonalTranscription,
  updatePersonalTranscriptionContent,
  updatePersonalTranscriptionMetadata,
  type PersonalTranscriptionDetail,
  type PersonalTranscriptionSummary,
} from "@/lib/live-personal-transcriptions";
import type { UiState } from "@/lib/ui-state";
import { openBoardxRealtimeAsr, type BoardxRealtimeAsrHandle } from "@/lib/BoardxRealtimeAsrClient";
import { LiveRecordingError } from "@/lib/live-recording";
import { readTranscriptForRecovery } from "@/lib/transcript-recovery";
import { RealtimeReconnect, isRetryableTranscriptionError, transcriptionFailureReason } from "@/lib/realtime-reconnect";
import type { PersonalTermCorrection, RealtimeAsrFinalEvent, RealtimeAsrStreamState } from "@/lib/realtime-asr.types";
import type { RealtimeAsrFlowState } from "@/lib/realtime-asr-flow";
import { useAudioInputDevices } from "@/lib/use-audio-input-devices";
import type { TranscriptionHistoryItem } from "@/lib/mock/realtime-transcriptions";
import { CreateTranscriptionDialog, type NewTranscriptionDraft } from "./create-transcription-dialog";
import { DeleteTranscriptionDialog } from "./delete-transcription-dialog";
import { EditTranscriptionDialog } from "./edit-transcription-dialog";
import { RealtimeTranscriptionWorkspace } from "./realtime-transcription-workspace";
import { ProjectBreadcrumb } from "@/components/project/project-breadcrumb";
import { linkProjectResource } from "@/lib/live-project-resources";

import { useI18n } from "@/lib/i18n/provider";
import { useEdition } from "@/lib/edition";
import { ApiError } from "@/lib/api-client";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import {
  createGuestTranscription,
  deleteGuestTranscription,
  GUEST_LOCAL_OFFLINE_TOKEN,
  isGuestWorkspaceSession,
  listGuestTranscriptions,
  listGuestTranscriptionTags,
  readGuestTranscription,
  stopGuestTranscription,
  updateGuestTranscriptionContent,
  updateGuestTranscriptionMetadata,
} from "@/lib/guest-workspace-store";

type ActiveTag = string | undefined;

function replaceTranscriptionLocation(sessionId: string | null) {
  const url = new URL(window.location.href);
  url.searchParams.delete("create");
  if (sessionId) url.searchParams.set("session", sessionId);
  else url.searchParams.delete("session");
  window.history.replaceState(window.history.state, "", url);
}

/**
 * 项目中枢 B2-S2 的三个可选入参：
 * - `projectId`：从项目「研究洞察 › 录音转写」带 `?projectId=` 进来；新建成功后 `linkProjectResource`
 *   挂回项目，顶部挂「返回项目」面包屑。
 * - `initialCreateOpen`：`?create=1` 直接打开新建弹窗（项目页「在本项目中新建」）。
 * - `initialSessionId`：`?session=<id>` 直达某条转写（项目页资源列表链过来）——转写没有独立详情路由，
 *   这里在挂载后按 id 读取并进入工作区。
 */
type HistoryProps = {
  uiState: UiState; projectId?: string | null; initialCreateOpen?: boolean; initialSessionId?: string | null;
};

export function TranscriptionHistory(props: HistoryProps) {
  const session = useOptionalSession()?.session;
  // Reset the entire recording lifetime on an identity change, but keep it on token refresh.
  const owner = session ? JSON.stringify([session.currentOrgId, session.userId]) : "anonymous";
  return (
    <PersonalHistory
      key={owner}
      {...props}
      sessionToken={session?.sessionToken ?? null}
      orgId={session?.currentOrgId ?? null}
      userId={session?.userId ?? null}
    />
  );
}

function PersonalHistory({ uiState, projectId = null, initialCreateOpen = false, initialSessionId = null, sessionToken, orgId, userId }:
  HistoryProps & { sessionToken: string | null; orgId: string | null; userId: string | null }) {
  const { t, locale } = useI18n();
  const edition = useEdition();
  const localeRef = React.useRef(locale);
  localeRef.current = locale;
  const [micPermission, setMicPermission] = React.useState<"granted" | "denied" | "prompt" | "unknown">("unknown");
  React.useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.permissions?.query) return;
    let active = true;
    let permStatus: PermissionStatus | null = null;
    const handleChange = () => {
      if (!active || !permStatus) return;
      if (permStatus.state === "granted" || permStatus.state === "denied" || permStatus.state === "prompt") {
        setMicPermission(permStatus.state);
      }
    };
    void navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (!active) return;
        permStatus = status;
        handleChange();
        status.addEventListener?.("change", handleChange);
      })
      .catch(() => {
        // Browsers that do not support microphone permission queries fall back cleanly.
      });
    return () => {
      active = false;
      permStatus?.removeEventListener?.("change", handleChange);
    };
  }, []);
  const isGuest = sessionToken ? sessionToken === GUEST_LOCAL_OFFLINE_TOKEN : isGuestWorkspaceSession(sessionToken);
  const desktopProject = edition === "local" && !isGuest ? projectId : null;
  const [guestFallback, setGuestFallback] = React.useState<"signIn" | "offline">();
  // The list may briefly lag a successful permanent delete, even on a new request.
  const deletedIds = React.useRef(new Set<string>());
  const loadedFilter = React.useRef<{ token: string | null; query: string; tag?: string; desktopProject: string | null } | null>(null);
  const [items, setItems] = React.useState<readonly TranscriptionHistoryItem[]>([]);
  const [listWarning, setListWarning] = React.useState<"rec.history.partial" | "rec.history.loadFailed" | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [operationError, setOperationError] = React.useState<string | null>(null);
  const [listRevision, setListRevision] = React.useState(0);
  const [activeTag, setActiveTag] = React.useState<ActiveTag>();
  const [tagsFailed, setTagsFailed] = React.useState(false);
  const [tagOptions, setTags] = React.useState<readonly string[]>([]);
  // The filter uses exact tag equality on both the server and the guest store.
  const tags = React.useMemo(() => [...new Set(tagOptions)].sort(new Intl.Collator(locale).compare), [tagOptions, locale]);
  const knownTags = React.useMemo(() => new Map(tags.map(tag => [tag, 0] as const)), [tags]);
  const [sort, setSort] = React.useState<HistorySort>("recent");
  const [query, setQuery] = React.useState("");
  const searchQuery = query.trim();
  const filtered = activeTag !== undefined || !!searchQuery;
  const clearFilters = () => { setQuery(""); setActiveTag(undefined); focusSearch(); };
  const historyRef = React.useRef<HTMLElement>(null);
  const focusSearch = () => historyRef.current?.querySelector<HTMLInputElement>('[data-testid="rec-history-search"]')?.focus();
  function restoreCardFocus(event: Event, id: string) {
    event.preventDefault();
    const actions = historyRef.current?.querySelectorAll<HTMLButtonElement>("[data-rec-actions]");
    const trigger = Array.from(actions ?? []).find(button => button.dataset.recActions === id);
    if (trigger) trigger.focus();
    else focusSearch();
  }
  const [createOpen, setCreateOpen] = React.useState(initialCreateOpen);
  const createOpener = React.useRef<HTMLButtonElement | null>(null);
  const openCreate: React.MouseEventHandler<HTMLButtonElement> = (event) => {
    cancelDetailRead();
    createOpener.current = event.currentTarget;
    setCreateOpen(true);
  };
  const [openingId, setOpeningId] = React.useState<string | null>(null);
  const openRequest = React.useRef<AbortController | null>(null);
  function cancelDetailRead() {
    openRequest.current?.abort();
    openRequest.current = null;
    setOpeningId(null);
  }
  React.useEffect(() => () => openRequest.current?.abort(), [sessionToken]);
  const [editItem, setEditItem] = React.useState<TranscriptionHistoryItem | null>(null);
  const [deleteItem, setDeleteItem] = React.useState<TranscriptionHistoryItem | null>(null);
  const [notice, setNotice] = React.useState<{ key: MessageKey; name: string } | null>(null);
  // A background list refresh can change its data source while a note is open.
  // Keep the source on the detail itself so drafts never cross storage boundaries.
  const [activeSession, setActiveSession] = React.useState<(PersonalTranscriptionDetail & { localOnly?: true }) | null>(null);
  const [liveSegments, setLiveSegments] = React.useState<readonly PersonalTranscriptionSegment[]>([]);
  React.useEffect(() => {
    setLiveSegments([]);
  }, [activeSession?.sessionId]);
  const [term, setTerm] = React.useState<{ sessionId: string; correction: PersonalTermCorrection }>();
  const canCorrect = Boolean(sessionToken) && !isGuest && !activeSession?.localOnly;
  const correction = canCorrect && term && term.sessionId === activeSession?.sessionId ? term.correction : undefined;
  const returnFocusId = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (activeSession || loading || !returnFocusId.current) return;
    const links = historyRef.current?.querySelectorAll<HTMLButtonElement>("[data-rec-open]");
    const original = Array.from(links ?? []).find(link => link.dataset.recOpen === returnFocusId.current);
    if (original) original.focus();
    else focusSearch();
    returnFocusId.current = null;
  }, [activeSession, loading]);
  const [streamState, setStreamState] = React.useState<RealtimeAsrStreamState>("idle");
  const [flowState, setFlowState] = React.useState<RealtimeAsrFlowState>("normal");
  const [interimSegment, setInterimSegment] = React.useState("");
  const [streamError, setStreamError] = React.useState<MessageKey | null>(null);
  const [reconnectableError, setReconnectableError] = React.useState(false);
  const [reconnecting, setReconnecting] = React.useState(false);
  const [connectionNotice, setConnectionNotice] = React.useState<MessageKey | null>(null);
  const [inputLevel, setInputLevel] = React.useState(0);
  const micDevices = useAudioInputDevices();
  const streamRef = React.useRef<BoardxRealtimeAsrHandle | null>(null);
  const localAsrRef = React.useRef(false);
  // A cloud note with a local socket has no server-side ASR writer. Keep
  // confirmed text synchronously, including finals delivered during stop().
  const pendingText = React.useRef<{ id: string; original: string; content: string } | null>(null);
  const cloudNote = edition === "local" && !isGuest && !!activeSession?.sessionId.startsWith("personal-transcription-");
  const stoppingRef = React.useRef(false);
  const receivedFinalIdsRef = React.useRef(new Set<string>());
  const generationRef = React.useRef(0);
  const openingRef = React.useRef(false);
  const needsReadback = React.useRef(false);
  const abortRef = React.useRef<AbortController | null>(null);
  const restartRef = React.useRef<() => void>(() => undefined);
  const retryRef = React.useRef<RealtimeReconnect | null>(null);
  if (!retryRef.current) retryRef.current = new RealtimeReconnect(
    () => restartRef.current(),
    () => { setReconnecting(false); setReconnectableError(true); },
  );

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const previous = loadedFilter.current;
    const sameFilter = previous && previous.token === sessionToken && previous.query === searchQuery && previous.tag === activeTag && previous.desktopProject === desktopProject;
    setLoading(!sameFilter);
    if (!sameFilter) setListWarning(null);
    setLoadError(null);
    const input = {
      ...(searchQuery ? { query: searchQuery } : {}),
      ...(activeTag === undefined ? {} : { tag: activeTag }),
    };
    const load = () => loadAllPersonalTranscriptions(input, sessionToken, controller.signal, desktopProject)
      .then((result) => {
        if (!active) return;
        loadedFilter.current = { token: sessionToken, query: searchQuery, tag: activeTag, desktopProject };
        setGuestFallback(undefined);
        setItems(result.items.filter(entry => !deletedIds.current.has(entry.sessionId))
          .map((entry) => toHistoryItem(entry, localeRef.current)));
        setListWarning(result.partial ? "rec.history.partial" : null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (isGuest) {
          loadedFilter.current = { token: sessionToken, query: searchQuery, tag: activeTag, desktopProject };
          setGuestFallback(error instanceof ApiError && error.status === 401 ? "signIn" : "offline");
          setLoadError(null);
          setListWarning(null);
          setItems(listGuestTranscriptions(input).map((entry) => toHistoryItem(entry, localeRef.current)));
          return;
        }
        if (sameFilter && isTemporaryListError(error)) {
          setListWarning("rec.history.loadFailed");
          return;
        }
        loadedFilter.current = null;
        setListWarning(null);
        setLoadError(error instanceof Error ? error.message : "TRANSCRIPTION_LIST_FAILED");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    // Hide mismatched results and cancel older requests immediately. Only delay typing.
    const deferSearch = searchQuery && searchQuery !== previous?.query;
    const timer = deferSearch ? window.setTimeout(() => void load(), 200) : undefined;
    if (!deferSearch) void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeTag, desktopProject, isGuest, listRevision, searchQuery, sessionToken]);

  const tagRequest = React.useRef(0);
  const refreshTags = React.useCallback(async () => {
    const request = ++tagRequest.current;
    try {
      const result = await listPersonalTranscriptionTags(sessionToken, ...(desktopProject ? [desktopProject] : []));
      if (request !== tagRequest.current) return;
      setTags(result.tags);
      setActiveTag(current => current === undefined || result.tags.includes(current) ? current : undefined);
      setTagsFailed(false);
    } catch {
      if (request !== tagRequest.current) return;
      if (isGuest) {
        const localTags = listGuestTranscriptionTags();
        setTags(localTags);
        setActiveTag(current => current === undefined || localTags.includes(current) ? current : undefined);
        setTagsFailed(false);
        return;
      }
      setTagsFailed(true);
    }
  }, [desktopProject, isGuest, sessionToken]);

  React.useEffect(() => {
    const generation = tagRequest;
    void refreshTags();
    return () => { ++generation.current; };
  }, [refreshTags]);

  async function createTranscription(draft: NewTranscriptionDraft) {
    setOperationError(null);
    if (guestFallback) {
      const detail = createGuestTranscription({ name: draft.name, tags: [...draft.tags] });
      setListRevision(current => current + 1);
      setNotice({ key: "rec.notice.created", name: draft.name });
      replaceTranscriptionLocation(detail.sessionId);
      setActiveSession({ ...detail, localOnly: true });
      void refreshTags();
      return;
    }
    const summary = await createPersonalTranscription({
      name: draft.name,
      tags: [...draft.tags],
    }, sessionToken, ...(desktopProject ? [desktopProject] : []));
    // The original owner may have signed out or left while this POST was in flight.
    if (!historyRef.current) return;
    setListRevision(current => current + 1);
    if (projectId && edition === "local" && !summary.sessionId.startsWith("personal-transcription-")) {
      setOperationError("PROJECT_LINK_FAILED");
    } else if (projectId) {
      try {
        await linkProjectResource({ projectId, kind: "personal_transcription", resourceId: summary.sessionId });
      } catch {
        setOperationError("PROJECT_LINK_FAILED");
      }
      if (!historyRef.current) return;
    }
    setNotice({ key: "rec.notice.created", name: draft.name });
    replaceTranscriptionLocation(summary.sessionId);
    setActiveSession({ ...summary, content: "" });
    void refreshTags();
  }

  async function saveMetadata(item: TranscriptionHistoryItem, draft: NewTranscriptionDraft) {
    if (draft.name === item.title && draft.tags.length === item.tags.length &&
        draft.tags.every((tag, index) => tag === item.tags[index])) return;
    if (guestFallback) {
      const updated = updateGuestTranscriptionMetadata(item.id, { name: draft.name, tags: [...draft.tags] });
      if (!updated) throw new Error("TRANSCRIPTION_METADATA_SAVE_FAILED");
      setItems(current => current.map(entry => entry.id === item.id ? toHistoryItem(updated, localeRef.current) : entry));
      setNotice({ key: "rec.notice.updated", name: updated.name });
      setOperationError(null);
      setListRevision((current) => current + 1);
      void refreshTags();
      return;
    }
    const updated = await updatePersonalTranscriptionMetadata(item.id, { name: draft.name, tags: [...draft.tags] }, sessionToken);
    setItems(current => current.map(entry => entry.id === item.id ? toHistoryItem(updated, localeRef.current) : entry));
    setOperationError(null);
    setNotice({ key: "rec.notice.updated", name: updated.name });
    setListRevision((current) => current + 1);
    void refreshTags();
  }

  async function removeTranscription(item: TranscriptionHistoryItem) {
    if (guestFallback) deleteGuestTranscription(item.id);
    else {
      await deletePersonalTranscription(item.id, sessionToken);
      deletedIds.current.add(item.id);
    }
    setOperationError(null);
    setItems((current) => current.filter((entry) => entry.id !== item.id));
    setNotice({ key: "rec.notice.deleted", name: item.title });
    setListRevision(current => current + 1);
    void refreshTags();
  }

  const stoppingHistory = React.useRef(new Set<string>());
  const [stoppingIds, setStoppingIds] = React.useState<ReadonlySet<string>>(new Set());
  async function stopLegacyTranscription(item: TranscriptionHistoryItem) {
    if (stoppingHistory.current.has(item.id)) return;
    cancelDetailRead();
    stoppingHistory.current.add(item.id);
    setStoppingIds(new Set(stoppingHistory.current));
    setOperationError(null);
    try {
      const updated = guestFallback
        ? stopGuestTranscription(item.id)
        : await stopPersonalTranscription(item.id, sessionToken);
      if (updated) {
        setItems(current => current.map(entry => entry.id === item.id ? toHistoryItem(updated, localeRef.current) : entry)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)));
        setNotice({ key: "rec.notice.stopped", name: item.title });
      }
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : "TRANSCRIPTION_STOP_FAILED");
    } finally {
      stoppingHistory.current.delete(item.id);
      setStoppingIds(new Set(stoppingHistory.current));
    }
  }

  async function openTranscription(item: TranscriptionHistoryItem) {
    setOperationError(null);
    openRequest.current?.abort();
    const request = new AbortController();
    openRequest.current = request;
    setOpeningId(item.id);
    try {
      if (guestFallback) {
        const localDetail = readGuestTranscription(item.id);
        if (localDetail) {
          replaceTranscriptionLocation(localDetail.sessionId);
          setActiveSession({ ...localDetail, localOnly: true });
        }
        return;
      }
      const detail = await readPersonalTranscription(item.id, sessionToken, request.signal);
      if (request.signal.aborted) return;
      replaceTranscriptionLocation(detail.sessionId);
      setActiveSession(detail);
    } catch (error) {
      if (!request.signal.aborted) setOperationError(error instanceof Error ? error.message : "TRANSCRIPTION_READ_FAILED");
    } finally {
      if (openRequest.current === request) setOpeningId(null);
    }
  }

  function localAsrErrorKey(reason: string): MessageKey | null {
    if (!localAsrRef.current) return null;
    if (reason === "ASR_NOT_CONFIGURED") return "rec.error.localAsrUnavailable";
    if (reason === "ASR_PROVIDER_UNAVAILABLE") return "rec.error.localDictationFailed";
    return null;
  }

  async function recoverTranscript(id: string, signal: AbortSignal, phase: "reconnect" | "completed") {
    const saved = await readTranscriptForRecovery(id, sessionToken, signal, phase);
    signal.throwIfAborted();
    const draft = pendingText.current;
    if (!draft || draft.id !== id) return saved;
    // A lost PATCH response may already have committed the exact text. Never
    // blindly replace edits made elsewhere while this device was recording.
    if (saved.content !== draft.content && saved.content !== draft.original) throw new Error("TRANSCRIPT_CONFLICT");
    const result = saved.content === draft.content ? saved
      : await updatePersonalTranscriptionContent(id, draft.content, sessionToken, AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
    signal.throwIfAborted();
    if (result.sessionId !== id || result.content !== draft.content) throw new Error("TRANSCRIPT_NOT_SAVED");
    if (pendingText.current === draft) pendingText.current = null;
    return result;
  }

  async function startRealtimeTranscription(automatic = false) {
    if (!activeSession || activeSession.localOnly || streamRef.current || stoppingRef.current || openingRef.current) return;
    const recovering = automatic || reconnectableError || needsReadback.current || !!pendingText.current;
    if (!automatic) { retryRef.current!.begin(); if (!recovering) setConnectionNotice(null); }
    const generation = ++generationRef.current;
    const current = () => generation === generationRef.current;
    const abort = new AbortController();
    abortRef.current = abort;
    localAsrRef.current = false;
    openingRef.current = true;
    let failed = false;
    let captureStarted = false;
    let retryableFailure = false;
    const reportFailure = (reason: string, message = streamErrorKey(reason)) => {
      if (!current() || failed || stoppingRef.current) return;
      failed = true;
      setInputLevel(0);
      setInterimSegment("");
      setStreamState("error");
      streamRef.current = null;
      const localAsrFailure = localAsrErrorKey(reason);
      const retryable = !localAsrFailure && (captureStarted || !pendingText.current) && isRetryableTranscriptionError(reason);
      retryableFailure = retryable;
      needsReadback.current = true;
      setStreamError(localAsrFailure ?? message);
      setReconnecting(retryable);
      if (retryable && captureStarted) setConnectionNotice("rec.error.interrupted");
      if (!retryable) retryRef.current!.cancel();
      else if (!openingRef.current) retryRef.current!.failed(true);
    };
    setStreamError(null);
    setReconnectableError(false);
    setInterimSegment("");
    setFlowState("normal");
    setInputLevel(0);
    receivedFinalIdsRef.current.clear();
    setStreamState("connecting");
    try {
      let original = activeSession.content;
      if (recovering) {
        const saved = await recoverTranscript(activeSession.sessionId, abort.signal, "reconnect");
        if (!current()) return;
        original = saved.content;
        needsReadback.current = false;
        setActiveSession(saved);
      }
      const handle = await openBoardxRealtimeAsr(activeSession.sessionId, {
        sessionToken,
        ...(correction && { correction }),
        signal: abort.signal,
        deviceId: micDevices.selectedDeviceId ?? undefined,
        handlers: {
          onTransport: (transport) => {
            if (current()) localAsrRef.current = edition === "local" && transport === "local";
          },
          onState: (state) => {
            if (!current() || failed || stoppingRef.current) return;
            if (state === "idle") {
              // The server can complete independently, with no local stop click.
              void refreshCompleted(activeSession.sessionId);
              return;
            }
            setStreamState(state);
            if (state === "recording") {
              captureStarted = true;
              setReconnecting(false);
              setStreamError(null);
              retryRef.current!.connected();
            }
          },
          onInterim: (text) => { if (current() && !failed) setInterimSegment(text); },
          onFinal: (event) => {
            if (!current() || failed) return;
            if (receivedFinalIdsRef.current.has(event.segmentId)) return;
            receivedFinalIdsRef.current.add(event.segmentId);
            if (cloudNote && localAsrRef.current && event.text) {
              const content = [pendingText.current?.content ?? original, event.text].filter(Boolean).join(" ");
              pendingText.current = { id: activeSession.sessionId, original, content };
            }
            setInterimSegment("");
            if (event.text.trim()) {
              setLiveSegments((prev) => [
                ...prev,
                {
                  segmentId: event.segmentId,
                  ordinal: event.ordinal,
                  speaker: "Speaker",
                  text: event.text.trim(),
                  startMs: event.startMs,
                  endMs: event.endMs,
                },
              ]);
            }
            setActiveSession((current) => appendFinalEvent(current, event));
          },
          onLevel: (level) => { if (current() && !failed) setInputLevel(level); },
          onFlow: (event) => { if (current() && !failed) setFlowState(event.state); },
          onError: reportFailure,
        },
      });
      if (!current() || failed) { void handle.stop().catch(() => undefined); return; }
      streamRef.current = handle;
    } catch (error) {
      const reason = transcriptionFailureReason(error);
      reportFailure(reason, pendingText.current ? "rec.error.cloudText" : streamErrorKey(error instanceof LiveRecordingError ? error.kind : reason));
    } finally {
      if (current()) {
        openingRef.current = false;
        if (failed && retryableFailure) retryRef.current!.failed(true);
      }
    }
  }
  restartRef.current = () => void startRealtimeTranscription(true);

  function cancelStartup() {
    ++generationRef.current;
    openingRef.current = false;
    abortRef.current?.abort();
    setInputLevel(0);
    setInterimSegment("");
    setFlowState("normal");
    setStreamState("idle");
    setStreamError(null);
    setReconnectableError(false);
  }

  // A completed ASR handshake already confirms persistence. A failed GET
  // leaves the confirmed text readable and the next capture resumable.
  async function refreshCompleted(sessionId: string) {
    const generation = ++generationRef.current;
    const request = new AbortController();
    abortRef.current = request;
    retryRef.current!.cancel();
    streamRef.current = null;
    openingRef.current = false;
    stoppingRef.current = true;
    setStreamState("stopping");
    setReconnecting(false);
    setInterimSegment("");
    setInputLevel(0);
    setActiveSession(current => current?.sessionId === sessionId ? { ...current, status: "idle" } : current);
    try {
      const detail = await recoverTranscript(sessionId, request.signal, "completed");
      if (generation !== generationRef.current) return;
      setActiveSession(current => current?.sessionId === sessionId ? detail : current);
      needsReadback.current = false;
      setStreamError(null);
      setListRevision(value => value + 1);
    } catch {
      if (generation !== generationRef.current) return;
      needsReadback.current = true;
      setStreamError(pendingText.current ? "rec.error.cloudText" : "rec.error.refresh");
    } finally {
      if (generation === generationRef.current) {
        setStreamState("idle");
        stoppingRef.current = false;
      }
    }
  }

  async function stopRealtimeTranscription() {
    if (stoppingRef.current || !activeSession) return;
    retryRef.current!.cancel();
    setReconnecting(false);
    const handle = streamRef.current;
    if (!handle && (openingRef.current || reconnecting)) {
      cancelStartup();
      return;
    }
    const { sessionId } = activeSession;
    if (!handle && activeSession.status !== "recording") return;

    const generation = generationRef.current;
    stoppingRef.current = true;
    setStreamError(null);
    setReconnectableError(false);
    setStreamState("stopping");
    setInputLevel(0);
    try {
      if (handle) await handle.stop();
      else {
        // A legacy recording has no local stream. Its stop response owns the status.
        const updated = activeSession.localOnly ? stopGuestTranscription(sessionId) : await stopPersonalTranscription(sessionId, sessionToken);
        if (!updated) throw new Error("TRANSCRIPTION_STOP_FAILED");
        setActiveSession(current => current?.sessionId === sessionId ? { ...current, ...updated } : current);
        setListRevision(value => value + 1);
        setStreamState("idle");
        stoppingRef.current = false;
        return;
      }
    } catch (error) {
      if (generation !== generationRef.current) return;
      ++generationRef.current;
      setStreamState("error");
      setInterimSegment("");
      if (handle) {
        needsReadback.current = true;
        setActiveSession(current => current?.sessionId === sessionId ? { ...current, status: "idle" } : current);
      }
      setStreamError(!handle ? "rec.error.legacyStop"
        : localAsrErrorKey(transcriptionFailureReason(error)) ??
          (error instanceof Error && error.message === "FINISH_TIMEOUT"
            ? "rec.error.finishTimeout"
            : "rec.error.stopInterrupted"));
      streamRef.current = null;
      stoppingRef.current = false;
      return;
    }
    if (generation === generationRef.current) await refreshCompleted(sessionId);
  }

  async function saveContent(content: string) {
    if (!activeSession) return;
    setStreamError(null);
    try {
      if (activeSession.localOnly) {
        const updated = updateGuestTranscriptionContent(activeSession.sessionId, content);
        if (!updated) throw new Error("TRANSCRIPTION_CONTENT_SAVE_FAILED");
        setActiveSession({ ...updated, localOnly: true });
        setListRevision((current) => current + 1);
        return;
      }
      setActiveSession(await updatePersonalTranscriptionContent(activeSession.sessionId, content, sessionToken));
      pendingText.current = null;
      setListRevision((current) => current + 1);
    } catch {
      throw new Error("TRANSCRIPTION_CONTENT_SAVE_FAILED");
    }
  }

  React.useEffect(() => {
    const generationCounter = generationRef;
    const online = () => retryRef.current!.online();
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      retryRef.current!.cancel();
      ++generationCounter.current;
      abortRef.current?.abort();
      if (!stoppingRef.current) void streamRef.current?.stop().catch(() => undefined);
    };
  }, []);

  // `?session=<id>` 直达：只在挂载时读一次；读不到就留在列表并如实报错。
  const openedLink = React.useRef<string | null>(null);
  const currentSessionId = activeSession?.sessionId;
  React.useEffect(() => {
    if (!initialSessionId || !sessionToken || openedLink.current === initialSessionId) return;
    if (currentSessionId) {
      openedLink.current = initialSessionId;
      return;
    }
    const local = isGuest && readGuestTranscription(initialSessionId);
    if (local) {
      openedLink.current = initialSessionId;
      setActiveSession({ ...local, localOnly: true });
      return;
    }
    const request = new AbortController();
    openRequest.current?.abort();
    openRequest.current = request;
    readPersonalTranscription(initialSessionId, sessionToken, request.signal)
      .then((detail) => {
        if (request.signal.aborted) return;
        openedLink.current = initialSessionId;
        setActiveSession(detail);
      })
      .catch((cause: unknown) => {
        if (request.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 404 && new URL(window.location.href).searchParams.get("session") === initialSessionId) replaceTranscriptionLocation(null);
        setOperationError("TRANSCRIPTION_READ_FAILED");
      });
    return () => request.abort();
  }, [initialSessionId, sessionToken, currentSessionId, isGuest]);

  useBrowserTitle(activeSession?.name || t("navigation.recording"));

  if (activeSession) {
    return <RealtimeTranscriptionWorkspace sessionToken={sessionToken} orgId={orgId} userId={userId} projectId={projectId} liveSegments={liveSegments} localOnly={activeSession.localOnly} signInRequired={guestFallback === "signIn"} projectLinkFailed={operationError === "PROJECT_LINK_FAILED"} session={activeSession} streamState={streamState}
      cloudNote={cloudNote}
      onRetrySave={pendingText.current && !reconnecting && (streamState === "idle" || streamState === "error")
        ? () => void refreshCompleted(activeSession.sessionId) : undefined}
      interimSegment={interimSegment} flowState={flowState} errorMessage={streamError ? t(streamError) : null} errorIdentity={streamError} reconnectableError={reconnectableError}
      reconnecting={reconnecting} connectionNotice={connectionNotice ? t(connectionNotice) : null}
      inputLevel={inputLevel} devices={micDevices.devices} selectedDeviceId={micDevices.selectedDeviceId}
      onSelectDevice={micDevices.select}
      onStart={() => void startRealtimeTranscription()} onStop={() => void stopRealtimeTranscription()}
      onReconnect={() => void startRealtimeTranscription()}
      correction={correction}
      onCorrectionChange={canCorrect ? (rule) => setTerm(rule && { sessionId: activeSession.sessionId, correction: rule }) : undefined}
      onSaveContent={saveContent}
      onRename={async (name) => {
        if (activeSession.localOnly) {
          const updated = updateGuestTranscriptionMetadata(activeSession.sessionId, { name, tags: [...activeSession.tags] });
          if (!updated) throw new Error("TRANSCRIPTION_METADATA_SAVE_FAILED");
          setActiveSession({ ...updated, localOnly: true });
          setListRevision((current) => current + 1);
          return;
        }
        const updated = await updatePersonalTranscriptionMetadata(activeSession.sessionId,
          { name, tags: [...activeSession.tags] }, sessionToken);
        setActiveSession((current) => current?.sessionId === updated.sessionId ? { ...current, name: updated.name, tags: updated.tags } : current);
        setListRevision((current) => current + 1);
      }}
      onBack={() => {
        if (streamRef.current || stoppingRef.current) return;
        if (pendingText.current && !window.confirm(t("rec.workspace.discardCloudText"))) return;
        pendingText.current = null;
        retryRef.current!.cancel();
        cancelStartup();
        needsReadback.current = false;
        setReconnecting(false);
        setConnectionNotice(null);
        returnFocusId.current = activeSession.sessionId;
        replaceTranscriptionLocation(null);
        setTerm(undefined);
        setActiveSession(null);
      }} />;
  }

  return (
    <section ref={historyRef} data-testid="rec-history-page" className="min-h-full bg-background">
      <div className={`${RESOURCE_PAGE_CLASS} flex flex-col gap-4`}>
        <ProjectBreadcrumb projectId={projectId} sub="transcript" className="" />
        <StudioHistoryHeader business={t("rec.business")} title={t("navigation.recording")} description={t(guestFallback ? "rec.history.localGuide" : "rec.history.description")} count={loading || loadError || listWarning ? undefined : items.length} countTestId="rec-history-count" createTestId="rec-create-open" onCreate={openCreate} />
        <div
          data-testid="rec-mic-readiness-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-muted/40 px-3 py-2 text-12 text-muted-foreground"
        >
          <span className="inline-flex min-w-0 flex-1 items-center gap-2">
            <Mic aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              {guestFallback === "signIn" ? t("rec.history.guest")
                : guestFallback ? t("rec.history.localOnly")
                : micPermission === "denied"
                ? t("studioSuite.rec.micBlocked")
                : micDevices.devices.some((d) => d.label.trim().length > 0)
                  ? t("studioSuite.rec.micReadyCount", { count: micDevices.devices.length })
                  : t("studioSuite.rec.micReadyConnect")}
            </span>
          </span>
          {guestFallback === "signIn" ? null : guestFallback ? (
            <Button type="button" size="sm" variant="outline" onClick={() => { setListRevision(value => value + 1); void refreshTags(); }}>
              {t("rec.history.reload")}
            </Button>
          ) : (
            <Button type="button" size="sm" className="h-9 shrink-0 sm:h-7" variant="ghost" onClick={micDevices.refresh} data-testid="rec-mic-refresh">
              {t("studioSuite.rec.checkMic")}
            </Button>
          )}
        </div>
        <StudioHistoryFilters business={t("rec.businessPlural")} prefix="rec-history"
          searchOptions={{ placeholder: t("rec.history.searchScope"), clearLabel: t("rec.history.clearSearch") }}
          tags={tags} selectedTags={activeTag === undefined ? [] : [activeTag]} onTagsChange={(next) => setActiveTag(next[0])} tagMode="single" query={query} onQueryChange={setQuery} sort={sort} onSortChange={setSort} />

        {filtered && !loadError && !loading && items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-12 text-muted-foreground">
            <span aria-live="polite">{!listWarning && t("rec.history.found", { count: items.length })}</span>
            <Button variant="ghost" size="sm" onClick={clearFilters}>{t("rec.history.clear")}</Button>
          </div>
        )}
        {listWarning && <div role="alert" className="flex items-center gap-3 text-sm">{t(listWarning)}<Button variant="outline" onClick={() => { setListRevision(value => value + 1); focusSearch(); }}>{t("rec.history.reload")}</Button></div>}
        {notice && <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-card px-3 py-1 text-13">
          <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
          <p role="status" data-testid="saved" className="min-w-0 flex-1 break-words">{t(notice.key, { name: notice.name })}</p>
          <Button variant="ghost" size="icon" aria-label={t("rec.history.dismiss")} onClick={() => { setNotice(null); focusSearch(); }}>
            <X className="size-4" aria-hidden />
          </Button>
        </div>}
        {tagsFailed && <div role="alert" data-testid="rec-history-tag-error" className="flex flex-wrap items-center gap-3 text-13">
          {t("rec.history.tagsFailed")}
          <Button variant="outline" onClick={() => void refreshTags()}>{t("rec.history.reload")}</Button>
        </div>}
        {operationError && <p role="alert" data-testid="rec-history-api-error" className="rounded-md border border-destructive px-3 py-2 text-12 text-destructive">{t(operationError === "PROJECT_LINK_FAILED" ? "rec.history.projectLinkFailed" : "rec.history.operationFailed")}</p>}
        <HistoryState localOnly={!!guestFallback} openingId={openingId} stoppingIds={stoppingIds}
          uiState={loadError ? "dep-failed" : loading && uiState === "default" ? "loading" : uiState}
          items={sort === "recent" ? items : [...items].reverse()}
          filtered={filtered}
          onRetry={() => { setListRevision((current) => current + 1); if (tagsFailed) void refreshTags(); focusSearch(); }}
          onClearFilters={clearFilters}
          onOpen={(item) => void openTranscription(item)}
          onEdit={item => { cancelDetailRead(); setEditItem(item); }}
          onStop={(item) => void stopLegacyTranscription(item)}
          onDelete={item => { cancelDetailRead(); setDeleteItem(item); }}
        />
      </div>

      <CreateTranscriptionDialog localOnly={!!guestFallback} openerRef={createOpener} open={createOpen} onOpenChange={(open) => {
        setCreateOpen(open);
        if (!open && historyRef.current && new URLSearchParams(window.location.search).has("create")) replaceTranscriptionLocation(null);
      }} onCreate={createTranscription} knownTags={knownTags} />
      {editItem && <EditTranscriptionDialog open onCloseAutoFocus={event => restoreCardFocus(event, editItem.id)} initialName={editItem.title} initialTags={editItem.tags} knownTags={knownTags}
        onOpenChange={(open) => { if (!open) setEditItem(null); }}
        onSave={(draft) => saveMetadata(editItem, draft)} />}
      {deleteItem && <DeleteTranscriptionDialog recording={deleteItem.status === "recording"} open onCloseAutoFocus={event => restoreCardFocus(event, deleteItem.id)} name={deleteItem.title}
        onOpenChange={(open) => { if (!open) setDeleteItem(null); }}
        onConfirm={() => removeTranscription(deleteItem)} />}
    </section>
  );
}

function appendFinalEvent(
  current: PersonalTranscriptionDetail | null,
  event: RealtimeAsrFinalEvent,
): PersonalTranscriptionDetail | null {
  if (!current) return null;
  return { ...current, content: [current.content, event.text].filter(Boolean).join(" ") };
}

function streamErrorKey(reason: string): MessageKey {
  const messages: Readonly<Record<string, MessageKey>> = {
    "CREDIT_REQUIRED": "rec.error.CREDIT_REQUIRED",
    "CREDIT_ACCOUNTING_UNAVAILABLE": "rec.error.CREDIT_ACCOUNTING_UNAVAILABLE",
    "ASR_NOT_CONFIGURED": "rec.error.ASR_NOT_CONFIGURED",
    "QUOTA_EXCEEDED": "rec.error.QUOTA_EXCEEDED",
    "AUDIO_FORMAT_REJECTED": "rec.error.AUDIO_FORMAT_REJECTED",
    "CAPTURE_ALREADY_ACTIVE": "rec.error.CAPTURE_ALREADY_ACTIVE",
    "TICKET_EXPIRED": "rec.error.TICKET_EXPIRED",
    "ASR_PROVIDER_UNAVAILABLE": "rec.error.ASR_PROVIDER_UNAVAILABLE",
    "CONNECTION_FAILED": "rec.error.CONNECTION_FAILED",
    "AUDIO_BACKPRESSURE": "rec.error.AUDIO_BACKPRESSURE",
    "START_TIMEOUT": "rec.error.START_TIMEOUT",
    "FINISH_TIMEOUT": "rec.error.finishTimeout",
    "permission-denied": "rec.error.permission-denied",
    "no-microphone": "rec.error.no-microphone",
    "capture-failed": "rec.error.capture-failed",
  };
  return Object.hasOwn(messages, reason) ? messages[reason]! : "rec.error.default";
}

function HistoryState({
  localOnly, openingId, stoppingIds, uiState, items, filtered, onRetry, onClearFilters, onOpen, onEdit, onStop, onDelete,
}: {
  localOnly: boolean;
  openingId: string | null;
  stoppingIds: ReadonlySet<string>;
  uiState: UiState;
  filtered: boolean;
  onRetry: () => void;
  onClearFilters: () => void;
  items: readonly TranscriptionHistoryItem[];
  onOpen: (item: TranscriptionHistoryItem) => void;
  onEdit: (item: TranscriptionHistoryItem) => void;
  onStop: (item: TranscriptionHistoryItem) => void;
  onDelete: (item: TranscriptionHistoryItem) => void;
}) {
  const { t, locale } = useI18n();
  const dateFormat = React.useMemo(() => new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }), [locale]);
  if (uiState === "loading") {
    return (
      <div data-testid="loading" className={`${RESOURCE_GRID_CLASS} motion-safe:animate-pulse`}>
        {Array.from({ length: 8 }).map((_, index) => <div key={index} className="h-40 rounded-lg bg-muted" />)}
      </div>
    );
  }
  const errorState = uiState === "dep-failed" || uiState === "denied" || uiState === "invalid";
  const errorPanel = errorState ? (
    <div role="alert" data-testid="rec-history-error" className="flex flex-col items-start gap-3 rounded-lg border border-destructive bg-card p-4 text-13 text-destructive sm:flex-row sm:items-center sm:justify-between">
      <p>{t("rec.history.loadFailed")}</p>
      {uiState === "dep-failed" && <WorkflowActionButton variant="outline" onClick={onRetry}>{t("rec.history.reload")}</WorkflowActionButton>}
    </div>
  ) : null;
  if (errorState) return errorPanel;
  if (uiState === "empty" || items.length === 0) {
    const EmptyIcon = filtered ? SearchX : Clock3;
    return (
      <div data-testid="rec-history-empty" className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-lg bg-card p-4 text-center">
        <EmptyIcon aria-hidden className="h-8 w-8 text-muted-foreground" />
        <div><p className="text-14 font-medium">{filtered ? t("rec.history.noMatch") : t("rec.history.empty")}</p><p className="mt-1 text-12 text-muted-foreground">{filtered ? t("rec.history.adjust") : t(localOnly ? "rec.history.localGuide" : "rec.history.begin")}</p></div>
        {filtered ? <WorkflowActionButton variant="outline" onClick={onClearFilters}>{t("rec.history.clear")}</WorkflowActionButton> : null}
      </div>
    );
  }
  return (
    <div data-testid="rec-history-grid" className={RESOURCE_GRID_CLASS}>
      {items.map((item) => <HistoryCard localOnly={localOnly} loading={openingId === item.id} stopping={stoppingIds.has(item.id)}
        dateFormat={dateFormat} key={item.id} item={item} onOpen={onOpen} onEdit={onEdit} onStop={onStop} onDelete={onDelete} />)}
    </div>
  );
}

function HistoryCard({
  localOnly, loading, stopping, dateFormat, item,
  onOpen, onEdit, onStop, onDelete,
}: {
  localOnly: boolean;
  loading: boolean;
  stopping: boolean;
  dateFormat: Intl.DateTimeFormat;
  item: TranscriptionHistoryItem;
  onOpen: (item: TranscriptionHistoryItem) => void;
  onEdit: (item: TranscriptionHistoryItem) => void;
  onStop: (item: TranscriptionHistoryItem) => void;
  onDelete: (item: TranscriptionHistoryItem) => void;
}) {
  const { t } = useI18n();
  const updatedAt = Date.parse(item.updatedAt);
  const pending = item.durationMs === undefined ? item.duration === "00:00" : item.durationMs === 0;
  const [tone, label, hint] = localOnly
    ? ["neutral", t("rec.history.localBadge"), t("rec.history.localGuide")] as const
    : item.status === "recording"
      ? ["warning", t("rec.history.recording"), t("rec.history.activeHint")] as const
      : item.status === "failed"
        ? ["danger", t("rec.history.failed"), t("rec.history.failedHint")] as const
        : pending
          ? ["neutral", t("rec.history.pending"), t("rec.history.startHint")] as const
          : ["neutral", t("rec.history.resume"), t("rec.history.reviewHint")] as const;
  const action = t(stopping ? "rec.workspace.stopping" : "rec.history.open");
  const date = Number.isFinite(updatedAt) ? dateFormat.format(updatedAt) : null;
  const linkedBoards = React.useMemo(() => readLinkedTranscriptBoards(item.id), [item.id]);
  return (
    <StudioHistoryCard testId={`rec-history-card-${item.id}`} title={item.title}
      status={<Badge tone={tone}>{label}</Badge>}
      description={hint} tags={item.tags}
      metadata={<>
        <span className="inline-flex items-center gap-1 tabular-nums" title={t("rec.history.durationLabel", { time: item.duration })}>
          <Clock3 aria-hidden className="size-3.5" />{item.duration}
        </span>
        {date && <time className="inline-flex items-center gap-1 tabular-nums" dateTime={item.updatedAt} title={t("rec.history.updated", { time: date })}>
          <CalendarDays aria-hidden className="size-3.5" />{date}
        </time>}
        {linkedBoards.length > 0 && (
          <Link
            href={linkedBoards[0]!.url}
            data-testid={`rec-history-board-${item.id}`}
            className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-11 font-medium text-primary transition-colors hover:bg-accent"
          >
            <LayoutGrid aria-hidden className="size-3" />
            {t("rec.history.linkedBoardCount", { count: linkedBoards.length })}
          </Link>
        )}
      </>}
      primaryAction={<WorkflowActionButton loading={loading || stopping} data-rec-open={item.id} data-testid={`rec-history-open-${item.id}`}
        variant="outline" aria-label={`${action} · ${item.title}`} onClick={() => onOpen(item)}>
        {action}{!loading && !stopping && <ArrowRight aria-hidden className="size-4" />}
      </WorkflowActionButton>}
      management={
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={stopping}><Button data-rec-actions={item.id} data-testid={`rec-history-more-${item.id}`} size="icon" variant="ghost" aria-label={t("rec.history.more", { name: item.title })}><MoreHorizontal aria-hidden className="h-4 w-4" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {item.status === "recording" && <DropdownMenuItem data-testid={`rec-history-stop-${item.id}`} onSelect={() => onStop(item)}>
              <Square className="size-4" aria-hidden />{t("rec.history.stop")}
            </DropdownMenuItem>}
            <DropdownMenuItem data-testid={`rec-history-edit-${item.id}`} disabled={item.status === "recording"} onSelect={() => onEdit(item)}>
              <Pencil className="size-4" aria-hidden />{t(item.status === "recording" ? "rec.history.stopFirst" : "rec.history.edit")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-testid={`rec-history-delete-${item.id}`} className="text-destructive data-[highlighted]:text-destructive" onSelect={() => onDelete(item)}>
              <Trash2 className="size-4" aria-hidden />{t("rec.history.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
}

export function toHistoryItem(item: PersonalTranscriptionSummary, locale: Locale = DEFAULT_LOCALE): TranscriptionHistoryItem {
  const durationSeconds = Math.floor(item.durationMs / 1_000);
  const hours = Math.floor(durationSeconds / 3_600);
  const minutes = Math.floor(durationSeconds / 60) % 60;
  const seconds = durationSeconds % 60;
  const parts = hours > 0 ? [hours, minutes, seconds] : [minutes, seconds];
  return {
    id: item.sessionId,
    title: item.name,
    project: translate(locale, "studioSuite.rec.personalProject"),
    owner: translate(locale, "studioSuite.rec.ownerMe"),
    ownerInitial: translate(locale, "studioSuite.rec.ownerInitialMe"),
    summary: translate(locale, item.durationMs > 0 ? "studioSuite.rec.summarySaved" : "studioSuite.rec.summaryWaiting"),
    tags: item.tags,
    durationMs: item.durationMs,
    duration: parts.map((part) => String(part).padStart(2, "0")).join(":"),
    updatedAt: item.updatedAt,
    status: item.status,
  };
}

function isTemporaryListError(error: unknown) {
  return error instanceof TypeError || error instanceof ApiError && (error.status >= 500 || [408, 429].includes(error.status));
}

async function loadAllPersonalTranscriptions(
  input: { readonly query?: string; readonly tag?: string },
  sessionToken: string | null,
  signal: AbortSignal,
  desktopProject: string | null,
): Promise<{ items: PersonalTranscriptionSummary[]; partial: boolean }> {
  const items = new Map<string, PersonalTranscriptionSummary>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    let page: Awaited<ReturnType<typeof listPersonalTranscriptions>>;
    try {
      page = await listPersonalTranscriptions(cursor === undefined ? input : { ...input, cursor }, sessionToken, signal, ...(desktopProject ? [desktopProject] : []));
    } catch (cause) {
      signal.throwIfAborted();
      if (items.size && isTemporaryListError(cause)) return { items: [...items.values()], partial: true };
      throw cause;
    }
    signal.throwIfAborted();
    if (page.nextCursor !== null) {
      if (seen.has(page.nextCursor)) throw new Error("TRANSCRIPTION_CURSOR_REPEATED");
      seen.add(page.nextCursor);
    }
    for (const item of page.items) {
      if (!items.has(item.sessionId)) items.set(item.sessionId, item);
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return { items: [...items.values()], partial: false };
}
