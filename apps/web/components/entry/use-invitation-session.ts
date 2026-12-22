"use client";

import type { MessageKey } from "@/lib/i18n/messages";
import { useSession } from "@/components/session/session-provider";
import { SessionReplacementSupersededError } from "@/lib/session-storage-lock";
import { getStoredSessionToken } from "@/lib/api-client";
import type { auth } from "@repo/contracts";

export type InvitationCompletion = "ready" | "session-preserved" | "session-failed";
type AuthenticatedSession = typeof auth.AuthenticatedSession._output;

export const INVITATION_WORKSPACE = "/projects";

/** Keep the server-issued active organization first, including for a just-scanned account. */
export function withPreviousOrganizations(next: AuthenticatedSession, previous: readonly string[]) {
  return { ...next, orgs: [...new Set([...next.orgs, ...previous])] };
}

/** A late activation response must not replace an existing or newly changed account. */
export function useInvitationSession() {
  const current = useSession();
  return async (
    next: AuthenticatedSession,
    initialToken: string | null,
    existingAccount = false,
  ): Promise<InvitationCompletion> => {
    if (!next) return "session-failed";
    if (getStoredSessionToken() !== initialToken ||
      (!existingAccount && initialToken !== null) ||
      (existingAccount && (!initialToken || current.session?.userId !== next.userId))) {
      return "session-preserved";
    }
    try {
      await current.startSession(
        withPreviousOrganizations(next, existingAccount ? current.session?.orgIds ?? [] : []),
        { expectedToken: initialToken },
      );
      if (getStoredSessionToken() !== next.sessionToken) return "session-preserved";
      window.location.assign(INVITATION_WORKSPACE);
      return "ready";
    } catch (error) {
      return error instanceof SessionReplacementSupersededError ? "session-preserved" : "session-failed";
    }
  };
}

export const INVITATION_COMPLETION_KEYS: Record<InvitationCompletion, MessageKey> = {
  ready: "invitation.ready",
  "session-preserved": "invitation.sessionPreserved",
  "session-failed": "invitation.sessionFailed",
};
