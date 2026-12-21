"use client";

import { apiBaseUrl } from "@/lib/api-client";

export type CrossModuleSourceKind =
  | "transcript"
  | "interview"
  | "survey"
  | "attachment"
  | "whiteboard"
  | "chat_message";

export interface DistillModuleInput {
  readonly sourceKind: CrossModuleSourceKind;
  readonly sourceRef: string;
  readonly sourceTitle: string;
  readonly text: string;
  readonly sessionToken?: string | null;
}

export interface DistillModuleOutcome {
  readonly ok: boolean;
  readonly unavailable?: boolean;
  readonly claimsWritten: number;
  readonly mode: "local-edge" | "cloud-personal";
}

function isLocalDesktopRuntime(): boolean {
  if (typeof window === "undefined") return false;
  if (process.env.NEXT_PUBLIC_EDITION === "local") return true;
  const host = window.location.hostname;
  return host === "127.0.0.1" || host === "localhost";
}

function splitCandidateStatements(raw: string, title: string): string[] {
  const cleanedLines = raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, "")
        .replace(/^[-*•]\s*/, "")
        .replace(/^\d+[.)、]\s*/, "")
        .replace(/^\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, "")
        .trim(),
    )
    .filter((line) => line.length >= 10 && line.length <= 260);
  const picks = cleanedLines.slice(0, 5);
  if (picks.length > 0) return picks;
  const fallback = raw.replace(/\s+/g, " ").trim().slice(0, 220);
  return fallback ? [`${title ? `${title}：` : ""}${fallback}`] : [];
}

/**
 * Distills finalized insights from Recording (`/rec`), User Interview (`/itv`),
 * Deep Research (`/research`), Survey (`/studio/survey`), or Whiteboard (`/studio/board`)
 * directly into the user's L1 Personal Brain with full `sourceKind` provenance.
 */
export async function distillModuleInsightsToBrain(
  input: DistillModuleInput,
): Promise<DistillModuleOutcome> {
  const trimmed = input.text.trim();
  if (!trimmed) {
    return { ok: false, claimsWritten: 0, mode: "local-edge" };
  }

  // 1. Desktop / Local Core Edge KG Engine (`POST /_core/kg/ingest`)
  if (isLocalDesktopRuntime()) {
    try {
      const resp = await fetch("/_core/kg/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scopeKind: "personal",
          sourceKind: input.sourceKind,
          sourceRef: input.sourceRef,
          sourceTitle: input.sourceTitle,
          text: trimmed.slice(0, 12_000),
          privacyLock: true,
          useLlm: false,
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          outcome?: { claimsWritten?: number; mergedIntoExisting?: number };
        };
        const written =
          (json.outcome?.claimsWritten ?? 0) + (json.outcome?.mergedIntoExisting ?? 0);
        return {
          ok: true,
          claimsWritten: Math.max(1, written),
          mode: "local-edge",
        };
      }
    } catch {
      // Fall through to standard `/api/knowledge-graph/personal/actions`
    }
  }

  // 2. Standard Cloud / BFF Knowledge Graph Personal Scope (`POST /knowledge-graph/personal/actions`)
  const statements = splitCandidateStatements(trimmed, input.sourceTitle);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (input.sessionToken && input.sessionToken !== "guest-local-offline") {
    headers.Authorization = `Bearer ${input.sessionToken}`;
  }

  let saved = 0;
  const base = apiBaseUrl().replace(/\/+$/, "");
  for (const statement of statements.slice(0, 3)) {
    try {
      const resp = await fetch(`${base}/knowledge-graph/personal/actions`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          basedOnRevision: 0,
          action: {
            type: "createClaim",
            kind: "fact",
            statement,
            sourceKind: input.sourceKind,
            sourceRef: input.sourceRef,
          },
        }),
      });
      // An unsupported write endpoint cannot accept the next statement either.
      if ([404, 405, 501].includes(resp.status)) {
        if (saved) break;
        return { ok: false, unavailable: true, claimsWritten: 0, mode: "cloud-personal" };
      }
      if (resp.ok) saved += 1;
    } catch {
      /* ignore individual network failure */
    }
  }

  return {
    ok: saved > 0,
    claimsWritten: saved,
    mode: "cloud-personal",
  };
}
