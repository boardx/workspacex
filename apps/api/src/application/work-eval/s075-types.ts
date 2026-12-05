import type { designWorkbench } from "@repo/contracts";
import type { QualityDeduction } from "../design-workbench/prototype-quality";

export const dimensions = ["usability", "hierarchy", "consistency", "accessibility", "content"] as const;
export type Dimension = typeof dimensions[number];
export type Stage = "exploration" | "refinement" | "final";
export type Lens = "product-fit" | "human-centered" | "neutral";
export type Severity = 0 | 1 | 2 | 3 | 4;
export type Box = { x: number; y: number; w: number; h: number };
export type S075Anchor = { type: "node"; nodeId: string; frameIndex: number } | ({ type: "bbox" } & Box) | { type: "span"; quotedSpan: string };
export type Input = {
  artifact: { kind: "wx-prototype"; projectId: string; versionId: string; frameIndex: number }
    | { kind: "image"; assetVersionId: string; viewportCssPx?: { w: number; h: number } }
    | { kind: "description"; text: string } | { kind: "figma-url"; url: string };
  stage?: Stage;
  context: { primaryTask?: string; audience?: string; platform?: "web-desktop" | "web-mobile" | "native-ios" | "native-android";
    prdRef?: { docId: string; acceptanceCriteriaIds?: string[] }; personaRef?: { docId: string; journeyStage?: string } };
  focus?: Dimension[]; critiqueLens?: Lens; locale: "zh-CN" | "en-US"; jurisdiction?: "CN" | "US" | "both"; maxFindings?: number;
};
export type Observation = {
  dimension: Dimension; anchor: S075Anchor; heuristicRef: string; issue: string; impact: string; severity: Severity;
  evidenceKind: "measured" | "observed" | "inferred";
  measurement?: { metric: string; value: number; threshold: number; unit: string };
  suggestion?: string; preserves?: string[]; outOfFocus?: boolean;
};
export type Node = {
  nodeId: string; type: string; children?: Node[]; text?: string; radius?: "none" | "sm" | "md" | "lg" | "full";
  renderedRadiusClass?: string; foreground?: string; background?: string; componentContrastColor?: string;
  fontPx?: number; fontWeight?: number; italic?: boolean; renderedFont?: designWorkbench.DesignTokens["font"];
  rectCssPx?: Box; salienceHint?: number; primaryAction?: boolean; disabled?: boolean; keyboardFocusVisible?: boolean;
  targetException?: "inline" | "equivalent" | "user-agent" | "essential";
  altText?: string; decorative?: boolean; logo?: boolean; comparableGroup?: string; spacingPx?: number;
  consentPurposes?: ("terms" | "partners-phone" | "sensitive-data" | "marketing")[];
};
export type Frame = {
  frameIndex: number; nodes: Node[]; mainTaskHasEntry?: boolean; structuralSignals?: QualityDeduction[];
  proposedFindings?: Observation[];
  icpVisible?: boolean; chinaPublicDeployment?: boolean; applicableSaleSharing?: boolean; optOutVisible?: boolean;
};
export type ImageMarker = { bbox: Box; label: string; note?: string; salienceHint?: number; primaryAction?: boolean };
export type CritiqueArtifact =
  | { kind: "prototype"; value: { projectId: string; versionId: string; tokens: unknown; frames: Frame[] } }
  | { kind: "image"; value: { assetVersionId: string; markers: ImageMarker[] } }
  | { kind: "prd"; value: { docId: string; criteria: { id: string; text: string }[] } }
  | { kind: "persona"; value: { docId: string; journeyStage: string; audience: string } };
export type Unmeasured = { check: "contrast" | "target-size" | "alt-text" | "responsive"; reason: string };
export type Strength = { anchor: S075Anchor; what: string; heuristicRef?: string };
export type Hypothesis = { statement: string; suggestedMethod: "usability-test" | "interview" | "analytics" };
export type Context = {
  lens: Lens; zh: boolean; task: string; journeyStage?: string; audience?: string; criteria: string[]; unreadable: string[];
};
