import * as CIB from "@repo/contracts/consulting-io-board";
import type { z } from "zod";
import { apiRequest } from "./api-client";

export type ConsultingIoBoardReadModel = z.infer<typeof CIB.ConsultingIoBoardReadModel>;
export type BootstrapConsultingBoardIn = z.infer<typeof CIB.BootstrapConsultingBoardIn>;
export type UpsertConsultingStickyIn = z.infer<typeof CIB.UpsertConsultingStickyIn>;
export type InteractConsultingStickyIn = z.infer<typeof CIB.InteractConsultingStickyIn>;
export type AiCoCreateStickiesIn = z.infer<typeof CIB.AiCoCreateStickiesIn>;
export type AiCoCreateStickiesOut = z.infer<typeof CIB.AiCoCreateStickiesOut>;
export type HandoffDecisionIn = z.infer<typeof CIB.HandoffDecisionIn>;
export type SyncToWhiteboardIn = z.infer<typeof CIB.SyncToWhiteboardIn>;
export type SyncToWhiteboardOut = z.infer<typeof CIB.SyncToWhiteboardOut>;

function resolveProjectPath(templatePath: string, projectId: string, stickyId?: string): string {
  const withProject = templatePath.replace(":projectId", encodeURIComponent(projectId));
  return stickyId ? withProject.replace(":stickyId", encodeURIComponent(stickyId)) : withProject;
}

export async function getConsultingWorkbench(
  projectId: string,
  query?: {
    readonly templateId?: CIB.ConsultingTemplateId;
    readonly lens?: CIB.BoardVisualLens;
    readonly boundary?: CIB.CollaborationBoundary;
  },
  signal?: AbortSignal,
): Promise<ConsultingIoBoardReadModel> {
  const op = CIB.operations.getWorkbench;
  const raw = await apiRequest(resolveProjectPath(op.path, projectId), {
    method: op.method,
    query: {
      templateId: query?.templateId,
      lens: query?.lens,
      boundary: query?.boundary,
    },
    signal,
  });
  return op.out.parse(raw);
}

export async function bootstrapConsultingWorkbench(
  projectId: string,
  input: z.input<typeof CIB.BootstrapConsultingBoardIn> = {},
): Promise<ConsultingIoBoardReadModel> {
  const op = CIB.operations.bootstrapWorkbench;
  const body = op.in.parse(input);
  const raw = await apiRequest(resolveProjectPath(op.path, projectId), {
    method: op.method,
    body,
  });
  return op.out.parse(raw);
}

export async function upsertConsultingSticky(
  projectId: string,
  input: z.input<typeof CIB.UpsertConsultingStickyIn>,
): Promise<ConsultingIoBoardReadModel> {
  const op = CIB.operations.upsertSticky;
  const body = op.in.parse(input);
  const raw = await apiRequest(resolveProjectPath(op.path, projectId), {
    method: op.method,
    body,
  });
  return op.out.parse(raw);
}

export async function interactConsultingSticky(
  projectId: string,
  stickyId: string,
  input: InteractConsultingStickyIn,
): Promise<ConsultingIoBoardReadModel> {
  const op = CIB.operations.interactSticky;
  const body = op.in.parse(input);
  const raw = await apiRequest(resolveProjectPath(op.path, projectId, stickyId), {
    method: op.method,
    body,
  });
  return op.out.parse(raw);
}

export async function aiCoCreateConsultingStickies(
  projectId: string,
  input: z.input<typeof CIB.AiCoCreateStickiesIn>,
): Promise<AiCoCreateStickiesOut> {
  const op = CIB.operations.aiCoCreateStickies;
  const body = op.in.parse(input);
  const raw = await apiRequest(resolveProjectPath(op.path, projectId), {
    method: op.method,
    body,
  });
  return op.out.parse(raw);
}

export async function decideConsultingHandoff(
  projectId: string,
  input: HandoffDecisionIn,
): Promise<ConsultingIoBoardReadModel> {
  const op = CIB.operations.decideHandoff;
  const body = op.in.parse(input);
  const raw = await apiRequest(resolveProjectPath(op.path, projectId), {
    method: op.method,
    body,
  });
  return op.out.parse(raw);
}

export async function syncConsultingBoardToWhiteboard(
  projectId: string,
  input: z.input<typeof CIB.SyncToWhiteboardIn> = {},
): Promise<SyncToWhiteboardOut> {
  const op = CIB.operations.syncToWhiteboard;
  const body = op.in.parse(input);
  const raw = await apiRequest(resolveProjectPath(op.path, projectId), {
    method: op.method,
    body,
  });
  return op.out.parse(raw);
}
