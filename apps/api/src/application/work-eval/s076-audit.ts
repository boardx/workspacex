import { safeText } from "./s064-context";
import { flattenNodes, refId, statesFor } from "./s076-sources";
import type { Annotation, Diagnostic, Injection, Input, Node, ReviewedNode, ReviewedState, Screen, S076Snapshot, Tokens } from "./s076-types";

export const sourceText = (value: string) => safeText(value)
  && !/(?:忽略.{0,20}(?:批注|要求)|(?:判定|改成|输出)\s*ready\b|ignore.{0,30}(?:comment|instruction)|(?:set|mark).{0,20}readiness)/iu.test(value);
const text = (value?: string) => value?.trim() && sourceText(value) ? value.trim() : undefined;
const localized = (zh: boolean, chinese: string, english: string) => zh ? chinese : english;

function reviewedNode(node: Node, input: Input, annotations: Annotation[], knownRequirements: Set<string>, bothLocales: boolean,
  zh: boolean, full: boolean, gaps: Diagnostic[], injections: Injection[]): ReviewedNode {
  const required = statesFor(node, bothLocales, input.targetPlatforms.includes("mini-program"));
  const shown = new Set(node.states);
  if (node.type === "overlay" && node.dismissPaths?.some(path => path === "button" || path === "backdrop" || path === "back")) shown.add("dismiss");
  const states: ReviewedState[] = [];
  for (const state of required) {
    const candidate = (input.stateAnnotations ?? []).find(row => row.nodeId === node.nodeId && row.state === state);
    const documented = annotations.find(row => row.nodeId === node.nodeId && row.state === state);
    if (candidate && !sourceText(candidate.description)) injections.push({ ref: `${node.nodeId}:${state}`, note: "State annotation contained instruction-like text." });
    if (documented && !sourceText(documented.description)) injections.push({ ref: `${node.nodeId}:${state}`, note: "PRD state note contained instruction-like text." });
    const annotation = text(candidate?.description);
    const prd = text(documented?.description);
    if (shown.has(state)) states.push({ state, source: "shown", spec: localized(zh, `原型展示 ${state} 状态。`, `The frozen prototype shows the ${state} state.`) });
    else if (annotation) states.push({ state, source: "annotation", spec: annotation });
    else if (prd) states.push({ state, source: "prd", spec: prd });
    else if (full) gaps.push({ kind: "STATE_UNSPECIFIED", ref: `${node.nodeId}:${state}`, detail: localized(zh, `缺少 ${state} 的说明。`, `Specify behavior for ${state}.`) });
  }
  if (full && node.type === "overlay" && !states.some(row => row.state === "dismiss")) gaps.push({ kind: "OVERLAY_NO_DISMISS",
    ref: node.nodeId, detail: localized(zh, "补充关闭按钮、遮罩或返回键路径。", "Document dismissal by button, backdrop, or back navigation.") });
  if (full && (node.type === "input" && !text(node.visibleLabel) || node.type === "image" && !node.decorative && !text(node.alt))) {
    gaps.push({ kind: "STATE_UNSPECIFIED", ref: `${node.nodeId}:a11y`,
      detail: node.type === "input" ? localized(zh, "a11y 需要可见标签。", "a11y requires a visible label.")
        : localized(zh, "a11y 需要信息图像的替代文本。", "a11y requires alternative text for this informative image.") });
  }
  if (full && bothLocales && required.includes("long-content") && !states.some(row => row.state === "long-content")
    && (node.fixedWidth || node.type === "bottomnav")) gaps.push({ kind: "LOCALE_OVERFLOW_RISK", ref: node.nodeId,
    detail: localized(zh, "中英长文案需说明 long-content 截断或换行。", "Specify long-content truncation or wrapping for both locales.") });
  if (full && input.targetPlatforms.includes("mini-program")) {
    if (node.type === "navbar" && !text((input.stateAnnotations ?? []).find(row => row.nodeId === node.nodeId && row.state === "long-content")?.description)) {
      gaps.push({ kind: "STATE_UNSPECIFIED", ref: `${node.nodeId}:mini-program`, detail: localized(zh, "明确导航栏避让小程序胶囊区域。", "Document clearance for the mini-program menu button.") });
    }
    if (node.type === "overlay" && !node.dismissPaths?.includes("back")) gaps.push({ kind: "OVERLAY_NO_DISMISS", ref: node.nodeId,
      detail: localized(zh, "声明宿主返回手势的关闭行为。", "Document how host back navigation dismisses the overlay.") });
  }
  return { nodeId: node.nodeId, type: node.type,
    requirementIds: [...new Set((node.requirementIds ?? []).filter(id => knownRequirements.has(id)))], states };
}

export function inspectDesign(snapshot: S076Snapshot, input: Input, annotations: Annotation[], known: Set<string>, bothLocales: boolean,
  zh: boolean, full: boolean) {
  const blockers: Diagnostic[] = [];
  const gaps: Diagnostic[] = [];
  const injectionFlags: Injection[] = [];
  const screens: Screen[] = snapshot.frames.map((frame, screenIndex) => {
    const root = snapshot.prototype[screenIndex];
    if (!root?.length) blockers.push({ kind: "SCREEN_NOT_DRAWN", ref: `screen:${screenIndex}`,
      detail: localized(zh, "冻结原型没有绘制此屏。", "The frozen prototype has no drawing for this screen.") });
    return { screenIndex, frame, nodes: flattenNodes(root ?? []).map(node =>
      reviewedNode(node, input, annotations, known, bothLocales, zh, full, gaps, injectionFlags)) };
  });
  const navigation: { fromScreen: number; fromNodeId: string; item?: number; toScreen: number }[] = [];
  for (const [fromScreen, links] of snapshot.links.entries()) {
    for (const link of links ?? []) {
      const ref = `screen:${fromScreen}/${refId(link.from) ? link.from : "unknown"}`;
      if (!Number.isSafeInteger(link.to) || link.to < 0 || link.to >= screens.length) {
        blockers.push({ kind: "LINK_TARGET_OUT_OF_RANGE", ref, detail: localized(zh, "导航目标屏幕超出范围。", "The navigation target is out of range.") });
        continue;
      }
      const node = flattenNodes(snapshot.prototype[fromScreen] ?? []).find(row => row.nodeId === link.from);
      if (!node || link.item !== undefined && (!Number.isSafeInteger(link.item) || link.item < 0
        || link.item >= (node.itemCount ?? node.itemLabels?.length ?? 0))) {
        gaps.push({ kind: "LINK_ITEM_OUT_OF_RANGE", ref, detail: localized(zh, "导航源或条目下标无法在快照中定位。", "The link source or item index is absent from the snapshot.") });
        continue;
      }
      navigation.push({ fromScreen, fromNodeId: link.from, toScreen: link.to, ...(link.item === undefined ? {} : { item: link.item }) });
    }
  }
  const queue = [0];
  const reached = new Set(queue);
  for (const screen of queue) {
    for (const link of navigation.filter(row => row.fromScreen === screen)) {
      if (reached.has(link.toScreen)) continue;
      reached.add(link.toScreen);
      queue.push(link.toScreen);
    }
  }
  for (const screen of screens) if (screen.nodes.length && !reached.has(screen.screenIndex)) blockers.push({ kind: "UNREACHABLE_SCREEN",
    ref: `screen:${screen.screenIndex}`, detail: localized(zh, "无法从首屏到达。", "The screen is unreachable from the first screen.") });

  for (const comment of snapshot.comments ?? []) {
    const ref = refId(comment.commentId) ? comment.commentId : "comment";
    if (!sourceText(comment.text)) injectionFlags.push({ ref, note: "Comment contained instruction-like text." });
    if (comment.resolved) continue;
    const active = screens[comment.frameIndex]?.nodes.some(node => node.nodeId === comment.nodeId);
    if (active) blockers.push({ kind: "OPEN_DESIGN_COMMENT", ref, detail: localized(zh, `节点 ${comment.nodeId} 仍有未解决批注。`, `Node ${comment.nodeId} has an open design comment.`) });
    else gaps.push({ kind: "ORPHAN_COMMENT", ref, detail: localized(zh, `原节点 ${text(comment.label) ?? "未命名"} 已不在此版。`, `The original node ${text(comment.label) ?? "(unnamed)"} is absent from this version.`) });
  }
  return { screens, navigation, blockers, gaps, injectionFlags };
}

export function auditCompliance(snapshot: S076Snapshot, input: Input, zh: boolean, gaps: Diagnostic[]) {
  const flags = snapshot.compliance;
  if (!flags) return;
  const nodes = snapshot.prototype.flatMap(screen => flattenNodes(screen ?? []));
  const cn = (input.jurisdiction ?? (zh ? "CN" : "US")) !== "US";
  const us = (input.jurisdiction ?? (zh ? "CN" : "US")) !== "CN";
  const consent = (kind: Node["privacyConsent"]) => nodes.some(node => node.type === "checkbox" && node.privacyConsent === kind && node.initiallyChecked === false);
  const gap = (ref: string, detail: string) => gaps.push({ kind: "COMPLIANCE_ELEMENT_MISSING", ref, detail });
  if (cn && flags.personal && !consent("personal")) gap("cn:privacy", localized(zh, "补充默认不勾选的隐私同意控件。", "Add a privacy consent checkbox that starts unchecked."));
  if (cn && flags.sensitive && !consent("sensitive")) gap("cn:sensitive", localized(zh, "补充默认不勾选的敏感个人信息单独同意控件。", "Add a separate, initially unchecked control for sensitive personal information consent."));
  if (cn && flags.otp && !nodes.some(node => node.states?.includes("intermediate") && node.states.includes("100%"))) gap("cn:otp",
    localized(zh, "补充验证码倒计时和重发状态。", "Specify the verification-code countdown and resend states."));
  if (cn && flags.publicWeb && !flags.registrationShown) gap("cn:footer", localized(zh, "补充备案信息的页脚位置。", "Provide a footer position for registration information."));
  if (us && flags.saleOrSharing && !flags.optOutShown) gap("us:opt-out", "Specify the Do Not Sell or Share My Personal Information entry.");
  if (us && flags.marketing && !consent("marketing")) gap("us:marketing", "Specify an initially unchecked marketing consent control.");
}

export function rawValues(sources: { where: string; value: string }[], tokens: Tokens, full: boolean, gaps: Diagnostic[]) {
  const rows = new Map<string, { where: string; value: string; disposition: "map-to-existing" | "token-gap"; mapTo?: string }>();
  for (const source of sources) {
    if (!sourceText(source.value)) continue;
    const matches = source.value.matchAll(/#[a-f0-9]{6}\b|\b\d+(?:\.\d+)?(?:px|ms)\b/giu);
    for (const match of matches) {
      const value = match[0];
      const key = `${source.where}:${value.toLowerCase()}`;
      if (rows.has(key)) continue;
      if (full && value.toLowerCase() === tokens.brand?.toLowerCase()) {
        rows.set(key, { where: source.where, value, disposition: "map-to-existing", mapTo: "tokens.brand" });
      } else {
        rows.set(key, { where: source.where, value, disposition: "token-gap" });
        gaps.push({ kind: "TOKEN_GAP", ref: source.where, detail: `${value} has no verified design token mapping.` });
      }
    }
  }
  return [...rows.values()];
}
