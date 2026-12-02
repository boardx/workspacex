/**
 * 项目中枢 R8 —— 项目大脑只读：一个项目的项目记忆（L2）。
 *
 * 判定：`authorize(read.published)` 带 projectId 对着项目对象本身——项目层 = 必须是项目成员（观察者也算，
 * 项目记忆本就是给全体成员的；#4584 起含研究项目 / 用户洞察的两档身份），组织层 = 冻结 / 管理员未提升 / 团队绑定
 * 等既有判定；用同一个决策去 disclose。任一层不过 ⇒ `KG_NOT_VISIBLE`（403，同个人空间：不泄露第二次存在性）。
 * B2-S4：响应多带 `canPromoteToOrg`（组织 lead / admin），项目大脑面板据此决定出不出「记到组织记忆」的入口。
 */
import { knowledgeGraph as KG } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { canPromoteToOrg, orgMembershipOf } from "./read-org-knowledge";
import { authorizeProjectViewer, KgReadError, type KnowledgeReadDeps } from "./read-thread-knowledge";

interface Viewer {
  readonly userId: string;
  readonly orgId: OrgId;
}

export async function getProjectKnowledge(
  deps: KnowledgeReadDeps,
  input: Viewer & { readonly projectId: string },
): Promise<z.infer<typeof KG.knowledgeGraph.getProjectKnowledge.out>> {
  const base = await authorizeProjectViewer(deps, input);
  const guarded = await deps.knowledge.projectKnowledge(input.orgId, input.userId, input.projectId);
  const d = discloseDecided(guarded, base);
  if (!isDisclosed(d)) throw new KgReadError("KG_NOT_VISIBLE");
  // B2-S4：组织 lead / admin 才有「记到组织记忆」的入口（判据的唯一说明处在 read-org-knowledge.ts）。
  return {
    scope: { kind: "project", id: input.projectId }, ...d.payload,
    canPromoteToOrg: canPromoteToOrg(await orgMembershipOf(deps, input)),
  };
}
