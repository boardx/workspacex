import type { ReactNode } from "react";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import type { AidtSharedStage } from "./live-aidt-stages";

export interface AidtOutputDocument {
  /** Unique within the active guide entity. Multiple idea sheets use the frozen idea ID. */
  id: string;
  code: string;
  title: string;
  values: Record<string, string>;
  additionalKeys?: readonly string[];
  labels?: Record<string, string>;
  media?: Record<string, ReactNode>;
  details?: ReactNode;
  footnote?: string;
  printNativePages?: (sheetSnapshot: HTMLElement, signal: AbortSignal) => Promise<readonly string[]>;
  evidenceKeys?: string[];
  readOnlyKeys?: string[];
}
/** The checklist is usable even when loading a later evidence-dependent result fails. */
export class AidtTestResultReadError extends Error {
  constructor(readonly prepared: AidtOutputDocument[], cause: unknown) {
    super("无法核对正式测试反馈与迭代记录。", { cause });
  }
}
export interface AidtOutputDocumentInput {
  step: AidtGuideStage;
  stage: AidtSharedStage;
  entityId: string;
  interviewStage?: AidtSharedStage;
  sessionToken?: string;
  userId?: string | null;
  currentOrgId?: string | null;
  signal?: AbortSignal;
}
export function outputDocument(code: string, title: string, fields: Record<string, string | undefined>, extra?: Partial<AidtOutputDocument>): AidtOutputDocument {
  return { code, id: code, title, values: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value ?? ""])), ...extra };
}

export function problemDirectionDocument(fields: Record<string, string | undefined>, extra?: Partial<AidtOutputDocument>) {
  return outputDocument("1-1", "问题方向卡", { people: fields.people, scene: fields.scene, initial: fields.initial,
    why_worth_studying: fields.whyWorthStudying, source_uncertainty: fields.sourceUncertainty }, extra);
}
