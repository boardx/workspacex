/**
 * Phase 18 F09 —— 读知识：本会话知识面板、结论来源抽屉、每轮回答下方的「已记下 N 条」。
 *
 * 原始消息沿用 chat 的 `resolveVisibility`。项目结论还需通过同一份项目大脑读权限判定。
 * 知识是从这个会话里抽出来的，能看会话 ⇔ 能看它的知识；内容经守卫读路径，交出同一个判定才拿得到。
 *
 * 「不存在」与「看不见」对外同一个出口（KG_THREAD_NOT_FOUND / KG_CLAIM_NOT_FOUND）：
 * 分开了就能用来探测别人会话 / 结论是否存在（同 chat.controller 的 ThreadNotVisibleError 处理）。
 */
import type { knowledgeGraph as KG } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { ThreadFacts } from "../../domain/chat/thread-visibility";
import { AuthzUnavailableError, resolveVisibility, type ResolveVisibilityDeps } from "../chat/resolve-visibility";
import { authorize } from "../identity/authorize";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import type { KnowledgeReadPort, KnowledgeThreadRef } from "./ports";

export type KgReadErrorCode = "KG_THREAD_NOT_FOUND" | "KG_CLAIM_NOT_FOUND" | "KG_NOT_VISIBLE";

export class KgReadError extends Error {
  constructor(readonly code: KgReadErrorCode) {
    super(code);
  }
}

export interface KnowledgeReadDeps extends ResolveVisibilityDeps {
  readonly knowledge: KnowledgeReadPort;
}

interface Viewer {
  readonly userId: string;
  readonly orgId: OrgId;
}

/** 项目大脑、推理与来源共用项目层读取判定，由身份层解析工作坊和通用项目身份。 */
export async function authorizeProjectViewer(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly projectId: string },
): Promise<PermissionDecision> {
  let decision: PermissionDecision;
  try {
    decision = await authorize(
      { repo: deps.repo, ids: deps.ids },
      {
        userId: input.userId,
        orgId: input.orgId,
        projectId: input.projectId,
        object: { kind: "project", id: input.projectId },
        action: "read.published",
      },
    );
  } catch {
    throw new AuthzUnavailableError();
  }
  if (!decision.allowed) throw new KgReadError("KG_NOT_VISIBLE");
  return decision;
}

interface VisibleThread {
  readonly facts: ThreadFacts;
  readonly ref: KnowledgeThreadRef;
  readonly base: PermissionDecision;
}

export async function visibleThread(deps: KnowledgeReadDeps, viewer: Viewer, threadId: string): Promise<VisibleThread> {
  let facts: ThreadFacts | null;
  try {
    facts = await deps.chat.findThreadFacts(viewer.orgId, threadId);
  } catch {
    // 与 resolveVisibility 同一条纪律：判定依赖读不到 ⇒ 拒绝并报 503，不是 500，也不是放行。
    throw new AuthzUnavailableError();
  }
  if (facts === null) throw new KgReadError("KG_THREAD_NOT_FOUND");
  const outcome = await resolveVisibility(deps, { ...viewer, projectId: facts.projectId, threadId });
  if (outcome.kind !== "allow") throw new KgReadError("KG_THREAD_NOT_FOUND");
  return { facts, ref: { threadId, projectId: facts.projectId }, base: outcome.base };
}

function reveal<T>(guarded: Guarded<T>, base: PermissionDecision, code: KgReadErrorCode): T {
  const d = discloseDecided(guarded, base);
  if (!isDisclosed(d)) throw new KgReadError(code);
  return d.payload;
}

/** U-6：个人线程、或项目里的「仅自己」线程 ⇒ 仅你可见；其余 ⇒ 会话成员可见。 */
function visibilityOf(facts: ThreadFacts): KG.KgVisibility {
  return facts.projectId === null || facts.visibilityScope === "private" ? "owner_only" : "thread_members";
}

export async function getThreadKnowledge(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly threadId: string },
): Promise<z.infer<typeof KG.knowledgeGraph.getThreadKnowledge.out>> {
  const t = await visibleThread(deps, input, input.threadId);
  const data = reveal(await deps.knowledge.threadKnowledge(input.orgId, input.userId, t.ref), t.base, "KG_THREAD_NOT_FOUND");
  const isOwner = t.facts.createdBy === input.userId;
  // 项目中枢 R7：「记到项目大脑」——项目线程，且调用者是创建者或本项目引导师（同 R5 分享的判据）。
  let canPromoteToProject = false;
  if (t.facts.projectId !== null) {
    if (isOwner) canPromoteToProject = true;
    else {
      const m = await deps.repo.findProjectMembership(input.userId, t.facts.projectId, input.orgId);
      canPromoteToProject = m?.projectRole === "facilitator";
    }
  }
  return {
    scope: { kind: "chat_session", id: input.threadId },
    ...data,
    // uc-18-3 R5：只有会话所有者能编辑；其他看得到会话的成员只读。
    canEdit: isOwner,
    // uc-18-4 E2：「存入个人空间」只在个人线程出现。
    canPromote: isOwner && t.facts.projectId === null,
    canPromoteToProject,
    visibility: visibilityOf(t.facts),
  };
}

export async function getClaimSources(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly claimId: string },
): Promise<z.infer<typeof KG.knowledgeGraph.getClaimSources.out>> {
  const route = await deps.knowledge.claimRoute(input.orgId, input.userId, input.claimId);
  if (route === null) throw new KgReadError("KG_CLAIM_NOT_FOUND");
  if (route.scopeKind === "personal") return personalClaimSources(deps, input, route.scopeId);
  if (route.scopeKind === "project") return projectClaimSources(deps, input, route.scopeId);
  if (route.scopeKind !== "chat_session") throw new KgReadError("KG_CLAIM_NOT_FOUND");
  let t: VisibleThread;
  try {
    t = await visibleThread(deps, input, route.scopeId);
  } catch (e) {
    if (e instanceof KgReadError) throw new KgReadError("KG_CLAIM_NOT_FOUND");
    throw e;
  }
  const guarded = await deps.knowledge.claimSources(input.orgId, input.userId, input.claimId, t.ref);
  if (guarded === null) throw new KgReadError("KG_CLAIM_NOT_FOUND");
  return reveal(guarded, t.base, "KG_CLAIM_NOT_FOUND");
}

/**
 * F12：个人空间（L1）结论的来源——「引用可点回会话 A 原消息」。
 * 只有本人看得到（别人的个人空间与不存在同一个出口）；证据消息逐个会话重新判可见性，
 * 只返回现在还看得到的会话里的那些（会话被删 / 被移出项目后，它的原话不再从 L1 漏出来）。
 */
async function personalClaimSources(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly claimId: string },
  ownerId: string,
): Promise<z.infer<typeof KG.knowledgeGraph.getClaimSources.out>> {
  if (ownerId !== input.userId) throw new KgReadError("KG_CLAIM_NOT_FOUND");
  return evidenceThreadSources(deps, input);
}

/**
 * 项目中枢 R9：项目记忆（L2）结论的来源——「项目大脑里这条是从哪场对话来的」。
 * 只有项目成员看得到（非成员与不存在同一个出口，同 `getProjectKnowledge` 的成员门）；
 * 证据消息逐个会话重新判可见性，只返回现在还看得到的会话里的那些（同个人空间那条：
 * 会话被删 / 成员被移出项目后，它的原话不再从 L2 漏出来）。
 */
async function projectClaimSources(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly claimId: string },
  projectId: string,
): Promise<z.infer<typeof KG.knowledgeGraph.getClaimSources.out>> {
  let base: PermissionDecision;
  try {
    base = await authorizeProjectViewer(deps, { ...input, projectId });
  } catch (error) {
    if (error instanceof KgReadError && error.code === "KG_NOT_VISIBLE") {
      throw new KgReadError("KG_CLAIM_NOT_FOUND");
    }
    throw error;
  }
  const visible = await visibleEvidenceThreads(deps, input);
  const result = await deps.knowledge.claimSources(input.orgId, input.userId, input.claimId,
    { projectId }, visible.map(({ ref }) => ref.threadId));
  if (result === null) throw new KgReadError("KG_CLAIM_NOT_FOUND");
  return reveal(result, base, "KG_CLAIM_NOT_FOUND");
}

async function visibleEvidenceThreads(deps: KnowledgeReadDeps, input: Viewer & { readonly claimId: string }) {
  const visible: VisibleThread[] = [];
  for (const threadId of await deps.knowledge.claimEvidenceThreads(input.orgId, input.userId, input.claimId)) {
    try {
      visible.push(await visibleThread(deps, input, threadId));
    } catch (e) {
      if (!(e instanceof KgReadError)) throw e;
    }
  }
  return visible;
}

async function evidenceThreadSources(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly claimId: string },
): Promise<z.infer<typeof KG.knowledgeGraph.getClaimSources.out>> {
  const visible = await visibleEvidenceThreads(deps, input);
  if (visible.length === 0) throw new KgReadError("KG_CLAIM_NOT_FOUND");
  // 披露判定用第一个可见会话的；其余会话已在上面逐个判过，只作为证据范围传下去。
  const guarded = await deps.knowledge.claimSources(input.orgId, input.userId, input.claimId, visible[0]!.ref, visible.map((t) => t.ref.threadId));
  if (guarded === null) throw new KgReadError("KG_CLAIM_NOT_FOUND");
  return reveal(guarded, visible[0]!.base, "KG_CLAIM_NOT_FOUND");
}

export async function getTurnMemory(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly threadId: string; readonly messageId: string },
): Promise<z.infer<typeof KG.knowledgeGraph.getTurnMemory.out>> {
  const t = await visibleThread(deps, input, input.threadId);
  return reveal(await deps.knowledge.turnMemory(input.orgId, input.userId, t.ref, input.messageId), t.base, "KG_THREAD_NOT_FOUND");
}

/** issue #4180：一条消息自己刚被抽取出的新结论——发送下方「已记下：{摘要}·撤销」。 */
export async function getMessageExtraction(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly threadId: string; readonly messageId: string },
): Promise<z.infer<typeof KG.knowledgeGraph.getMessageExtraction.out>> {
  const t = await visibleThread(deps, input, input.threadId);
  return reveal(await deps.knowledge.messageExtraction(input.orgId, input.userId, t.ref, input.messageId), t.base, "KG_THREAD_NOT_FOUND");
}
