import type { designPrototype, designWorkbench } from "@repo/contracts";

type NodeType = designPrototype.PrototypeNodeType;
export const requiredStates = {
  stack: [], card: [], navbar: [], text: ["long-content"], button: ["default", "pressed", "disabled", "loading"],
  input: ["default", "focus", "filled", "error", "disabled", "max-length"], image: ["loaded", "loading", "failed"],
  list: ["empty", "loading", "populated", "overflow", "error"], divider: [], spacer: [],
  tabs: ["selected", "unselected"], badge: ["long-content", "0", "99+"], avatar: ["loaded", "loading", "failed"],
  bottomnav: ["selected", "unselected"], switch: ["off", "on", "disabled"], checkbox: ["off", "on", "disabled"],
  chip: ["selected", "unselected", "disabled"], progress: ["0", "intermediate", "100%"],
  stat: ["empty", "loading", "populated", "error"], hero: ["loaded", "loading", "failed"],
  grid: ["empty", "loading", "populated", "overflow", "error"], table: ["empty", "loading", "populated", "overflow", "error"],
  chart: ["empty", "loading", "populated", "error", "single-point"], select: ["default", "focus", "filled", "error", "disabled"],
  radio: ["off", "on", "disabled"], overlay: ["open", "dismiss"], section: [], footer: [],
  board: ["empty", "loading", "populated", "overflow", "error"], html: [],
} as const satisfies Record<NodeType, readonly string[]>;
export const conditionalStates = ["indeterminate", "indeterminate-progress"] as const;
export type S076State = typeof requiredStates[NodeType][number] | typeof conditionalStates[number];
export type Requirement = { requirementId: string; text: string; priority?: "must" | "should" | "could" | "wont" };
export type Annotation = { nodeId: string; state: S076State; description: string };
export type Input = {
  designProjectId: string; prototypeVersionId?: string; prdRef: { documentId: string; versionId: string };
  prdRequirements: Requirement[]; stateAnnotations?: Annotation[]; targetPlatforms: string[]; locales: string[];
  jurisdiction?: "CN" | "US" | "both";
};
export type Node = {
  nodeId: string; type: NodeType; children?: Node[]; label?: string; text?: string; itemCount?: number; requirementIds?: string[];
  stateRequirements?: Record<string, S076State>; states?: S076State[]; rawValues?: string[]; itemLabels?: string[]; visibleLabel?: string; alt?: string; decorative?: boolean;
  fixedWidth?: boolean; selectAll?: boolean; determinate?: boolean; dismissPaths?: string[];
  privacyConsent?: "personal" | "sensitive" | "marketing"; initiallyChecked?: boolean;
};
export type S076Snapshot = {
  projectId: string; versionId: string; frames: string[]; prototype: (Node[] | null)[];
  links: (designPrototype.PrototypeLink[] | null)[]; tokens: unknown; accent: unknown; theme: "light" | "dark"; template: string;
  comments?: { commentId: string; nodeId: string; frameIndex: number; label: string; text: string; resolved: boolean }[];
  compliance?: { personal?: boolean; sensitive?: boolean; otp?: boolean; publicWeb?: boolean; registrationShown?: boolean;
    saleOrSharing?: boolean; optOutShown?: boolean; marketing?: boolean };
};
export type HandoffArtifact = { kind: "project" } | { kind: "prototype"; value: S076Snapshot }
  | { kind: "prd"; requirements: Requirement[]; annotations?: Annotation[] };
export type Tokens = designWorkbench.DesignTokens & { theme: S076Snapshot["theme"]; accent: designWorkbench.PrototypeAccent };
export type ReviewedState = { state: S076State; source: "shown" | "annotation" | "prd"; spec: string };
export type ReviewedNode = Pick<Node, "nodeId" | "type"> & { requirementIds: string[]; states: ReviewedState[] };
export type Screen = { screenIndex: number; frame: string; nodes: ReviewedNode[] };
export type Diagnostic = { kind: string; ref: string; detail: string };
export type Injection = { ref: string; note: string };
