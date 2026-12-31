/**
 * PB14（issue #8961，M2 · P0）—— 在本人视图中对照多项目证据（纯函数领域层）。
 *
 * 核心不变量：
 *   1. 逐项目独立取证与去重后再合并（不跨项目写引用边，不把不同项目的证据混入同一项目去重池）；
 *   2. 实体按 `(projectId, kind, normalizeName(name))` 严格作用域消歧：两个项目的同名人物（如「张伟」）
 *      绝不自动合并，保持独立 `scopedEntityKey` 并标注 `hasCrossProjectHomonym: true`；
 *   3. 保留反证与日期：非撤回的 `contradicting` 锚点原样保留；未决矛盾/数值冲突结论（`contested`、
 *      `contradicts` 边或 `statementsConflict`）成对保留，不因查询词更匹配其中一方而丢弃反证；
 *      仅明确 `superseded` 的旧结论由替代关系覆盖（已在活结论过滤层排除）；
 *   4. 无证据明说缺口（`PROJECT_HAS_NO_EVIDENCE`、`NO_MATCH_FOR_QUERY`、`CLAIM_MISSING_PRIMARY_ANCHOR`）；
 *   5. 超 `maxProjectsPerCall` 预算的合法项目逐项列入 `unprocessedProjects` 并给 `truncationNotice`，
 *      严禁把截断结果表述为「没有其他冲突」。
 */
import { knowledgeGraph as KG, type contextPack as CP } from "@repo/contracts";
import type { z } from "zod";
import { claimExpired, claimNotYetEffective } from "./claim-time";
import { statementsConflict } from "./conflict";
import { normalizeName } from "./extraction";
import { lexicalScore, lexicalTokens } from "./recall";

type RetrievalChannel = z.infer<typeof CP.RetrievalChannel>;

export interface ProjectEvidenceSliceObject {
  readonly id: string;
  readonly kind: KG.KgObjectKind;
  readonly name: string;
  readonly aliases: readonly string[];
}

export interface ProjectEvidenceSliceClaim {
  readonly id: string;
  readonly originScope: "project" | "chat_session";
  readonly originThreadId: string | null;
  readonly kind: KG.KgClaimKind;
  readonly statement: string;
  readonly status: z.infer<typeof CP.ClaimStatus>;
  readonly saidAt: string | null;
  readonly createdAt: string;
  readonly dueAt: string | null;
  readonly validFrom: string | null;
  readonly validUntil: string | null;
  readonly todoStatus: KG.KgTodoStatus | null;
  readonly derivedFromClaimId: string | null;
  readonly aboutObjectIds: readonly string[];
  readonly basis: string;
}

export interface ProjectEvidenceSliceEdge {
  readonly srcKind: "object" | "claim";
  readonly srcId: string;
  readonly dstKind: "object" | "claim";
  readonly dstId: string;
  readonly relation: KG.KgRelation;
}

export interface ProjectEvidenceSlice {
  readonly claims: readonly ProjectEvidenceSliceClaim[];
  readonly objects: readonly ProjectEvidenceSliceObject[];
  readonly edges: readonly ProjectEvidenceSliceEdge[];
  readonly anchorsByClaimId: Readonly<Record<string, readonly KG.KgEvidenceAnchor[]>>;
  readonly degradedChannels: readonly RetrievalChannel[];
}

export interface ReadableSelectedProjectMeta {
  readonly projectId: string;
  readonly projectName: string;
  readonly status: "active" | "archived";
  readonly chatAiSourceEnabled: boolean;
}

const ANCHOR_REQUIRED_KINDS: ReadonlySet<KG.KgClaimKind> = new Set([
  "decision",
  "hypothesis",
  "todo",
]);

export function buildScopedEntityKey(
  projectId: string,
  kind: KG.KgObjectKind,
  name: string,
): string {
  const norm = normalizeName(name) || name.trim();
  return `${projectId}:${kind}:${norm}`;
}

export function partitionSelectedReadableProjects(
  readableSelected: readonly ReadableSelectedProjectMeta[],
  maxProjectsPerCall: number,
): {
  readonly coveredProjects: readonly KG.KgComparedProjectRef[];
  readonly unprocessedProjects: readonly KG.KgComparedProjectRef[];
  readonly excludedScopes: readonly KG.KgExcludedProjectScope[];
  readonly truncationNotice: string | null;
} {
  const eligible: KG.KgComparedProjectRef[] = [];
  const excludedScopes: KG.KgExcludedProjectScope[] = [];

  for (const p of readableSelected) {
    if (p.status !== "active") {
      excludedScopes.push({
        projectId: p.projectId,
        projectName: p.projectName,
        reason: "PROJECT_ARCHIVED",
      });
      continue;
    }
    if (!p.chatAiSourceEnabled) {
      excludedScopes.push({
        projectId: p.projectId,
        projectName: p.projectName,
        reason: "AI_SOURCE_DISABLED",
      });
      continue;
    }
    eligible.push({ projectId: p.projectId, projectName: p.projectName });
  }

  const budget = Math.max(1, maxProjectsPerCall);
  const coveredProjects = eligible.slice(0, budget);
  const unprocessedProjects = eligible.slice(budget);
  const truncationNotice =
    unprocessedProjects.length > 0
      ? `还有 ${unprocessedProjects.length} 个已授权项目超出本次检索预算未纳入比较，当前结果不能代表未处理项目没有冲突或相关证据。`
      : null;

  return {
    coveredProjects,
    unprocessedProjects,
    excludedScopes,
    truncationNotice,
  };
}

function dedupeProjectSliceClaims(
  slice: ProjectEvidenceSlice,
  now: Date,
): {
  readonly dedupedClaims: readonly ProjectEvidenceSliceClaim[];
  readonly mergedAnchors: ReadonlyMap<string, readonly KG.KgEvidenceAnchor[]>;
} {
  const activeClaims = slice.claims.filter((c) => {
    const tri = KG.claimTriState(c.status);
    if (tri === null) return false;
    if (c.todoStatus === "dropped") return false;
    if (claimNotYetEffective(c.validFrom, now)) return false;
    if (claimExpired(c.validUntil, now)) return false;
    return true;
  });

  // 同项目内若会话结论已被晋升为项目结论（derived_from 或 basis 相同），保留项目级结论并合并会话锚点与 originThreadId。
  const projectClaims = activeClaims.filter((c) => c.originScope === "project");
  const absorbedSessionIds = new Set<string>();
  const inheritedThreadByProjectClaim = new Map<string, string>();
  const extraAnchorsByProjectClaim = new Map<string, KG.KgEvidenceAnchor[]>();

  const sessionById = new Map(
    activeClaims
      .filter((c) => c.originScope === "chat_session")
      .map((c) => [c.id, c] as const),
  );
  const sessionsByBasis = new Map<string, ProjectEvidenceSliceClaim[]>();
  for (const s of sessionById.values()) {
    const key = s.basis || normalizeName(s.statement);
    sessionsByBasis.set(key, [...(sessionsByBasis.get(key) ?? []), s]);
  }

  for (const pc of projectClaims) {
    const matchedSessions: ProjectEvidenceSliceClaim[] = [];
    if (pc.derivedFromClaimId && sessionById.has(pc.derivedFromClaimId)) {
      matchedSessions.push(sessionById.get(pc.derivedFromClaimId)!);
    }
    const basisKey = pc.basis || normalizeName(pc.statement);
    for (const s of sessionsByBasis.get(basisKey) ?? []) {
      if (!matchedSessions.some((m) => m.id === s.id)) {
        matchedSessions.push(s);
      }
    }
    for (const src of matchedSessions) {
      absorbedSessionIds.add(src.id);
      if (!pc.originThreadId && src.originThreadId && !inheritedThreadByProjectClaim.has(pc.id)) {
        inheritedThreadByProjectClaim.set(pc.id, src.originThreadId);
      }
      const srcAnchors = slice.anchorsByClaimId[src.id] ?? [];
      if (srcAnchors.length > 0) {
        extraAnchorsByProjectClaim.set(pc.id, [
          ...(extraAnchorsByProjectClaim.get(pc.id) ?? []),
          ...srcAnchors,
        ]);
      }
    }
  }

  const dedupedClaims: ProjectEvidenceSliceClaim[] = [];
  const mergedAnchors = new Map<string, readonly KG.KgEvidenceAnchor[]>();

  for (const c of activeClaims) {
    if (c.originScope === "chat_session" && absorbedSessionIds.has(c.id)) continue;
    const inheritedThread = inheritedThreadByProjectClaim.get(c.id) ?? null;
    const normalizedClaim: ProjectEvidenceSliceClaim =
      c.originThreadId === null && inheritedThread !== null
        ? { ...c, originThreadId: inheritedThread }
        : c;
    dedupedClaims.push(normalizedClaim);

    const combined = [
      ...(slice.anchorsByClaimId[c.id] ?? []),
      ...(extraAnchorsByProjectClaim.get(c.id) ?? []),
    ];
    const seen = new Set<string>();
    const uniqueAnchors: KG.KgEvidenceAnchor[] = [];
    for (const a of combined) {
      const k = `${a.stance}:${a.sourceKind}:${a.sourceRef}:${a.segmentId}`;
      if (seen.has(k)) continue;
      seen.add(k);
      uniqueAnchors.push(a);
    }
    mergedAnchors.set(c.id, uniqueAnchors);
  }

  return { dedupedClaims, mergedAnchors };
}

function buildCounterClaimMap(
  claims: readonly ProjectEvidenceSliceClaim[],
  objectsById: ReadonlyMap<string, ProjectEvidenceSliceObject>,
  edges: readonly ProjectEvidenceSliceEdge[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const map = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (a === b) return;
    map.set(a, (map.get(a) ?? new Set()).add(b));
    map.set(b, (map.get(b) ?? new Set()).add(a));
  };

  const liveIds = new Set(claims.map((c) => c.id));
  for (const e of edges) {
    if (
      e.srcKind === "claim" &&
      e.dstKind === "claim" &&
      e.relation === "blocks" &&
      liveIds.has(e.srcId) &&
      liveIds.has(e.dstId)
    ) {
      link(e.srcId, e.dstId);
    }
  }

  for (let i = 0; i < claims.length; i += 1) {
    for (let j = i + 1; j < claims.length; j += 1) {
      const a = claims[i]!;
      const b = claims[j]!;
      const aboutA = a.aboutObjectIds.flatMap((id) => {
        const o = objectsById.get(id);
        return o ? [o.name] : [];
      });
      const aboutB = b.aboutObjectIds.flatMap((id) => {
        const o = objectsById.get(id);
        return o ? [o.name] : [];
      });

      if (
        statementsConflict(
          { kind: a.kind, statement: a.statement, about: aboutA },
          { kind: b.kind, statement: b.statement, about: aboutB },
        )
      ) {
        link(a.id, b.id);
        continue;
      }

      // 若其中一方显式处于 contested 且指向同一项目内实体，成对保留以呈现未决争议
      const sharedEntity = a.aboutObjectIds.some((id) => b.aboutObjectIds.includes(id));
      if (sharedEntity && (a.status === "contested" || b.status === "contested")) {
        link(a.id, b.id);
      }
    }
  }

  return map;
}

export function mergePersonalProjectEvidenceSlices(params: {
  readonly coveredProjects: readonly KG.KgComparedProjectRef[];
  readonly unprocessedProjects: readonly KG.KgComparedProjectRef[];
  readonly excludedScopes: readonly KG.KgExcludedProjectScope[];
  readonly truncationNotice: string | null;
  readonly slicesByProjectId: ReadonlyMap<string, ProjectEvidenceSlice>;
  readonly query?: string;
  readonly now?: Date;
}): KG.KgPersonalProjectEvidenceComparison {
  const now = params.now ?? new Date();
  const rawQuery = params.query?.trim() ?? "";
  const queryOrNull = rawQuery.length > 0 ? rawQuery : null;
  const qTokens = queryOrNull ? lexicalTokens(queryOrNull) : new Set<string>();
  const normQuery = queryOrNull ? normalizeName(queryOrNull) : "";

  const degradedSet = new Set<RetrievalChannel>();
  const rawScopedEntities: Array<Omit<KG.KgProjectScopedEntity, "hasCrossProjectHomonym"> & {
    readonly homonymSignature: string;
  }> = [];
  const items: KG.KgComparedProjectEvidenceItem[] = [];
  const gaps: KG.KgProjectEvidenceGap[] = [];

  for (const proj of params.coveredProjects) {
    const slice = params.slicesByProjectId.get(proj.projectId) ?? {
      claims: [],
      objects: [],
      edges: [],
      anchorsByClaimId: {},
      degradedChannels: [],
    };
    for (const ch of slice.degradedChannels) degradedSet.add(ch);

    const { dedupedClaims, mergedAnchors } = dedupeProjectSliceClaims(slice, now);
    if (dedupedClaims.length === 0) {
      gaps.push({
        projectId: proj.projectId,
        projectName: proj.projectName,
        reason: "PROJECT_HAS_NO_EVIDENCE",
        claimId: null,
        summary: `项目「${proj.projectName}」当前尚无可用的对话或纪要证据记录。`,
      });
      continue;
    }

    // 项目内对象严格按 (projectId, kind, normalizedName) 归并，绝不跨项目合并
    const objectsById = new Map<string, ProjectEvidenceSliceObject>();
    const scopedKeyByObjectId = new Map<string, string>();
    const projectEntitiesByKey = new Map<
      string,
      Omit<KG.KgProjectScopedEntity, "hasCrossProjectHomonym"> & {
        readonly homonymSignature: string;
      }
    >();

    for (const obj of slice.objects) {
      objectsById.set(obj.id, obj);
      const scopedKey = buildScopedEntityKey(proj.projectId, obj.kind, obj.name);
      scopedKeyByObjectId.set(obj.id, scopedKey);
      const sig = `${obj.kind}:${normalizeName(obj.name)}`;
      const existing = projectEntitiesByKey.get(scopedKey);
      if (!existing) {
        projectEntitiesByKey.set(scopedKey, {
          scopedEntityKey: scopedKey,
          objectId: obj.id,
          projectId: proj.projectId,
          projectName: proj.projectName,
          kind: obj.kind,
          name: obj.name,
          aliases: [...new Set(obj.aliases)],
          homonymSignature: sig,
        });
      } else {
        projectEntitiesByKey.set(scopedKey, {
          ...existing,
          aliases: [...new Set([...existing.aliases, ...obj.aliases])],
        });
      }
    }

    const counterMap = buildCounterClaimMap(dedupedClaims, objectsById, slice.edges);

    // 逐项目检索打分（query 为空时返回该项目全部有效结论，按日期倒序；query 非空时按字面/锚点/实体匹配并连带保留反证）
    const directScores = new Map<string, number>();
    for (const c of dedupedClaims) {
      if (queryOrNull === null) {
        directScores.set(c.id, 1);
        continue;
      }
      const anchors = (mergedAnchors.get(c.id) ?? []).filter((a) => !a.revoked);
      const stmtScore = lexicalScore(qTokens, c.statement);
      const anchorScore = anchors.reduce(
        (best, a) => Math.max(best, lexicalScore(qTokens, a.excerpt)),
        0,
      );
      const entityHit = c.aboutObjectIds.some((oid) => {
        const o = objectsById.get(oid);
        if (!o) return false;
        return [o.name, ...o.aliases].some((n) => {
          const nk = normalizeName(n);
          return nk.length >= 2 && (normQuery.includes(nk) || nk.includes(normQuery));
        });
      });
      const combinedScore = Math.max(stmtScore, anchorScore * 0.9) + (entityHit ? 0.15 : 0);
      if (combinedScore >= 0.15) {
        directScores.set(c.id, Number(combinedScore.toFixed(4)));
      }
    }

    if (queryOrNull !== null && directScores.size === 0) {
      gaps.push({
        projectId: proj.projectId,
        projectName: proj.projectName,
        reason: "NO_MATCH_FOR_QUERY",
        claimId: null,
        summary: `在项目「${proj.projectName}」已授权资料中未找到与「${queryOrNull}」匹配的证据，建议补充相关纪要或核实原始会话。`,
      });
      continue;
    }

    // 反证连带保留：命中任一结论时，其同项目未决反证结论一并保留，防止只看单面证据
    const retainedIds = new Set<string>(directScores.keys());
    for (const matchedId of [...directScores.keys()]) {
      for (const counterId of counterMap.get(matchedId) ?? []) {
        retainedIds.add(counterId);
      }
    }

    const usedScopedKeys = new Set<string>();
    const projectItems: KG.KgComparedProjectEvidenceItem[] = [];

    for (const c of dedupedClaims) {
      if (!retainedIds.has(c.id)) continue;
      const triState = KG.claimTriState(c.status);
      if (triState === null) continue;

      const liveAnchors = (mergedAnchors.get(c.id) ?? []).filter((a) => !a.revoked);
      const supportingAnchors = liveAnchors.filter((a) => a.stance === "supporting");
      const contradictingAnchors = liveAnchors.filter((a) => a.stance === "contradicting");

      if (ANCHOR_REQUIRED_KINDS.has(c.kind) && supportingAnchors.length === 0) {
        gaps.push({
          projectId: proj.projectId,
          projectName: proj.projectName,
          reason: "CLAIM_MISSING_PRIMARY_ANCHOR",
          claimId: c.id,
          summary: `项目「${proj.projectName}」中的结论「${c.statement.slice(0, 48)}」缺少未撤回的原话支持锚点，需补充原始依据。`,
        });
      }

      const scopedEntityKeys = [
        ...new Set(
          c.aboutObjectIds
            .map((oid) => scopedKeyByObjectId.get(oid))
            .filter((k): k is string => k !== undefined),
        ),
      ];
      for (const k of scopedEntityKeys) usedScopedKeys.add(k);

      const counterClaimIds = [...(counterMap.get(c.id) ?? [])]
        .filter((cid) => retainedIds.has(cid))
        .sort();

      const score = directScores.get(c.id) ?? 0.1;
      const channels: RetrievalChannel[] =
        queryOrNull === null
          ? ["claim"]
          : directScores.has(c.id)
            ? ["fts", "claim"]
            : ["claim"];

      projectItems.push({
        claimId: c.id,
        projectId: proj.projectId,
        projectName: proj.projectName,
        originScope: c.originScope,
        originThreadId: c.originThreadId,
        kind: c.kind,
        statement: c.statement,
        status: c.status,
        triState,
        saidAt: c.saidAt ?? c.createdAt,
        createdAt: c.createdAt,
        dueAt: c.dueAt,
        validFrom: c.validFrom,
        validUntil: c.validUntil,
        todoStatus: c.todoStatus,
        scopedEntityKeys,
        supportingAnchors,
        contradictingAnchors,
        counterClaimIds,
        channels,
        score,
      });
    }

    projectItems.sort(
      (a, b) =>
        b.score - a.score ||
        b.saidAt.localeCompare(a.saidAt) ||
        a.claimId.localeCompare(b.claimId),
    );
    items.push(...projectItems);

    for (const [k, ent] of projectEntitiesByKey.entries()) {
      if (usedScopedKeys.has(k) || queryOrNull === null) {
        rawScopedEntities.push(ent);
      }
    }
  }

  // 统计跨项目同名同类型实体（如两个项目的 person:张伟），标注消歧提示且绝不合并
  const projectsByHomonymSig = new Map<string, Set<string>>();
  for (const ent of rawScopedEntities) {
    projectsByHomonymSig.set(
      ent.homonymSignature,
      (projectsByHomonymSig.get(ent.homonymSignature) ?? new Set()).add(ent.projectId),
    );
  }

  const entities: KG.KgProjectScopedEntity[] = rawScopedEntities.map(
    ({ homonymSignature, ...rest }) => ({
      ...rest,
      hasCrossProjectHomonym: (projectsByHomonymSig.get(homonymSignature)?.size ?? 0) >= 2,
    }),
  );

  return {
    dataAsOf: now.toISOString(),
    query: queryOrNull,
    coveredProjects: [...params.coveredProjects],
    unprocessedProjects: [...params.unprocessedProjects],
    truncationNotice: params.truncationNotice,
    excludedScopes: [...params.excludedScopes],
    degradedChannels: [...degradedSet],
    entities,
    items,
    gaps,
  };
}
