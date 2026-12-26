"use client";

import type { SurveyRuntime } from "@repo/contracts/survey-runtime";
import { ApiError } from "@/lib/api-client";
import type { AidtCourseGroup } from "@/features/aidt/lib/aidt-course-context";
import type { GuidedResearchSession } from "@/lib/guided-research-api";
import type { DigitalInterviewHistoryRow } from "@/lib/interview-api";
import type { BrainOverview, PersonalKnowledge } from "@/lib/knowledge-graph-api";
import type { PersonalTranscriptionDetail } from "@/lib/live-personal-transcriptions";
import type { ProjectListItem } from "@/lib/live-projects";
import { isGuestModeActive } from "@/lib/onboarding/user-journey";
import { AIDT_PROJECT_TAG } from "@/lib/project-aidt";

export const GUEST_LOCAL_OFFLINE_TOKEN = "guest-local-offline";
export const GUEST_LOCAL_ORG_ID = "guest-local-org";

export const GUEST_PROJECTS_STORAGE_KEY = "wsx.guestWorkspace.projects.v1";
export const GUEST_AIDT_STORAGE_KEY = "wsx.guestWorkspace.aidt.v1";
export const GUEST_INTERVIEWS_STORAGE_KEY = "wsx.guestWorkspace.interviews.v1";
export const GUEST_SURVEYS_STORAGE_KEY = "wsx.guestWorkspace.surveys.v1";
export const GUEST_TRANSCRIPTIONS_STORAGE_KEY = "wsx.guestWorkspace.transcriptions.v1";
export const GUEST_RESEARCH_STORAGE_KEY = "wsx.guestWorkspace.research.v1";
export const GUEST_BRAIN_STORAGE_KEY = "wsx.guestWorkspace.brain.v1";

/**
 * Returns true when the current browser session is running in guest / offline mode.
 */
export function isGuestWorkspaceSession(sessionToken?: string | null): boolean {
  return sessionToken ? sessionToken === GUEST_LOCAL_OFFLINE_TOKEN : isGuestModeActive();
}

/**
 * Returns true when an API failure indicates an unauthenticated or unreachable
 * backend where guest mode should seamlessly fall back to localStorage.
 */
export function isGuestFallbackError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.status === 401 || error.status === 403 || error.status >= 500;
  }
  if (error instanceof TypeError) return true;
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (status === 401 || status === 403) return true;
  }
  return false;
}

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readJsonList<T>(key: string, storage?: Storage): T[] {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonList<T>(key: string, items: readonly T[], storage?: Storage): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors in restricted browser contexts.
  }
}

function makeLocalId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// ---------------------------------------------------------------------------
// 1. Projects
// ---------------------------------------------------------------------------

export function listGuestProjects(storage?: Storage): ProjectListItem[] {
  return readJsonList<ProjectListItem>(GUEST_PROJECTS_STORAGE_KEY, storage);
}

export function createGuestProject(
  input: { name: string; kind?: ProjectListItem["kind"]; tags?: readonly string[] },
  storage?: Storage,
): ProjectListItem {
  const trimmed = input.name.trim();
  const project: ProjectListItem = {
    id: makeLocalId("guest-proj"),
    name: trimmed || "Untitled Project",
    kind: input.kind ?? "general",
    status: "active",
    readOnlyReason: null,
    tags: [...(input.tags ?? [])],
  };
  const next = [project, ...listGuestProjects(storage)];
  writeJsonList(GUEST_PROJECTS_STORAGE_KEY, next, storage);
  return project;
}

export function renameGuestProject(
  id: string,
  name: string,
  storage?: Storage,
): ProjectListItem | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  let updated: ProjectListItem | null = null;
  const next = listGuestProjects(storage).map((item) => {
    if (item.id !== id) return item;
    updated = { ...item, name: trimmed };
    return updated;
  });
  if (updated) writeJsonList(GUEST_PROJECTS_STORAGE_KEY, next, storage);
  return updated;
}

export function setGuestProjectStatus(
  id: string,
  status: ProjectListItem["status"],
  storage?: Storage,
): ProjectListItem | null {
  let updated: ProjectListItem | null = null;
  const next = listGuestProjects(storage).map((item) => {
    if (item.id !== id) return item;
    updated = {
      ...item,
      status,
      readOnlyReason: status === "archived" ? "archived" : null,
    };
    return updated;
  });
  if (updated) writeJsonList(GUEST_PROJECTS_STORAGE_KEY, next, storage);
  return updated;
}

export function updateGuestProjectTags(
  id: string,
  tags: readonly string[],
  storage?: Storage,
): ProjectListItem | null {
  let updated: ProjectListItem | null = null;
  const next = listGuestProjects(storage).map((item) => {
    if (item.id !== id) return item;
    updated = { ...item, tags: [...tags] };
    return updated;
  });
  if (updated) writeJsonList(GUEST_PROJECTS_STORAGE_KEY, next, storage);
  return updated;
}

// ---------------------------------------------------------------------------
// 2. AIDT Workshops
// ---------------------------------------------------------------------------

export function listGuestAidtWorkshops(storage?: Storage): AidtCourseGroup[] {
  return readJsonList<AidtCourseGroup>(GUEST_AIDT_STORAGE_KEY, storage);
}

export function createGuestAidtWorkshop(
  name: string,
  storage?: Storage,
): AidtCourseGroup {
  const trimmed = name.trim();
  const group: AidtCourseGroup = {
    project: {
      id: makeLocalId("guest-aidt"),
      name: trimmed || "Untitled Workshop",
      kind: "general",
      status: "active",
      readOnlyReason: null,
      tags: [AIDT_PROJECT_TAG],
    },
    members: [],
    canLink: true,
  };
  const next = [group, ...listGuestAidtWorkshops(storage)];
  writeJsonList(GUEST_AIDT_STORAGE_KEY, next, storage);
  return group;
}

// ---------------------------------------------------------------------------
// 3. Digital Interviews
// ---------------------------------------------------------------------------

export function listGuestInterviews(storage?: Storage): DigitalInterviewHistoryRow[] {
  return readJsonList<DigitalInterviewHistoryRow>(GUEST_INTERVIEWS_STORAGE_KEY, storage);
}

export function createGuestInterview(
  input: { name: string; topic?: string; tags?: readonly string[] },
  storage?: Storage,
): DigitalInterviewHistoryRow {
  const now = new Date().toISOString();
  const row: DigitalInterviewHistoryRow = {
    interviewId: makeLocalId("guest-itv"),
    kind: "batch",
    name: input.name.trim() || "Untitled Interview",
    tags: [...(input.tags ?? [])],
    topic: input.topic?.trim() ?? "",
    status: "draft",
    expertCount: 0,
    completedExpertCount: 0,
    primaryAction: "confirm_topic",
    updatedAt: now,
  };
  const next = [row, ...listGuestInterviews(storage)];
  writeJsonList(GUEST_INTERVIEWS_STORAGE_KEY, next, storage);
  return row;
}

export function deleteGuestInterview(interviewId: string, storage?: Storage): void {
  const next = listGuestInterviews(storage).filter((item) => item.interviewId !== interviewId);
  writeJsonList(GUEST_INTERVIEWS_STORAGE_KEY, next, storage);
}

// ---------------------------------------------------------------------------
// 4. Surveys
// ---------------------------------------------------------------------------

export function listGuestSurveys(storage?: Storage): SurveyRuntime[] {
  return readJsonList<SurveyRuntime>(GUEST_SURVEYS_STORAGE_KEY, storage);
}

export function createGuestSurvey(
  input: { title: string; tags?: readonly string[] },
  storage?: Storage,
): SurveyRuntime {
  const id = makeLocalId("guest-survey");
  const title = input.title.trim() || "Untitled Survey";
  const now = new Date().toISOString();
  const survey: SurveyRuntime = {
    id,
    title,
    tags: [...(input.tags ?? [])],
    questions: [],
    template: {
      id: makeLocalId("tpl"),
      title,
      sections: [],
    },
    version: 1,
    status: "draft",
    anonymity: "anonymous",
    answerRevision: 0,
    updatedAt: now,
    responses: [],
    publication: null,
    report: null,
    reportBasisVersion: null,
    reportBasisAnswerRevision: null,
    reportGeneratedAt: null,
  };
  const next = [survey, ...listGuestSurveys(storage)];
  writeJsonList(GUEST_SURVEYS_STORAGE_KEY, next, storage);
  return survey;
}

export function deleteGuestSurvey(id: string, storage?: Storage): void {
  const next = listGuestSurveys(storage).filter((item) => item.id !== id);
  writeJsonList(GUEST_SURVEYS_STORAGE_KEY, next, storage);
}

// ---------------------------------------------------------------------------
// 5. Recordings / Transcriptions
// ---------------------------------------------------------------------------

export function listGuestTranscriptions(
  filter?: { readonly query?: string; readonly tag?: string },
  storage?: Storage,
): PersonalTranscriptionDetail[] {
  const all = readJsonList<PersonalTranscriptionDetail>(GUEST_TRANSCRIPTIONS_STORAGE_KEY, storage);
  const q = filter?.query?.trim().toLowerCase() ?? "";
  const tag = filter?.tag;
  return all
    .filter((item) => {
      if (tag !== undefined && !item.tags.includes(tag)) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function listGuestTranscriptionTags(storage?: Storage): string[] {
  const set = new Set<string>();
  for (const item of readJsonList<PersonalTranscriptionDetail>(GUEST_TRANSCRIPTIONS_STORAGE_KEY, storage)) {
    for (const tag of item.tags) {
      const normalized = tag.trim();
      if (normalized) set.add(normalized);
    }
  }
  return Array.from(set).sort();
}

export function readGuestTranscription(
  sessionId: string,
  storage?: Storage,
): PersonalTranscriptionDetail | null {
  return (
    readJsonList<PersonalTranscriptionDetail>(GUEST_TRANSCRIPTIONS_STORAGE_KEY, storage).find(
      (item) => item.sessionId === sessionId,
    ) ?? null
  );
}

// History views may fall back to an empty list, but a mutation must never
// replace unreadable history or report success before the browser stores it.
function openTranscriptionsForWrite(storage?: Storage) {
  const store = getStorage(storage);
  if (!store) throw new Error("TRANSCRIPTION_STORAGE_UNAVAILABLE");
  const raw = store.getItem(GUEST_TRANSCRIPTIONS_STORAGE_KEY);
  const items: unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(items)) throw new Error("TRANSCRIPTION_STORAGE_INVALID");
  return {
    items: items as PersonalTranscriptionDetail[],
    save(next: readonly PersonalTranscriptionDetail[]) {
      store.setItem(GUEST_TRANSCRIPTIONS_STORAGE_KEY, JSON.stringify(next));
    },
  };
}

export function createGuestTranscription(
  input: { name: string; tags?: readonly string[] },
  storage?: Storage,
): PersonalTranscriptionDetail {
  const now = new Date().toISOString();
  const detail: PersonalTranscriptionDetail = {
    sessionId: makeLocalId("guest-rec"),
    name: input.name.trim() || "Untitled Recording",
    tags: [...(input.tags ?? [])],
    status: "idle",
    durationMs: 0,
    createdAt: now,
    updatedAt: now,
    content: "",
  };
  const { items, save } = openTranscriptionsForWrite(storage);
  save([detail, ...items]);
  return detail;
}

export function updateGuestTranscriptionMetadata(
  sessionId: string,
  input: { name: string; tags: readonly string[] },
  storage?: Storage,
): PersonalTranscriptionDetail | null {
  const now = new Date().toISOString();
  let updated: PersonalTranscriptionDetail | null = null;
  const { items, save } = openTranscriptionsForWrite(storage);
  const next = items.map((item) => {
    if (item.sessionId !== sessionId) return item;
    updated = {
      ...item,
      name: input.name.trim() || item.name,
      tags: [...input.tags],
      updatedAt: now,
    };
    return updated;
  });
  if (updated) save(next);
  return updated;
}

export function updateGuestTranscriptionContent(
  sessionId: string,
  content: string,
  storage?: Storage,
): PersonalTranscriptionDetail | null {
  const now = new Date().toISOString();
  let updated: PersonalTranscriptionDetail | null = null;
  const { items, save } = openTranscriptionsForWrite(storage);
  const next = items.map((item) => {
    if (item.sessionId !== sessionId) return item;
    updated = {
      ...item,
      content,
      updatedAt: now,
    };
    return updated;
  });
  if (updated) save(next);
  return updated;
}

export function stopGuestTranscription(
  sessionId: string,
  storage?: Storage,
): PersonalTranscriptionDetail | null {
  const now = new Date().toISOString();
  let updated: PersonalTranscriptionDetail | null = null;
  const { items, save } = openTranscriptionsForWrite(storage);
  const next = items.map((item) => {
    if (item.sessionId !== sessionId) return item;
    updated = {
      ...item,
      status: "idle",
      updatedAt: now,
    };
    return updated;
  });
  if (updated) save(next);
  return updated;
}

export function deleteGuestTranscription(sessionId: string, storage?: Storage): void {
  const { items, save } = openTranscriptionsForWrite(storage);
  save(items.filter((item) => item.sessionId !== sessionId));
}

// ---------------------------------------------------------------------------
// 6. Deep Research Sessions
// ---------------------------------------------------------------------------

export function listGuestResearchSessions(storage?: Storage): GuidedResearchSession[] {
  return readJsonList<GuidedResearchSession>(GUEST_RESEARCH_STORAGE_KEY, storage).sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  );
}

export function createGuestResearchSession(
  input: { title: string; topic?: string; goal?: string; tags?: readonly string[] },
  storage?: Storage,
): GuidedResearchSession {
  const now = new Date().toISOString();
  const title = input.title.trim() || "Untitled Research";
  const session: GuidedResearchSession = {
    sessionId: makeLocalId("guest-research"),
    title,
    tags: [...(input.tags ?? [])],
    brief: {
      topic: input.topic?.trim() || title,
      goal: input.goal?.trim() || title,
      timeRange: "",
      region: "",
      focus: "",
    },
    briefVersion: 1,
    briefConfirmedAt: null,
    directions: { candidateVersion: null, confirmedVersion: null, versions: [] },
    outline: { candidateVersion: null, confirmedVersion: null, versions: [] },
    stage: "brief",
    resumeStage: "brief",
    status: "active",
    progress: 0,
    sourceCount: 0,
    reportId: null,
    createdAt: now,
    updatedAt: now,
  };
  const next = [session, ...readJsonList<GuidedResearchSession>(GUEST_RESEARCH_STORAGE_KEY, storage)];
  writeJsonList(GUEST_RESEARCH_STORAGE_KEY, next, storage);
  return session;
}

export function deleteGuestResearchSession(sessionId: string, storage?: Storage): void {
  const next = readJsonList<GuidedResearchSession>(GUEST_RESEARCH_STORAGE_KEY, storage).filter(
    (item) => item.sessionId !== sessionId,
  );
  writeJsonList(GUEST_RESEARCH_STORAGE_KEY, next, storage);
}

// ---------------------------------------------------------------------------
// 7. Personal Brain
// ---------------------------------------------------------------------------

export interface GuestPersonalBrainSnapshot {
  readonly personal: PersonalKnowledge;
  readonly overview: BrainOverview;
}

export function loadGuestPersonalBrain(storage?: Storage): GuestPersonalBrainSnapshot {
  const store = getStorage(storage);
  if (store) {
    try {
      const raw = store.getItem(GUEST_BRAIN_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GuestPersonalBrainSnapshot>;
        if (parsed.personal && parsed.overview) {
          return {
            personal: parsed.personal,
            overview: parsed.overview,
          };
        }
      }
    } catch {
      // Fall through to clean empty personal workspace snapshot.
    }
  }
  return {
    personal: {
      scope: { kind: "personal", id: "guest-local-user" },
      revision: 0,
      objects: [],
      claims: [],
      edges: [],
      replaced: [],
    },
    overview: {
      threads: [],
      personalOrigins: [],
    },
  };
}
