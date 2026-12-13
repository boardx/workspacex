/**
 * `adminAuditRead` -- organization admin audit read (I-8 / O-04).
 *
 * ## Admins are **not** superusers, and this port does not turn them into one
 *
 * Three boundaries; missing any one turns this port into a master key:
 *
 *   1. **Only this path**. Normal read paths (`getThread`) still deny admins without a project role --
 *      this file does not change that; it only opens a separate **audited** door.
 *   2. **Content for project layer, count only for personal layer**. The personal layer is closed to
 *      everyone, admins included.
 *   3. **Every read is audited, and audit precedes content**. If audit cannot be written, no content
 *      is returned (`AUDIT_SINK_UNAVAILABLE`) -- "readable" and "must be audited" are one atomic action.
 *
 * ## Relationship with phase-00 F03 (looks contradictory, but isn't)
 *
 * F03 asserts that admins are denied on `/identity/content/read` (403 / ADMIN_NOT_SUPERUSER), while
 * this file asserts that admins receive content on the **audit port** (200). Both holding at once is
 * the exact shape of O-04: admins have no **routine read**, only an **audited audit read**.
 * ⚠ `domain.md` I-8 explicitly notes that the earlier draft assertion "403 without project role" is
 *   **deprecated** -- testing against the old draft would produce a green test in the wrong direction.
 *
 * ## Ordering: write audit first, then fetch content
 *
 * Reversing the order (read then log) means any logging failure produces an unrecorded access with
 * nothing reporting it. R4 A1 permits this read precisely because it is recorded -- so recording is
 * a precondition, not a cleanup step.
 */
import { chat as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { OrgRole } from "../../domain/identity/roles";
import type { DecisionIdFactory, IdentityRepository } from "../identity/ports";
import type { ProvenanceWriter } from "../provenance/ports";
import { decideAdminAuditRead } from "../../domain/chat/thread-visibility";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import type { ChatRepository } from "./ports";

export type AdminAuditReadResult = z.infer<typeof C.operations.adminAuditRead.out>;

/** Not an org admin. `compliance` also fails here -- D-U3 grants the audit chain, not project content reads. */
export class NotOrgAdminError extends Error {
  constructor() {
    super("not_org_admin");
  }
}

export interface AdminAuditReadDeps {
  readonly repo: IdentityRepository;
  readonly chat: ChatRepository;
  readonly provenance: ProvenanceWriter;
  /** Decisions need an ID to be traceable (I-8: "the event is queryable by the project lead"). */
  readonly ids: DecisionIdFactory;
}

export interface AdminAuditReadInput {
  readonly adminId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly threadId: string;
  readonly layer: "project" | "personal";
}

/**
 * Only `admin` passes.
 *
 * ⚠ Deliberately **excludes** `compliance`: D-U3 grants compliance officers the audit chain itself,
 *   not project content, as already asserted in phase-00's `admin-boundary-deny.test.ts`.
 */
function isAuditReader(role: OrgRole | null): boolean {
  return role === "admin";
}

export async function adminAuditRead(
  deps: AdminAuditReadDeps,
  input: AdminAuditReadInput,
): Promise<AdminAuditReadResult> {
  const { repo, chat, provenance } = deps;
  const { adminId, orgId, projectId, threadId, layer } = input;

  const membership = await repo.findOrgMembership(adminId, orgId);
  // ⚠ Deliberately does **not** check project role -- this is O-04: admins are not required to hold a project role.
  //   Adding an "or has a project role" bypass would merge audit read with routine read.
  const decision = decideAdminAuditRead({
    decisionId: deps.ids.next(),
    orgRole: membership?.orgRole ?? null,
    teamId: membership?.teamId ?? null,
  });
  if (!decision.allowed) throw new NotOrgAdminError();

  // Audit first. No try/catch: swallowing failures would turn "every access is recorded" into
  // "every access is recorded unless the sink happens to fail".
  const auditEventId = await provenance.append({
    orgId,
    type: "admin-project-access",
    actorId: adminId,
    // Target is the **project**, not the thread: project leads ask "who is reading my project",
    // and recording per thread would turn that question into a scan across all thread IDs.
    target: { kind: "project", id: projectId },
    detail: { threadId, layer, surface: "chat.adminAuditRead" },
  });

  if (layer === "personal") {
    // Personal layer: **count, and only count**. Message bodies are never loaded --
    // the most reliable way to omit a field from a response is never loading it into memory (same as F03).
    //
    // ⚠ Semantic note: I-9 makes every chat thread project-layer, so "personal layer" in the chat
    //   context means "this audit may only learn volume, not content". The contract's `layer` param
    //   has no finer chat-side definition yet; implemented per the assertable part of I-8.
    return { messages: [], itemCount: await chat.countMessages(orgId, threadId), auditEventId };
  }

  const guarded = await chat.findMessages(orgId, threadId);
  // Thread does not exist. The audit event is already written -- attempting to audit-read a nonexistent thread is itself worth logging.
  if (guarded === null) return { messages: [], itemCount: null, auditEventId };
  const disclosed = discloseDecided(guarded, decision);
  if (!isDisclosed(disclosed)) throw new NotOrgAdminError();
  return {
    messages: disclosed.payload.map((row) => ({
      id: row.id,
      authorKind: row.authorKind,
      agentId: row.agentId,
      skill: null,
      thinkingSummary: null,
      badges: [],
      citations: [],
      toolCallSummary: null,
      card: row.body,
    })),
    // Project layer omits count: returning both content and count would make "personal layer returns count only"
    // look like a partial response rather than a **different kind** of answer.
    itemCount: null,
    auditEventId,
  };
}
