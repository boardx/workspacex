"use client";

import * as React from "react";
import { isTerminalRunStatus } from "@/lib/agent-run";
import { continueAgentArtifact, listAgentArtifacts, type AgentArtifact } from "./agent-artifacts";
import { readChatAgentRun } from "./read-chat-agent-run";

export interface AgentArtifactVersionOptions {
  readonly threadId: string | null;
  readonly projectId?: string | null;
  readonly sessionToken?: string;
  readonly refreshKey?: string | number;
  readonly canEdit?: boolean;
  readonly onRunStarted?: (runId: string) => void;
  readonly enabled?: boolean;
}

type RequestScope = Pick<AgentArtifactVersionOptions, "threadId" | "projectId" | "sessionToken">;
type Revision = {
  scope: RequestScope;
  artifactId: string;
  name: string;
  version: number;
  draftKey: string;
  signature: string;
  runId: string;
};
type RunNoticeKey = "artifactVersions.accepted" | "artifactVersions.running" | "artifactVersions.paused"
  | "artifactVersions.awaitingPermission" | "artifactVersions.succeeded" | "artifactVersions.failed"
  | "artifactVersions.cancelled";

const EMPTY_ARTIFACTS: readonly AgentArtifact[] = [];

export function useAgentArtifactVersions({
  threadId, projectId, sessionToken, refreshKey, canEdit = false, onRunStarted, enabled = true,
}: AgentArtifactVersionOptions) {
  const scope = React.useMemo(() => ({ threadId, projectId, sessionToken }), [threadId, projectId, sessionToken]);
  const currentScope = React.useRef<RequestScope | null>(scope);
  currentScope.current = scope;
  const runStarted = React.useRef(onRunStarted);
  runStarted.current = onRunStarted;

  const [list, setList] = React.useState<{
    scope: RequestScope; items: readonly AgentArtifact[]; status: "loading" | "ready" | "failed";
  } | null>(null);
  const [selection, setSelection] = React.useState<{ artifactId: string; version: number | null } | null>(null);
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [listRevision, refreshList] = React.useReducer((value: number) => value + 1, 0);
  const [progressRevision, refreshProgress] = React.useReducer((value: number) => value + 1, 0);

  const pendingSubmission = React.useRef<RequestScope | null>(null);
  const [submittingScope, setSubmittingScope] = React.useState<RequestScope | null>(null);
  const [activeRevision, setActiveRevision] = React.useState<Revision | null>(null);
  const [notice, setNotice] = React.useState<{ revision: Revision; key: RunNoticeKey } | null>(null);
  const [progressFailure, setProgressFailure] = React.useState<RequestScope | null>(null);
  const [submissionError, setSubmissionError] = React.useState<{
    scope: RequestScope; draftKey: string; key: "artifactVersions.requestUnconfirmed" | "artifactVersions.adjustInstructions";
  } | null>(null);
  const requestKeys = React.useRef(new Map<string, string>());

  const currentList = list?.scope === scope ? list : null;
  const artifacts = currentList?.items ?? EMPTY_ARTIFACTS;
  const artifact = artifacts.find((item) => item.artifactId === selection?.artifactId) ?? artifacts[0];
  const selected = artifact?.artifactId === selection?.artifactId
    ? artifact?.versions.find((item) => item.version === selection?.version) ?? artifact?.versions.at(-1)
    : artifact?.versions.at(-1);
  const draftKey = artifact && selected ? JSON.stringify([artifact.artifactId, selected.version]) : "";
  const instruction = drafts[draftKey] ?? "";
  const visibleDraft = React.useRef(draftKey);
  visibleDraft.current = draftKey;
  const revision = activeRevision?.scope === scope ? activeRevision : null;
  const submitting = submittingScope === scope;
  const loading = enabled && threadId !== null && (!currentList || currentList.status === "loading");
  const loadFailed = currentList?.status === "failed";
  const count = currentList?.status === "ready" || artifacts.length > 0 ? artifacts.length : null;

  React.useEffect(() => {
    currentScope.current = scope;
    setSelection(null);
    setDrafts({});
    setActiveRevision(null);
    setNotice(null);
    setProgressFailure(null);
    setSubmissionError(null);
    setSubmittingScope(null);
    pendingSubmission.current = null;
    requestKeys.current.clear();
    return () => { if (currentScope.current === scope) currentScope.current = null; };
  }, [scope]);

  React.useEffect(() => {
    if (!enabled || threadId === null) return;
    const abort = new AbortController();
    setList((previous) => ({
      scope,
      items: previous?.scope === scope ? previous.items : EMPTY_ARTIFACTS,
      status: "loading",
    }));
    void listAgentArtifacts(threadId, projectId, sessionToken, abort.signal)
      .then((items) => {
        if (!abort.signal.aborted) setList({ scope, items, status: "ready" });
      })
      .catch(() => {
        if (!abort.signal.aborted) setList((previous) => ({
          scope,
          items: previous?.scope === scope ? previous.items : EMPTY_ARTIFACTS,
          status: "failed",
        }));
      });
    return () => abort.abort();
  }, [enabled, listRevision, projectId, refreshKey, scope, sessionToken, threadId]);

  React.useEffect(() => {
    if (!revision) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      if (!revision) return;
      try {
        const { status } = await readChatAgentRun(revision.runId, sessionToken, abort.signal);
        if (abort.signal.aborted || currentScope.current !== revision.scope) return;
        setProgressFailure(null);
        if (!isTerminalRunStatus(status)) {
          setNotice({ revision, key: status === "paused" ? "artifactVersions.paused"
            : status === "awaiting_tool_permission" ? "artifactVersions.awaitingPermission" : "artifactVersions.running" });
          timer = setTimeout(() => void poll(), 1_500);
          return;
        }

        pendingSubmission.current = null;
        setActiveRevision(null);
        requestKeys.current.delete(revision.signature);
        if (status === "succeeded") {
          setNotice({ revision, key: "artifactVersions.succeeded" });
          setDrafts((previous) => {
            const remaining = { ...previous };
            delete remaining[revision.draftKey];
            return remaining;
          });
          if (visibleDraft.current === revision.draftKey) setSelection({ artifactId: revision.artifactId, version: null });
          refreshList();
        } else {
          setNotice({ revision, key: status === "cancelled" ? "artifactVersions.cancelled" : "artifactVersions.failed" });
          setSubmissionError({ scope: revision.scope, draftKey: revision.draftKey, key: "artifactVersions.adjustInstructions" });
        }
      } catch {
        if (abort.signal.aborted || currentScope.current !== revision.scope) return;
        setProgressFailure(revision.scope);
        timer = setTimeout(() => void poll(), 4_000);
      }
    }

    void poll();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [progressRevision, revision, sessionToken]);

  async function submit() {
    if (!canEdit || !artifact || !selected || !instruction.trim() || pendingSubmission.current === scope || revision) return;
    const signature = JSON.stringify([draftKey, instruction]);
    const requestId = requestKeys.current.get(signature) ?? crypto.randomUUID();
    requestKeys.current.set(signature, requestId);
    pendingSubmission.current = scope;
    setSubmittingScope(scope);
    setSubmissionError(null);
    try {
      const { runId } = await continueAgentArtifact(artifact.artifactId, selected.version, instruction, requestId, sessionToken);
      if (currentScope.current !== scope) return;
      const next = { scope, runId, artifactId: artifact.artifactId, name: artifact.name, version: selected.version, draftKey, signature };
      setActiveRevision(next);
      setNotice({ revision: next, key: "artifactVersions.accepted" });
      runStarted.current?.(runId);
    } catch {
      if (currentScope.current === scope) {
        pendingSubmission.current = null;
        setSubmissionError({ scope, draftKey, key: "artifactVersions.requestUnconfirmed" });
      }
    } finally {
      if (currentScope.current === scope) setSubmittingScope(null);
    }
  }

  return {
    artifacts, artifact, selected, count, loading, loadFailed, draftKey, instruction, submitting, submit,
    revision, sessionToken, canEdit,
    notice: notice?.revision.scope === scope ? notice : null,
    progressFailed: progressFailure === scope,
    submissionError: submissionError?.scope === scope && submissionError.draftKey === draftKey ? submissionError.key : null,
    refreshList, refreshProgress,
    selectArtifact(id: string) {
      if (id !== artifact?.artifactId) setSelection({ artifactId: id, version: null });
    },
    selectVersion(version: number) {
      if (artifact) setSelection({ artifactId: artifact.artifactId, version });
    },
    updateInstruction(value: string) {
      setDrafts((previous) => ({ ...previous, [draftKey]: value }));
    },
  };
}

export type AgentArtifactVersionState = ReturnType<typeof useAgentArtifactVersions>;
