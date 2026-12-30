import { personalRealtimeTranscription } from "@repo/contracts";
import { z } from "zod";
import { apiRequest } from "@/lib/api-client";

const { operations } = personalRealtimeTranscription;

export type PersonalTranscriptionSummary = z.infer<
  typeof personalRealtimeTranscription.PersonalTranscriptionSummary
>;
export type PersonalTranscriptionDetail = z.infer<
  typeof personalRealtimeTranscription.PersonalTranscriptionDetail
>;
export type ListPersonalTranscriptionsInput = z.infer<
  typeof operations.listPersonalTranscriptions.in
>;
export type CreatePersonalTranscriptionInput = z.infer<
  typeof operations.createPersonalTranscription.in
>;
export type UpdatePersonalTranscriptionMetadataInput = Pick<CreatePersonalTranscriptionInput, "name" | "tags">;

const LegacyStatus = z.enum(["idle", "recording", "completed", "failed"]);
const LegacySummary = z.object({
  sessionId: z.string(), name: z.string(), tags: z.array(z.string()), status: LegacyStatus,
  durationMs: z.number(), createdAt: z.string(), updatedAt: z.string(),
}).passthrough();
const LegacySegment = z.object({ ordinal: z.number(), text: z.string() }).passthrough();
const LegacyCapture = z.object({ startedAt: z.string(), segments: z.array(LegacySegment) }).passthrough();
const LegacyDetail = LegacySummary.extend({ captures: z.array(LegacyCapture) }).passthrough();
const RollingDetail = LegacySummary.extend({ content: z.string() }).passthrough();

function resumableStatus(status: z.infer<typeof LegacyStatus>): "idle" | "recording" | "failed" {
  return status === "completed" ? "idle" : status;
}

function parseSummary(raw: unknown): PersonalTranscriptionSummary {
  const legacy = LegacySummary.parse(raw);
  return personalRealtimeTranscription.PersonalTranscriptionSummary.parse({
    sessionId: legacy.sessionId,
    name: legacy.name,
    tags: legacy.tags,
    status: resumableStatus(legacy.status),
    durationMs: legacy.durationMs,
    createdAt: legacy.createdAt,
    updatedAt: legacy.updatedAt,
  });
}

function parseDetail(raw: unknown): PersonalTranscriptionDetail {
  const current = personalRealtimeTranscription.PersonalTranscriptionDetail.safeParse(raw);
  if (current.success) return current.data;
  const rolling = RollingDetail.safeParse(raw);
  if (rolling.success) {
    return personalRealtimeTranscription.PersonalTranscriptionDetail.parse({
      sessionId: rolling.data.sessionId,
      name: rolling.data.name,
      tags: rolling.data.tags,
      status: resumableStatus(rolling.data.status),
      durationMs: rolling.data.durationMs,
      createdAt: rolling.data.createdAt,
      updatedAt: rolling.data.updatedAt,
      content: rolling.data.content,
    });
  }
  const legacy = LegacyDetail.parse(raw);
  const content = legacy.captures
    .flatMap((capture) => capture.segments
      .map((segment) => ({ ...segment, startedAt: capture.startedAt })))
    .sort((left, right) => left.startedAt.localeCompare(right.startedAt) || left.ordinal - right.ordinal)
    .map((segment) => segment.text.trim())
    .filter(Boolean)
    .join(" ");
  return personalRealtimeTranscription.PersonalTranscriptionDetail.parse({
    sessionId: legacy.sessionId,
    name: legacy.name,
    tags: legacy.tags,
    status: resumableStatus(legacy.status),
    durationMs: legacy.durationMs,
    createdAt: legacy.createdAt,
    updatedAt: legacy.updatedAt,
    content,
  });
}

/** Local Core IDs cannot be attached to a cloud project. */
export function isLocalRecordingId(sessionId: string): boolean {
  return /^rec-[0-9a-f]{32}$/i.test(sessionId);
}

// Only desktop callers supply projectId. It is a routing hint for Core,
// outside the cloud API's validated body and pagination filters.
export async function listPersonalTranscriptions(
  input: ListPersonalTranscriptionsInput = {},
  sessionToken?: string | null,
  signal?: AbortSignal,
  projectId?: string | null,
) {
  const raw = await apiRequest<unknown>(operations.listPersonalTranscriptions.path, {
    method: operations.listPersonalTranscriptions.method,
    query: projectId ? { ...input, projectId } : input,
    sessionToken, signal,
  });
  const page = z.object({ items: z.array(z.unknown()), nextCursor: z.string().nullable() }).strict().parse(raw);
  return { ...page, items: page.items.map(parseSummary) };
}

export async function createPersonalTranscription(
  input: CreatePersonalTranscriptionInput,
  sessionToken?: string | null,
  projectId?: string | null,
): Promise<PersonalTranscriptionSummary> {
  const body = operations.createPersonalTranscription.in.parse(input);
  const raw = await apiRequest<unknown>(operations.createPersonalTranscription.path, {
    method: operations.createPersonalTranscription.method,
    ...(projectId ? { query: { projectId } } : {}),
    body,
    sessionToken,
  });
  return parseSummary(raw);
}

export async function readPersonalTranscription(
  sessionId: string,
  sessionToken?: string | null,
  signal?: AbortSignal,
): Promise<PersonalTranscriptionDetail> {
  const input = operations.readPersonalTranscription.in.parse({ sessionId });
  const path = operations.readPersonalTranscription.path.replace(":sessionId", encodeURIComponent(input.sessionId));
  const raw = await apiRequest<unknown>(path, {
    method: operations.readPersonalTranscription.method,
    sessionToken,
    signal,
  });
  return parseDetail(raw);
}

export async function updatePersonalTranscriptionContent(
  sessionId: string,
  content: string,
  sessionToken?: string | null,
  signal?: AbortSignal,
): Promise<PersonalTranscriptionDetail> {
  const input = operations.updatePersonalTranscriptionContent.in.parse({ sessionId, content });
  const path = operations.updatePersonalTranscriptionContent.path.replace(":sessionId", encodeURIComponent(input.sessionId));
  const raw = await apiRequest<unknown>(path, {
    method: operations.updatePersonalTranscriptionContent.method,
    body: { content: input.content },
    signal,
    sessionToken,
  });
  return parseDetail(raw);
}

export async function listPersonalTranscriptionTags(
  sessionToken?: string | null,
  projectId?: string | null,
): Promise<{ tags: string[] }> {
  const raw = await apiRequest<unknown>(operations.listPersonalTranscriptionTags.path, {
    method: operations.listPersonalTranscriptionTags.method, sessionToken,
    ...(projectId ? { query: { projectId } } : {}),
  });
  return operations.listPersonalTranscriptionTags.out.parse(raw);
}

export async function updatePersonalTranscriptionMetadata(sessionId: string,
  metadata: UpdatePersonalTranscriptionMetadataInput, sessionToken?: string | null): Promise<PersonalTranscriptionSummary> {
  const input = operations.updatePersonalTranscriptionMetadata.in.parse({ sessionId, ...metadata });
  const path = operations.updatePersonalTranscriptionMetadata.path.replace(":sessionId", encodeURIComponent(input.sessionId));
  const raw = await apiRequest<unknown>(path, { method: operations.updatePersonalTranscriptionMetadata.method,
    body: { name: input.name, tags: input.tags }, sessionToken });
  return parseSummary(raw);
}

export async function deletePersonalTranscription(sessionId: string,
  sessionToken?: string | null): Promise<{ deleted: true }> {
  const input = operations.deletePersonalTranscription.in.parse({ sessionId });
  const path = operations.deletePersonalTranscription.path.replace(":sessionId", encodeURIComponent(input.sessionId));
  const raw = await apiRequest<unknown>(path, { method: operations.deletePersonalTranscription.method, sessionToken });
  return operations.deletePersonalTranscription.out.parse(raw);
}

export async function stopPersonalTranscription(sessionId: string,
  sessionToken?: string | null, captureId?: string): Promise<PersonalTranscriptionSummary> {
  const input = operations.stopPersonalTranscription.in.parse({ sessionId, captureId });
  const path = operations.stopPersonalTranscription.path.replace(":sessionId", encodeURIComponent(input.sessionId));
  const raw = await apiRequest<unknown>(path, { method: operations.stopPersonalTranscription.method, sessionToken,
    ...(captureId ? { body: { captureId: input.captureId } } : {}) });
  return parseSummary(raw);
}

export type SynthesizePersonalTranscriptionInput = Omit<
  z.input<typeof operations.synthesizePersonalTranscription.in>,
  "sessionId"
>;
export type PersonalTranscriptionSynthesisOutput = z.infer<
  typeof operations.synthesizePersonalTranscription.out
>;

export async function synthesizePersonalTranscription(
  sessionId: string,
  input: SynthesizePersonalTranscriptionInput = {},
  sessionToken?: string | null,
  signal?: AbortSignal,
): Promise<PersonalTranscriptionSynthesisOutput> {
  const parsed = operations.synthesizePersonalTranscription.in.parse({ ...input, sessionId });
  const { sessionId: id, ...body } = parsed;
  const path = operations.synthesizePersonalTranscription.path.replace(":sessionId", encodeURIComponent(id));
  const raw = await apiRequest<unknown>(path, {
    method: operations.synthesizePersonalTranscription.method,
    body,
    sessionToken,
    signal,
  });
  return operations.synthesizePersonalTranscription.out.parse(raw);
}
