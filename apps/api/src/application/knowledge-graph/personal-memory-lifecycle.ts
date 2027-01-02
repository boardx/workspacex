/**
 * PB10（issue #8947，UC-PB-02 / I-PB-9）—— 个人记忆「暂停读写」开关与直接「忘掉这条」应用层用例。
 *
 * - `getPersonalMemorySetting` / `setPersonalMemorySetting`：先过 `requireOwnPersonalSpace`（当前组织有效成员），
 *   写动作强制 `actorKind === "human"`（Agent 身份拒绝 `KG_ACTOR_NOT_HUMAN`）。
 * - `forgetPersonalClaim`：支持直接忘掉本人个人空间的任意活条目（含无来源会话的手动条目），写入 `user_forgotten`
 *   墓碑并返回受影响的私聊来源条目与已同步撤回的项目共享副本项目列表。
 */
import type { knowledgeGraph as KG } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";
import { KgHumanActionError } from "./ports";
import { requireOwnPersonalSpace } from "./profile";
import type { PersonalMemoryLifecyclePort } from "./profile-ports";
import type { KnowledgeReadDeps } from "./read-thread-knowledge";

interface Viewer {
  readonly userId: string;
  readonly orgId: OrgId;
}

export async function getPersonalMemorySetting(
  deps: KnowledgeReadDeps & { readonly lifecycle: PersonalMemoryLifecyclePort },
  input: Viewer,
): Promise<KG.KgPersonalMemorySetting> {
  await requireOwnPersonalSpace(deps, input);
  const paused = await deps.lifecycle.getPaused(input.orgId, input.userId);
  return { paused };
}

export async function setPersonalMemorySetting(
  deps: KnowledgeReadDeps & { readonly lifecycle: PersonalMemoryLifecyclePort },
  input: Viewer & { readonly actorKind: "human" | "agent"; readonly paused: boolean },
): Promise<KG.KgPersonalMemorySetting> {
  if (input.actorKind !== "human") throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  await requireOwnPersonalSpace(deps, input);
  const paused = await deps.lifecycle.setPaused(input.orgId, input.userId, input.paused);
  return { paused };
}

export async function forgetPersonalClaim(
  deps: KnowledgeReadDeps & {
    readonly lifecycle: PersonalMemoryLifecyclePort;
    readonly newId: (prefix: "act") => string;
  },
  input: Viewer & { readonly actorKind: "human" | "agent"; readonly claimId: string },
): Promise<KG.KgForgetPersonalClaimResult> {
  if (input.actorKind !== "human") throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  await requireOwnPersonalSpace(deps, input);
  return deps.lifecycle.forget(input.orgId, input.userId, {
    actionId: deps.newId("act"),
    claimId: input.claimId,
  });
}
