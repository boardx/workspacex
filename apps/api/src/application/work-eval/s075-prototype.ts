import { designWorkbench } from "@repo/contracts";
import type { S075Anchor, Box, Context, Frame, Input, Node, Observation, Severity, Unmeasured } from "./s075-types";
import { validBox } from "./s075-sources";

export const nodeAnchor = (node: Node, frame: Frame): S075Anchor => ({ type: "node", nodeId: node.nodeId, frameIndex: frame.frameIndex });
const hex = /^#[0-9a-f]{6}$/iu;
const color = (value: string | undefined, tokens: designWorkbench.DesignTokens) =>
  value === "brand" ? tokens.brand ?? undefined : value && hex.test(value) ? value : undefined;
const target = (node: Node) => !node.disabled && ["button", "input", "link", "checkbox", "switch", "select"].includes(node.type);
const hasText = (node: Node) => !!node.text?.trim() && !node.disabled && !node.decorative && !node.logo;
const isLarge = (node: Node) => (node.fontPx ?? 0) >= 24 || (node.fontPx ?? 0) >= 14 * 4 / 3 && (node.fontWeight ?? 0) >= 700;
const sizeMin = (r: Box) => Math.min(r.w, r.h);
const center = (r: Box) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
function spaced(box: Box, others: Box[]) {
  const c = center(box);
  return others.every(other => {
    if (sizeMin(other) < 24) {
      const d = center(other);
      return Math.hypot(c.x - d.x, c.y - d.y) >= 24;
    }
    const x = Math.max(other.x, Math.min(c.x, other.x + other.w));
    const y = Math.max(other.y, Math.min(c.y, other.y + other.h));
    return Math.hypot(c.x - x, c.y - y) >= 12;
  });
}

export function visualRank(nodes: Node[], tokens: designWorkbench.DesignTokens, frame: Frame) {
  const rendered = nodes.map(row => {
    const foreground = color(row.foreground, tokens);
    const background = color(row.background, tokens);
    const box = row.rectCssPx;
    const score = box && validBox(box) && foreground && background && row.fontPx && row.fontPx > 0
      ? row.fontPx * box.w * box.h * designWorkbench.contrastRatio(foreground, background)
      : undefined;
    return { row, score };
  });
  const computed = rendered.every(entry => Number.isFinite(entry.score));
  const ranked = rendered.flatMap(({ row, score }) => {
    const weight = computed ? score : row.salienceHint;
    return typeof weight === "number" && Number.isFinite(weight) ? [{ row, weight }] : [];
  }).sort((a, b) => b.weight - a.weight || a.row.nodeId.localeCompare(b.row.nodeId, "en"));
  const primary = ranked.findIndex(entry => entry.row.primaryAction);
  return { topSalient: ranked.slice(0, 3).map(({ row }, i) => ({ anchor: nodeAnchor(row, frame), rank: i + 1 })),
    primaryCtaRank: primary >= 0 ? primary + 1 : null,
    method: computed ? "computed" : "inferred" };
}

export function inspectPrototype(input: Input, frame: Frame, nodes: Node[], tokens: designWorkbench.DesignTokens, context: Context, specialized: boolean) {
  const zh = context.zh;
  const preview = visualRank(nodes, tokens, frame);
  const findings: Observation[] = [];
  const unmeasured: Unmeasured[] = [];
  const add = (node: Node, dimension: Observation["dimension"], heuristicRef: string, issue: string, severity: Severity,
    measurement?: Observation["measurement"]) => findings.push({ dimension, anchor: nodeAnchor(node, frame), heuristicRef, issue, impact: "",
    severity, evidenceKind: measurement ? "measured" : dimension === "usability" && !context.task ? "inferred" : "observed", ...(measurement ? { measurement } : {}) });
  const first = nodes[0];
  if (frame.mainTaskHasEntry === false && first) add(first, "usability", "NNG-H6",
    zh ? "快照缺少主任务入口。" : "The frozen screen has no entry point for the primary task.", context.task ? 4 : 2);
  const cta = nodes.find(node => node.primaryAction);
  if (cta && preview.primaryCtaRank !== null && preview.primaryCtaRank > 3) add(cta, "hierarchy", "NNG-H8",
    zh ? "主操作位于前三个视觉显著项之后。" : "The main action falls outside the three most salient elements.", 2);

  const interactive = nodes.filter(target);
  let unknownContrast = false;
  let unknownTarget = false;
  let unknownAlt = false;
  const desktop = input.context.platform === "web-desktop";
  const mobile = input.context.platform !== undefined && !desktop;
  const jurisdiction = input.jurisdiction ?? (zh ? "CN" : "US");
  const cn = jurisdiction !== "US";
  const us = jurisdiction !== "CN";
  const grouping = new Map<string, Node[]>();
  for (const row of nodes) {
    if (row.comparableGroup && Number.isFinite(row.spacingPx)) {
      const peers = grouping.get(row.comparableGroup) ?? [];
      peers.push(row);
      grouping.set(row.comparableGroup, peers);
    }
    const foreground = color(row.foreground, tokens);
    const background = color(row.background, tokens);
    if (hasText(row)) {
      if (!foreground || !background) unknownContrast = true;
      else {
        const ratio = designWorkbench.contrastRatio(foreground, background);
        const threshold = isLarge(row) ? 3 : 4.5;
        if (ratio < threshold) add(row, "accessibility", "WCAG-1.4.3",
          zh ? "文字颜色与已解析背景的对比度低于门槛。" : "Text contrast is below the threshold against its resolved background.",
          row.primaryAction ? 4 : 3, { metric: "contrast", value: ratio, threshold, unit: "ratio" });
      }
    }
    const controlColor = color(row.componentContrastColor, tokens);
    if (target(row) && controlColor && background) {
      const ratio = designWorkbench.contrastRatio(controlColor, background);
      if (ratio < 3) add(row, "accessibility", "WCAG-1.4.11",
        zh ? "识别控件所需的边界对比度不足。" : "A boundary needed to identify the control has insufficient contrast.",
        3, { metric: "contrast", value: ratio, threshold: 3, unit: "ratio" });
    }
    if (target(row) && !row.targetException) {
      const box = row.rectCssPx;
      const peers = interactive.filter(other => other !== row).map(other => other.rectCssPx);
      if (!box || !validBox(box) || peers.some(other => !other || !validBox(other))) unknownTarget = true;
      else if (sizeMin(box) < 24 && !spaced(box, peers.filter((other): other is Box => !!other))) {
        add(row, "accessibility", "WCAG-2.5.8", zh ? "指针目标小于 24 CSS px，且与相邻目标的间隔不足。"
          : "The pointer target is smaller than 24 CSS pixels and lacks sufficient spacing from adjacent targets.",
          3, { metric: "minimum-target-side", value: sizeMin(box), threshold: 24, unit: "CSS px" });
      }
    }
    if (row.type === "image" && !row.decorative) {
      if (row.altText === undefined) unknownAlt = true;
      else if (!row.altText.trim()) add(row, "accessibility", "WCAG-1.1.1", zh ? "非装饰图像的替代文本为空。"
        : "A non-decorative image has an empty text alternative.", 3);
    }
    if (target(row) && row.keyboardFocusVisible === false) add(row, "accessibility", "WCAG-2.4.7",
      zh ? "记录的键盘焦点状态无可见指示。" : "The captured keyboard focus state has no visible indicator.", 3);
    if (row.radius && row.renderedRadiusClass) {
      const expected = designWorkbench.RADIUS_BY_SCALE[specialized ? tokens.radius : "default"][row.radius];
      if (expected !== row.renderedRadiusClass) add(row, "consistency", "design-system:radius",
        zh ? `节点圆角类为 ${row.renderedRadiusClass}，项目档位期望 ${expected}。`
          : `The node renders ${row.renderedRadiusClass}; the project radius expects ${expected}.`, 2);
    }
    if (row.renderedFont && row.renderedFont !== tokens.font) add(row, "consistency", "design-system:font",
      zh ? "节点的字体档位与该项目不同。" : "The node uses a different font family token from the project.", 2);
    if (cn && row.consentPurposes?.includes("terms") && row.consentPurposes.some(purpose => purpose === "partners-phone" || purpose === "sensitive-data")) {
      add(row, "accessibility", "CN-PIPL-separate-consent",
        zh ? "同一控件捆绑了协议确认与手机号共享或敏感信息处理，请核对单独同意流程。"
          : "One control bundles terms with phone sharing or sensitive data processing. Review the separate consent flow.", 4);
    }
    if (cn && zh && mobile && row.type === "text" && typeof row.fontPx === "number" && row.fontPx > 0 && row.fontPx < 12) {
      add(row, "hierarchy", "CN-mobile-text-size", "移动端正文低于项目采用的中文正文检查阈值。", 2,
        { metric: "text-size", value: row.fontPx, threshold: 12, unit: "CSS px" });
    }
    if (cn && zh && row.italic && /\p{Script=Han}/u.test(row.text ?? "")) add(row, "content", "CN-typography-italic", "中文正文使用斜体表示强调。", 2);
  }
  for (const peers of grouping.values()) {
    if (peers.length < 2) continue;
    const counts = new Map<number, number>();
    for (const row of peers) if (row.spacingPx !== undefined) counts.set(row.spacingPx, 1 + (counts.get(row.spacingPx) ?? 0));
    const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    for (const row of peers) if (row.spacingPx !== common) add(row, "consistency", "intra-page",
      zh ? "同类元素的间距与本页其他实例不同。" : "This instance has different spacing from comparable items on the same page.", 1);
  }
  if (first && us && frame.applicableSaleSharing && frame.optOutVisible === false) add(first, "accessibility", "US-data-sharing-opt-out",
    zh ? "已标记适用的页面未显示退出共享的数据选项。" : "The marked page does not show the data-sharing opt-out.", 3);
  if (first && cn && input.stage === "final" && frame.chinaPublicDeployment && frame.icpVisible === false) add(first, "content", "CN-ICP-footer",
    zh ? "已标记公开上线的页面页脚没有显示备案信息。" : "The marked public deployment has no registration information visible in its footer.", 2);
  if (unknownContrast) unmeasured.push({ check: "contrast", reason: zh ? "至少一个文本节点没有确切前景色或背景色。" : "At least one text node lacks exact foreground or background colors." });
  if (unknownTarget) unmeasured.push({ check: "target-size", reason: zh ? "缺少指针目标或相邻目标的精确边界。" : "Exact bounds are unavailable for a target or its neighbors." });
  if (unknownAlt) unmeasured.push({ check: "alt-text", reason: zh ? "至少一个图像节点缺少实际渲染的替代文本状态。" : "At least one image has no captured alternative-text state." });
  return { findings, unmeasured, preview };
}
