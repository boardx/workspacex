import type { SharedStageValue } from "../aidt-stages";
import type { PrototypeVersionSummary } from "../design-workbench";

export const AIDT_SAVED_FIELD_MAX_LENGTH = 6000;

export type AidtSharedStage = SharedStageValue;
type PersistedDraft = SharedStageValue["content"]["draft"];
type PersistedIdea = PersistedDraft["ideas"][number];
export type AidtImageReference = NonNullable<PersistedIdea["imageAttachment"]>;
export type AidtDiscoveryCardDraft = NonNullable<PersistedDraft["discoveryCards"]>[number];
// The editor can hold a local image preview until it uploads a durable attachment.
export type AidtIdeaDraft = Omit<PersistedIdea, "image"> & { image?: string };
export type AidtUiStageDraft = Omit<PersistedDraft, "ideas"> & { ideas: AidtIdeaDraft[] };

export type AidtPrototypeVersionReference = {
  designId: string;
  versionId: string;
  designName: string;
  seq: PrototypeVersionSummary["seq"];
  summary: PrototypeVersionSummary["summary"];
  createdAt: PrototypeVersionSummary["createdAt"];
  frameCount: number;
  generatedFrameCount: number;
  source: PrototypeVersionSummary["source"];
};
