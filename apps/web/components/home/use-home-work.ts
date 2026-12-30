"use client";
import * as React from "react";
import { getStoredSessionToken } from "@/lib/api-client";
import { listGuestThreads } from "@/lib/guest-chat-store";
import { isGuestModeActive } from "@/lib/onboarding/user-journey";
import { listPersonalThreads } from "@/lib/live-chat";
import { listProjects } from "@/lib/live-projects";
import { getHomeProjectPreviews } from "@/lib/live-home-project-previews";
import { listGuidedResearchSessions } from "@/lib/live-guided-research-api";
import { listMyDigitalInterviews } from "@/lib/live-interviews";
import { surveyRequest } from "@/lib/survey/runtime-client";
import { getMyToday, type MyTodaySections, type RenderedTaskCard } from "@/lib/live-tasks";
import type { GuidedResearchVisualStage } from "@/lib/guided-research-six-step";

/**
 * Data hooks for Home "Continue Your Work" and "Current Tasks".
 * Each category loads and degrades independently without fabricated placeholders.
 */
export type Load<T> =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly items: T };

type ThreadCards = Awaited<ReturnType<typeof listPersonalThreads>>["groups"][number]["cards"];
export type HomeThread = ThreadCards[number];

export interface HomeCollaborator {
  readonly userId: string;
  readonly displayName: string;
}
export interface HomeProject {
  readonly id: string;
  readonly name: string;
  readonly kind: "workshop" | "general";
  readonly tags: readonly string[];
  /** `null` when not a project member or unavailable; non-null when confirmed member. */
  readonly collaborators: readonly HomeCollaborator[] | null;
}
export interface HomeResearch {
  readonly sessionId: string;
  readonly title: string;
  readonly status: string;
  readonly progress: number;
  /** Route visual stage (import/topic/plan/research/report), distinct from server runtime stage. */
  readonly stage: GuidedResearchVisualStage;
  readonly updatedAt: string;
}
export interface HomeInterview {
  readonly interviewId: string;
  readonly name: string;
  readonly status: string;
  readonly kind: "quick" | "batch";
  readonly expertCount: number;
  readonly completedExpertCount: number;
  readonly href: string;
  readonly updatedAt: string;
}
export interface HomeSurvey {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly collecting: boolean;
  readonly updatedAt: string;
}

const LIMIT = { threads: 4, projects: 4, research: 3, interviews: 3, surveys: 3 } as const;

function byUpdatedDesc<T extends { readonly updatedAt: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

/**
 * Maps server guided-research stage (excluding failed) to the visual route stage.
 */
const RESEARCH_STAGE_TO_VISUAL: Record<"brief" | "directions" | "outline" | "researching" | "report", GuidedResearchVisualStage> = {
  brief: "import", directions: "topic", outline: "plan", researching: "research", report: "report",
};
export function researchVisualStage(stage: keyof typeof RESEARCH_STAGE_TO_VISUAL): GuidedResearchVisualStage {
  return RESEARCH_STAGE_TO_VISUAL[stage];
}

/** Computes the target route for an interview card, matching `/itv` history rules. */
export function interviewHref(row: { interviewId: string; kind: "quick" | "batch"; sourceStep?: string | undefined }): string {
  if (row.kind === "quick") return `/itv/quick/${encodeURIComponent(row.interviewId)}`;
  return `/itv/${encodeURIComponent(row.interviewId)}/${row.sourceStep ?? "setup"}`;
}

function isGuestLocalHomeContext(orgId: string | null): boolean {
  if (orgId === "guest-local-org") return true;
  const token = getStoredSessionToken();
  if (token === "guest-local-offline") return true;
  if (!token && isGuestModeActive()) return true;
  return false;
}

type Refreshable<T> = Load<T> & { refresh?: () => void };

function useLoad<T>(fetcher: (() => Promise<T>) | null, depsKey = ""): Refreshable<T> {
  const refresh = React.useRef<() => void>();
  const [state, setState] = React.useState<Load<T>>({ status: "loading" });
  const ref = React.useRef(fetcher);
  ref.current = fetcher;
  const enabled = fetcher !== null;
  React.useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setState({ status: "loading" });
    let pending = false;
    const load = () => {
      if (pending || !ref.current) return;
      pending = true;
      ref.current()
        .then((items) => { if (!cancelled) setState({ status: "ready", items }); })
        .catch(() => { if (!cancelled) setState({ status: "error" }); })
        .finally(() => { pending = false; });
    };
    refresh.current = load;
    load();
    return () => { cancelled = true; refresh.current = undefined; };
  }, [enabled, depsKey]);
  return { ...state, refresh: () => refresh.current?.() };
}

export function useHomeWork(orgId: string | null, enabled: boolean) {
  const on = orgId !== null && enabled;
  const guestLocal = on && isGuestLocalHomeContext(orgId);
  const depsKey = `${orgId ?? ""}:${guestLocal ? "guest" : "cloud"}`;

  const threads = useLoad<HomeThread[]>(
    on
      ? async () => {
          if (guestLocal) {
            return listGuestThreads().groups.flatMap((g) => g.cards).slice(0, LIMIT.threads);
          }
          const out = await listPersonalThreads({ limit: LIMIT.threads });
          return out.groups.flatMap((g) => g.cards).slice(0, LIMIT.threads);
        }
      : null,
    depsKey,
  );

  const projects = useLoad<HomeProject[]>(
    on
      ? async () => {
          if (guestLocal) return [];
          const all = await listProjects(orgId);
          // Collaborators are aggregated server-side so we never trigger doomed per-project 403s.
          const active = all.filter((p) => p.readOnlyReason !== "archived").slice(0, LIMIT.projects);
          const previews = await getHomeProjectPreviews().then((r) => new Map(r.items.map((i) => [i.projectId, i.members] as const))).catch(() => new Map<string, readonly HomeCollaborator[]>());
          return active.map((p): HomeProject => ({
            id: p.id, name: p.name, kind: p.kind, tags: p.tags, collaborators: previews.get(p.id) ?? null,
          }));
        }
      : null,
    depsKey,
  );

  const research = useLoad<HomeResearch[]>(
    on
      ? async () => {
          if (guestLocal) return [];
          const out = await listGuidedResearchSessions();
          return byUpdatedDesc(out.items).slice(0, LIMIT.research).map((s) => ({
            sessionId: s.sessionId, title: s.title, status: s.status, progress: s.progress,
            stage: researchVisualStage(s.resumeStage), updatedAt: s.updatedAt,
          }));
        }
      : null,
    depsKey,
  );

  const interviews = useLoad<HomeInterview[]>(
    on
      ? async () => {
          if (guestLocal) return [];
          const out = await listMyDigitalInterviews();
          return byUpdatedDesc(out.items).slice(0, LIMIT.interviews).map((r) => ({
            interviewId: r.interviewId, name: r.name, status: r.status, kind: r.kind,
            expertCount: r.expertCount, completedExpertCount: r.completedExpertCount,
            href: interviewHref(r), updatedAt: r.updatedAt,
          }));
        }
      : null,
    depsKey,
  );

  const surveys = useLoad<HomeSurvey[]>(
    on
      ? async () => {
          if (guestLocal) return [];
          const rows = await surveyRequest<Array<{ id: string; title: string; status: string; updatedAt: string; publication?: { status?: string } | null }>>("/surveys");
          return byUpdatedDesc(rows).slice(0, LIMIT.surveys).map((s) => ({
            id: s.id, title: s.title, status: s.status, collecting: s.publication?.status === "collecting", updatedAt: s.updatedAt,
          }));
        }
      : null,
    depsKey,
  );

  return { threads, projects, research, interviews, surveys };
}

export interface HomeTasks {
  readonly anchorProjectName: string;
  readonly mine: readonly RenderedTaskCard[];
  readonly sections?: MyTodaySections;
}

/**
 * Loads "Current Tasks" using the first workshop project where the user is a confirmed member
 * (`collaborators !== null`) to avoid doomed 403s on projects the user only administers.
 */
export function useHomeTasks(projects: Load<HomeProject[]>, enabled: boolean): Refreshable<HomeTasks | null> {
  const anchor = projects.status === "ready" ? (projects.items.find((p) => p.kind === "workshop" && p.collaborators !== null) ?? null) : undefined;
  const fetcher = enabled && anchor !== undefined
    ? async (): Promise<HomeTasks | null> => {
        if (anchor === null) return null;
        const today = await getMyToday(anchor.id);
        const s = today.sections;
        const mine = [...s.awaiting_my_judgment, ...s.my_push_today, ...s.ai_running_for_me].slice(0, 5);
        return { anchorProjectName: anchor.name, mine, sections: s };
      }
    : null;
  const state = useLoad<HomeTasks | null>(fetcher, anchor?.id);
  if (enabled && projects.status === "error") return { status: "error" };
  return state;
}
