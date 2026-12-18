/**
 * phase-18 F09 —— 「记忆」面板的纯投影函数与界面用词（非 mock，产品路由与预览共用）。
 *
 * 这些函数原本写在 `lib/mock/knowledge-graph.ts` 里（UI 先行原型阶段只有 mock 一个调用方）。
 * 面板接上真实数据后，产品路由 `/chat` 的 import 闭包**不许**够得到 `lib/mock/`
 * （`lint:ui-wiring`），所以把它们搬到这里；mock 文件原样 re-export，预览与既有单测不变。
 * 定义只有这一份。
 *
 * 用词以 `requirements/06-user-experience.md` R5 用词表为准：界面说「记忆 / 记下的一条 /
 * 人和事」，不说内部术语（见 `KG_BANNED_USER_FACING_WORDS`）。三态与可见范围文案取契约单源
 * `KG_TRI_STATE_LABEL_ZH` / `KG_VISIBILITY_LABEL_ZH`，这里不另建映射表。
 */
import {
  claimTriState,
  KG_CLAIM_KIND_DISPLAY_ORDER,
  KG_CLAIM_KIND_LABEL_ZH,
  KG_GRAPH_VIEW_MAX_NODES,
  KG_OBJECT_KIND_LABEL_ZH as CONTRACT_OBJECT_KIND_LABEL_ZH,
  KG_TRI_STATE_LABEL_ZH,
  type KgClaim,
  type KgClaimKind,
  type KgObjectKind,
  type KgTriState,
} from "@repo/contracts/chat-knowledge-graph";
import type { ThreadKnowledge } from "@/lib/knowledge-graph-api";

/* ── 「记下的一条」按类型显示：文案只在契约里一份（#4361 起后端给模型的记忆清单也用它；#4343 的目标 / 偏好在那里） ──── */
export { KG_CLAIM_KIND_LABEL_ZH };

export const KG_CLAIM_KIND_LABEL_EN: Record<KgClaimKind, string> = {
  decision: "Decisions",
  goal: "Goals",
  preference: "Preferences",
  fact: "Facts",
  hypothesis: "Hypotheses",
  todo: "To-dos",
  risk: "Risks",
};

export function claimKindLabel(kind: KgClaimKind, locale?: string): string {
  return locale === "en" ? KG_CLAIM_KIND_LABEL_EN[kind] : KG_CLAIM_KIND_LABEL_ZH[kind];
}

/**
 * 按类型分组 / 计数的先后（会话记忆面板、/brain 与「你记得我什么」共用这一份）：决定最先，其次本人的目标、偏好，
 * 再是事实……漏排一个类型 = 那一类永远不渲染（#4343 之前的五值表就会这样吞掉目标）；单测拿契约枚举逐项核对。
 * 定义在契约 `KG_CLAIM_KIND_DISPLAY_ORDER`（#4361 起单源），这里只是别名。
 */
export const KG_CLAIM_KIND_ORDER: readonly KgClaimKind[] = KG_CLAIM_KIND_DISPLAY_ORDER;

/* ── 「人和事」按类型显示（用词表：实体 → 人物 / 公司 / 项目 / …），界面不出现「实体」字样 ── */
export const KG_OBJECT_KIND_LABEL_ZH: Record<KgObjectKind, string> = CONTRACT_OBJECT_KIND_LABEL_ZH;

export const KG_OBJECT_KIND_LABEL_EN: Record<KgObjectKind, string> = {
  person: "Person",
  organization: "Organization",
  project: "Project",
  product: "Product",
  concept: "Concept",
  term: "Term",
  metric: "Metric",
  event: "Event",
};

export function objectKindLabel(kind: KgObjectKind, locale?: string): string {
  return locale === "en" ? KG_OBJECT_KIND_LABEL_EN[kind] : KG_OBJECT_KIND_LABEL_ZH[kind];
}

/** 全部禁用词（R5 用词表的内部术语）——单测用它扫界面上渲染出来的文字，确保说人话。 */
export const KG_BANNED_USER_FACING_WORDS = ["实体", "结论", "三态", "晋升", "本体", "L0", "L1"] as const;

/** 记下的按 kind 分组，`superseded`（triState 为 null）不渲染（uc-18-3 R7）。 */
export function groupClaimsByKind(
  input: KgClaim[],
  locale?: string,
): { kind: KgClaimKind; label: string; claims: KgClaim[] }[] {
  return KG_CLAIM_KIND_ORDER
    .map((kind) => ({
      kind,
      label: claimKindLabel(kind, locale),
      claims: input.filter((c) => c.kind === kind && claimTriState(c.status) !== null),
    }))
    .filter((g) => g.claims.length > 0);
}

/** 三态统计（头部计数徽标） */
export function countByTriState(input: KgClaim[]): Record<KgTriState, number> {
  const acc: Record<KgTriState, number> = { pending: 0, confirmed: 0, conflict: 0 };
  for (const c of input) {
    const tri = claimTriState(c.status);
    if (tri) acc[tri] += 1;
  }
  return acc;
}

/** 图视图会画出来的节点数：人和事（`claimCount = 0` 的孤立项不渲染，uc-18-5 A1）+ 可见的记下的条目。 */
export function graphNodeCount(data: Pick<ThreadKnowledge, "objects" | "claims">): number {
  return (
    data.objects.filter((o) => o.claimCount > 0).length +
    data.claims.filter((c) => claimTriState(c.status) !== null).length
  );
}

export function isGraphOversize(data: Pick<ThreadKnowledge, "objects" | "claims">): boolean {
  return graphNodeCount(data) > KG_GRAPH_VIEW_MAX_NODES;
}

export interface KnowledgeGraphCluster {
  /** 稳定 key：`object-<kind>` / `claim-<triState>`，也是 testid 后缀 */
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly variant: "object" | "claim";
  readonly tone: KgTriState | "object";
}

/**
 * 超限（> `KG_GRAPH_VIEW_MAX_NODES`）时的簇视图（uc-18-3 R3-1 / E4）：人和事按类型聚成簇、
 * 记下的条目按三态聚成簇，每簇只画一个节点 + 计数，不硬画满几百个节点。
 * 顺序固定（先人和事、后记下的），空簇不出现。
 */
export function clusterKnowledgeGraph(data: Pick<ThreadKnowledge, "objects" | "claims">): KnowledgeGraphCluster[] {
  const objectCounts = new Map<KgObjectKind, number>();
  for (const o of data.objects) {
    if (o.claimCount === 0) continue;
    objectCounts.set(o.kind, (objectCounts.get(o.kind) ?? 0) + 1);
  }
  const clusters: KnowledgeGraphCluster[] = [];
  for (const kind of Object.keys(KG_OBJECT_KIND_LABEL_ZH) as KgObjectKind[]) {
    const count = objectCounts.get(kind) ?? 0;
    if (count > 0) {
      clusters.push({ key: `object-${kind}`, label: KG_OBJECT_KIND_LABEL_ZH[kind], count, variant: "object", tone: "object" });
    }
  }
  const tri = countByTriState(data.claims);
  for (const t of ["pending", "confirmed", "conflict"] as const) {
    if (tri[t] > 0) clusters.push({ key: `claim-${t}`, label: KG_TRI_STATE_LABEL_ZH[t], count: tri[t], variant: "claim", tone: t });
  }
  return clusters;
}

export { KG_GRAPH_VIEW_MAX_NODES };
