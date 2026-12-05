import { designWorkbench } from "@repo/contracts";
import type { FixtureToolbox } from "./fixture-tools";
import { fingerprint } from "./s021-company-evidence";
import { safeText } from "./s064-context";
import type { Box, Context, CritiqueArtifact, Input, Lens, Node } from "./s075-types";

export const error = (code: string) => ({ error: { code } });
const reference = (value: string) => /^[a-zA-Z0-9_:@.-]{1,160}$/u.test(value);
const unique = <T>(rows: T[]): T | undefined => rows.length === 1 ? rows[0] : undefined;
const subjective = /(?:用户|店长|客户)(?:会|一定|肯定)(?:觉得|喜欢|讨厌|困惑)|\b(?:users|customers|visitors) (?:will|would) (?:feel|like|dislike|get confused)\b/iu;
export const isSubjective = (value: string) => subjective.test(value);
const clean = (value?: string) => value?.trim() && safeText(value) && !isSubjective(value) ? value.trim().slice(0, 240) : undefined;
const known = <K extends CritiqueArtifact["kind"]>(tools: FixtureToolbox, id: string, token: K, access: "design.read" | "wx_knowledge_read") =>
  reference(id) && tools.has(access) ? tools.readCritiqueArtifacts(id, access)
    .filter((row): row is Extract<CritiqueArtifact, { kind: K }> => row.kind === token) : [];

export function allNodes(tree: Node[]): Node[] {
  return tree.flatMap(row => [row, ...allNodes(row.children ?? [])]);
}
export function validBox(box: Box) {
  return [box.x, box.y, box.w, box.h].every(Number.isFinite) && box.w > 0 && box.h > 0;
}
export function normalized(box: Box) {
  return validBox(box) && box.x >= 0 && box.y >= 0 && box.x + box.w <= 1 + 1e-9 && box.y + box.h <= 1 + 1e-9;
}

export function resolveArtifact(input: Input, tools: FixtureToolbox) {
  const artifact = input.artifact;
  if (artifact.kind === "figma-url") return error("UNSUPPORTED_ARTIFACT");
  const now = tools.now();
  if (!Number.isFinite(Date.parse(now))) return error("INPUT_INVALID");
  const resolvedAt = new Date(now).toISOString();
  if (artifact.kind === "wx-prototype") {
    if (!reference(artifact.projectId) || !Number.isSafeInteger(artifact.frameIndex) || artifact.frameIndex < 0) return error("INPUT_INVALID");
    const record = unique(known(tools, artifact.versionId, "prototype", "design.read").filter(row => row.value.versionId === artifact.versionId));
    if (!record) return error("ARTIFACT_NOT_FOUND");
    if (record.value.projectId !== artifact.projectId) return error("VERSION_PROJECT_MISMATCH");
    const frame = unique(record.value.frames.filter(row => row.frameIndex === artifact.frameIndex));
    if (!frame || !frame.nodes.length) return error("ARTIFACT_NOT_FOUND");
    const tokens = designWorkbench.DesignTokens.safeParse(record.value.tokens);
    if (!tokens.success) return error("INPUT_INVALID");
    const nodes = allNodes(frame.nodes);
    const first = nodes[0];
    if (!first) return error("ARTIFACT_NOT_FOUND");
    if (new Set(nodes.map(row => row.nodeId)).size !== nodes.length || nodes.some(row => !reference(row.nodeId))) return error("ANCHOR_UNRESOLVED");
    return { kind: artifact.kind, frame, nodes, first, tokens: tokens.data,
      snapshot: { kind: artifact.kind, ref: `${artifact.projectId}@${artifact.versionId}#${artifact.frameIndex}`, resolvedAt } };
  }
  if (artifact.kind === "image") {
    const record = unique(known(tools, artifact.assetVersionId, "image", "wx_knowledge_read")
      .filter(row => row.value.assetVersionId === artifact.assetVersionId));
    if (!record) return error("ARTIFACT_NOT_FOUND");
    const markers = record.value.markers;
    const first = markers[0];
    if (!first || markers.some(row => !normalized(row.bbox))) return error("ANCHOR_UNRESOLVED");
    return { kind: artifact.kind, markers, first, snapshot: { kind: artifact.kind, ref: artifact.assetVersionId, resolvedAt } };
  }
  const description = artifact.text;
  const element = /(?:按钮|标题|输入框|列表|链接|图片|菜单|正文|勾选框|页脚|\b(?:button|heading|input|list|link|image|menu|checkbox|footer|paragraph)\b)/iu;
  if ([...description.trim()].length < 40 || !element.test(description)) return error("DESCRIPTION_TOO_THIN");
  const span = description.split(/(?<=[。！!?？])|\n/u).map(part => part.trim()).find(part => element.test(part) && !!clean(part));
  if (!span) return error("DESCRIPTION_TOO_THIN");
  return { kind: artifact.kind, description, span: span.slice(0, 180), snapshot: { kind: artifact.kind,
    ref: `description-${fingerprint(description).slice(0, 20)}`, resolvedAt } };
}
export type Resolved = Exclude<ReturnType<typeof resolveArtifact>, { error: unknown }>;

export function resolveContext(input: Input, tools: FixtureToolbox): Context {
  const info = input.context;
  const role = tools.critiqueContext()?.role;
  const inferred: Lens = role === "D003" ? "product-fit" : role === "D011" ? "human-centered" : "neutral";
  const lens = input.critiqueLens ?? inferred;
  const unreadable: string[] = [];
  const criteria: string[] = [];
  let journeyStage = clean(info.personaRef?.journeyStage);
  let audience = clean(info.audience);
  if (info.prdRef) {
    const ref = info.prdRef;
    const doc = unique(known(tools, ref.docId, "prd", "wx_knowledge_read").filter(row => row.value.docId === ref.docId));
    if (!doc) unreadable.push("PRD");
    else {
      const requested = ref.acceptanceCriteriaIds ? new Set(ref.acceptanceCriteriaIds) : undefined;
      criteria.push(...doc.value.criteria.filter(row => reference(row.id) && (!requested || requested.has(row.id))).map(row => row.id));
    }
  }
  if (info.personaRef) {
    const ref = info.personaRef;
    const doc = unique(known(tools, ref.docId, "persona", "wx_knowledge_read").filter(row => row.value.docId === ref.docId));
    if (!doc) {
      unreadable.push("persona");
      journeyStage = undefined;
    } else {
      journeyStage = clean(doc.value.journeyStage);
      audience = clean(doc.value.audience) ?? audience;
    }
  }
  return { lens, zh: input.locale === "zh-CN", task: clean(info.primaryTask) ?? "", journeyStage, audience, criteria, unreadable };
}
