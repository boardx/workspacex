import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { safeText } from "./s064-context";
import { inspectPrototype, nodeAnchor } from "./s075-prototype";
import { error, isSubjective, normalized, resolveArtifact, resolveContext, type Resolved } from "./s075-sources";
import { dimensions, type S075Anchor, type Context, type Hypothesis, type Input, type Observation, type Strength, type Unmeasured } from "./s075-types";

const effect = {
  usability: ["任务入口或操作路径需要核查。", "Review reachability and the action path."],
  hierarchy: ["主操作与辅助信息的优先级难以区分。", "The priority of the main action is harder to distinguish."],
  consistency: ["同类元素提供了不同的视觉线索。", "Comparable elements provide different visual cues."],
  accessibility: ["相关内容的识别或操作存在障碍。", "Recognizing or operating the affected element presents a barrier."],
  content: ["呈现方式影响理解页面信息。", "The presentation affects how the page information is understood."],
} as const;
const minimum = { exploration: 3, refinement: 2, final: 1 } as const;
const imageAnchor = (box: Omit<Extract<S075Anchor, { type: "bbox" }>, "type">): S075Anchor => ({ type: "bbox", ...box });

function validAnchor(anchor: S075Anchor, artifact: Resolved) {
  if (anchor.type === "node" && artifact.kind === "wx-prototype") {
    return anchor.frameIndex === artifact.frame.frameIndex && artifact.nodes.some(row => row.nodeId === anchor.nodeId);
  }
  if (anchor.type === "bbox" && artifact.kind === "image") return normalized(anchor);
  return anchor.type === "span" && artifact.kind === "description" && !!anchor.quotedSpan && artifact.description.includes(anchor.quotedSpan);
}

function contextualImpact(row: Observation, context: Context) {
  const base = context.task
    ? context.zh ? `影响主任务「${context.task}」中与该发现相关的环节。` : `This affects the relevant part of the primary task: ${context.task}.`
    : context.zh ? "主任务未指定，影响范围需结合用途确认。" : "The impact depends on the intended task, which has not been specified.";
  const detail = context.lens === "product-fit" && context.criteria.length
    ? context.zh ? `对照已授权的验收项 ${context.criteria.join("、")} 核查。` : `Review against authorized acceptance criteria ${context.criteria.join(", ")}.`
    : context.lens === "human-centered" && context.journeyStage
      ? context.zh ? `对应${context.audience ?? ""}的「${context.journeyStage}」旅程阶段。` : `This concerns the “${context.journeyStage}” journey stage${context.audience ? ` for ${context.audience}` : ""}.`
      : "";
  return [effect[row.dimension][context.zh ? 0 : 1], base, detail].filter(Boolean).join(" ");
}

function inspectOther(artifact: Exclude<Resolved, { kind: "wx-prototype" }>, context: Context) {
  const { zh } = context;
  const findings: Observation[] = [];
  const unmeasured: Unmeasured[] = (["contrast", "target-size", "alt-text"] as const).map(check => ({
    check,
    reason: zh ? "输入缺少对应的精确渲染属性。" : "The artifact does not expose the required rendered properties.",
  }));
  let strength: Strength;
  let preview: { topSalient: { anchor: S075Anchor; rank: number }[]; primaryCtaRank: number | null; method: string };
  if (artifact.kind === "image") {
    const rank = artifact.markers.filter(row => Number.isFinite(row.salienceHint)).sort((a, b) => b.salienceHint! - a.salienceHint!);
    const primary = rank.findIndex(row => row.primaryAction);
    preview = { topSalient: rank.slice(0, 3).map((row, i) => ({ anchor: imageAnchor(row.bbox), rank: i + 1 })),
      primaryCtaRank: primary >= 0 ? primary + 1 : null, method: "inferred" };
    const marker = artifact.markers.find(row => row.primaryAction) ?? artifact.first;
    strength = { anchor: imageAnchor(marker.bbox), what: marker.primaryAction
      ? zh ? "主操作在截图中有可定位的独立区域。" : "The primary action occupies a distinct region in the screenshot."
      : zh ? "截图标注提供了可定位的评审区域。" : "The annotated region is identifiable in the screenshot." };
    const cta = rank[primary];
    if (primary >= 3 && cta) findings.push({ anchor: imageAnchor(cta.bbox), dimension: "hierarchy", heuristicRef: "NNG-H8",
      issue: zh ? "截图标注的主操作排在前三个显著区域之外。" : "The annotated primary action is outside the three most salient regions.",
      impact: "", severity: 2, evidenceKind: "inferred" });
  } else {
    const anchor: S075Anchor = { type: "span", quotedSpan: artifact.span };
    preview = { topSalient: [], primaryCtaRank: null, method: "inferred" };
    strength = { anchor, what: zh ? "描述点明了可引用的界面元素。" : "The description names a specific interface element." };
    if (/(?:没有|缺少|未说明|\b(?:missing|no)\b)/iu.test(artifact.span)) findings.push({ anchor, dimension: "usability",
      heuristicRef: "NNG-H6", issue: zh ? "描述指出该界面元素的信息或操作有缺口。" : "The description identifies a gap in this element’s information or action.",
      impact: "", severity: 2, evidenceKind: "inferred" });
  }
  return { findings, unmeasured, preview, strength, proposed: [] as Observation[], structuralSignals: undefined };
}

function inspect(artifact: Resolved, input: Input, context: Context, specialized: boolean) {
  if (artifact.kind !== "wx-prototype") return inspectOther(artifact, context);
  const { frame, nodes } = artifact;
  const task = nodes.find(row => row.primaryAction);
  const named = nodes.find(row => row.text?.trim() && safeText(row.text) && !isSubjective(row.text));
  const point = task ?? named ?? artifact.first;
  const what = task
    ? context.zh ? "主操作有可单独定位的控件。" : "The primary action is identifiable as its own control."
    : named ? context.zh ? "该元素提供了可读的文字标签。" : "This element provides a readable text label."
      : context.zh ? "原型为该区域保留了独立的结构节点。" : "The prototype gives this region a distinct structural node.";
  return { ...inspectPrototype(input, frame, nodes, artifact.tokens, context, specialized),
    strength: { anchor: nodeAnchor(point, frame), what }, proposed: frame.proposedFindings ?? [], structuralSignals: frame.structuralSignals };
}

function run(input: Input, tools: FixtureToolbox, specialized: boolean) {
  if (!input.stage) return error("STAGE_REQUIRED");
  if (input.maxFindings !== undefined && (input.maxFindings < 1 || input.maxFindings > 25 || !Number.isInteger(input.maxFindings))) return error("INPUT_INVALID");
  const artifact = resolveArtifact(input, tools);
  if ("error" in artifact) return artifact;
  const context = resolveContext(input, tools);
  const { findings, proposed, unmeasured, preview, strength, structuralSignals } = inspect(artifact, input, context, specialized);
  if ([strength, ...findings, ...proposed, ...preview.topSalient].some(row => !validAnchor(row.anchor, artifact))) return error("ANCHOR_UNRESOLVED");

  const hypothesesForResearch: Hypothesis[] = [];
  for (const candidate of proposed) {
    if (safeText(candidate.issue) && isSubjective(candidate.issue)) {
      hypothesesForResearch.push({ statement: candidate.issue.slice(0, 240), suggestedMethod: "usability-test" });
    }
  }

  const ordered = findings.map(row => {
    const wcag = row.heuristicRef.startsWith("WCAG-");
    const severity = specialized && wcag
      ? input.stage === "exploration" ? 2 : input.stage === "final" && row.severity < 3 ? 3 : row.severity
      : row.severity;
    const outOfFocus = !!input.focus?.length && !input.focus.includes(row.dimension);
    const findingId = `F-${fingerprint([artifact.snapshot.ref, row.anchor, row.heuristicRef]).slice(0, 20)}`;
    return { ...row, findingId, severity, impact: contextualImpact(row, context), ...(outOfFocus ? { outOfFocus: true } : {}) };
  }).sort((a, b) => b.severity - a.severity || dimensions.indexOf(a.dimension) - dimensions.indexOf(b.dimension)
    || a.findingId.localeCompare(b.findingId, "en"));

  const selected: typeof ordered = [];
  const deferred: typeof ordered = [];
  const seen = new Set<string>();
  for (const row of ordered) {
    if (seen.has(row.findingId) || row.severity === 0) continue;
    seen.add(row.findingId);
    const insideFocus = !row.outOfFocus || row.dimension === "accessibility" && row.severity >= 3;
    if (insideFocus && row.severity >= (specialized ? minimum[input.stage] : 1) && selected.length < (input.maxFindings ?? 12)) selected.push(row);
    else deferred.push(row);
  }

  const unavailable = context.unreadable.length
    ? context.zh ? ` 无法读取所引用的 ${context.unreadable.join("、")}。` : ` Referenced ${context.unreadable.join(", ")} context was unavailable.` : "";
  unmeasured.push({ check: "responsive", reason: (context.zh
    ? "单一快照不能验证跨视口重排。" : "One snapshot does not verify reflow across viewports.") + unavailable });
  return { schemaVersion: "S075/1", snapshot: artifact.snapshot, stage: input.stage, taskUnstated: !context.task, firstImpression: preview,
    findings: selected, deferred, strengths: [strength], ...(structuralSignals ? { structuralSignals } : {}), unmeasured, hypothesesForResearch };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, specialized); } };
}
export const s075DesignCritiqueLoopback = agent("s075-frozen-critique-v1", true);
export const genericDesignCritiqueBaseline = agent("generic-design-critique-v1", false);
