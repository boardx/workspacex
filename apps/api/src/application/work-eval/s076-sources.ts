import { designPrototype, designWorkbench } from "@repo/contracts";
import type { FixtureToolbox } from "./fixture-tools";
import { fingerprint } from "./s021-company-evidence";
import { safeText } from "./s064-context";
import { requiredStates, type Input, type Node, type S076Snapshot, type S076State, type Tokens } from "./s076-types";

export const error = (code: string) => ({ error: { code } });
export const includes = <T>(rows: readonly T[], token: T) => rows.includes(token);
export const refId = (value: string) => /^[a-zA-Z0-9_:@.#-]{1,160}$/u.test(value);
export const flattenNodes = (rows: Node[]): Node[] => rows.flatMap(row => [row, ...flattenNodes(row.children ?? [])]);

export function statesFor(node: Node, bothLocales: boolean, miniProgram = false): S076State[] {
  const states: S076State[] = [...requiredStates[node.type]];
  if (node.type === "checkbox" && node.selectAll) states.push("indeterminate");
  if (node.type === "progress" && !node.determinate) states.push("indeterminate-progress");
  if (miniProgram && node.type === "navbar" && !states.includes("long-content")) states.push("long-content");
  if (bothLocales && !states.includes("long-content") && (node.type === "bottomnav" || node.fixedWidth && ["button", "chip", "tabs", "navbar"].includes(node.type))) states.push("long-content");
  return states;
}

const unfrozen = /^latest$/iu;
type Canonical = null | boolean | number | string | Canonical[] | { [key: string]: Canonical };
function canonical(value: unknown): Canonical {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([key, value]) => [key, canonical(value)]));
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return null;
}
export const designFingerprint = (snapshot: S076Snapshot) => fingerprint(canonical({
  frames: snapshot.frames, prototype: snapshot.prototype, links: snapshot.links, tokens: snapshot.tokens,
  accent: snapshot.accent, theme: snapshot.theme, template: snapshot.template,
}));

function parseTokens(snapshot: S076Snapshot): Tokens | undefined {
  const parsed = designWorkbench.DesignTokens.safeParse(snapshot.tokens);
  const accent = designWorkbench.PrototypeAccent.safeParse(snapshot.accent);
  if (!parsed.success || !accent.success || !includes(["light", "dark"], snapshot.theme)) return undefined;
  return { ...parsed.data, accent: accent.data, theme: snapshot.theme };
}

export function loadHandoff(input: Input, tools: FixtureToolbox) {
  if (!input.prototypeVersionId || unfrozen.test(input.prototypeVersionId)) return error("VERSION_REQUIRED");
  if (!tools.has("design.read") || !tools.has("wx_knowledge_read")) return error("DEPENDENCY_UNAVAILABLE");
  if (![input.designProjectId, input.prototypeVersionId, input.prdRef.documentId, input.prdRef.versionId].every(refId)) return error("INPUT_INVALID");
  if (input.prdRequirements.length > 200) return error("INPUT_TOO_LARGE");
  if (new Set(input.prdRequirements.map(row => row.requirementId)).size !== input.prdRequirements.length) return error("DUPLICATE_REQUIREMENT_ID");

  const project = tools.readHandoffArtifact(input.designProjectId, "project", "design.read", input.designProjectId);
  if (project?.kind !== "project") return error("DESIGN_PROJECT_NOT_FOUND");
  const version = tools.readHandoffArtifact(input.prototypeVersionId, input.prototypeVersionId, "design.read", input.designProjectId);
  if (version?.kind !== "prototype" || version.value.versionId !== input.prototypeVersionId || version.value.projectId !== input.designProjectId) {
    return error("PROTOTYPE_VERSION_NOT_FOUND");
  }
  const snapshot = version.value;
  if (snapshot.frames.length > designPrototype.PROTOTYPE_MAX_SCREENS) return error("INPUT_TOO_LARGE");
  if (snapshot.frames.length !== snapshot.prototype.length || snapshot.frames.some(frame => !safeText(frame))) return error("INPUT_INVALID");
  if (!snapshot.prototype.some(screen => screen?.length)) return error("EMPTY_DESIGN");
  const tokens = parseTokens(snapshot);
  if (!tokens) return error("INPUT_INVALID");
  const nodes = new Map<string, Node>();
  const bothLocales = input.locales.includes("zh-CN") && input.locales.includes("en-US");
  for (const node of snapshot.prototype.flatMap(screen => flattenNodes(screen ?? []))) {
    if (!refId(node.nodeId) || nodes.has(node.nodeId) || !Object.hasOwn(requiredStates, node.type)) return error("INPUT_INVALID");
    nodes.set(node.nodeId, node);
  }
  for (const row of input.stateAnnotations ?? []) {
    const node = nodes.get(row.nodeId);
    if (!node) return error("ANNOTATION_NODE_UNKNOWN");
    if (!statesFor(node, bothLocales, input.targetPlatforms.includes("mini-program")).includes(row.state)) return error("ANNOTATION_STATE_NOT_APPLICABLE");
  }
  const prd = tools.readHandoffArtifact(input.prdRef.documentId, input.prdRef.versionId, "wx_knowledge_read");
  if (prd?.kind !== "prd") return error("PRD_VERSION_NOT_FOUND");
  const source = new Map(prd.requirements.map(row => [row.requirementId, row]));
  if (source.size !== prd.requirements.length || input.prdRequirements.some(row => source.get(row.requirementId)?.text !== row.text)) return error("INPUT_INVALID");
  const requirements = input.prdRequirements.map(row => ({ ...row, priority: row.priority ?? source.get(row.requirementId)?.priority }));
  return { snapshot, tokens, bothLocales, requirements, prdAnnotations: prd.annotations ?? [] };
}
