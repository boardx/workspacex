import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/lib/api-client";

const mockSessionState = vi.hoisted(() => ({
  session: {
    currentOrgId: "guest-local-org",
    userId: "guest-local-user",
    sessionToken: "guest-local-offline",
  },
  identity: { orgRole: "admin" as const },
  status: "authenticated" as const,
}));

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  loadAidtCourseGroups: vi.fn(),
  loadDigitalInterviewHistory: vi.fn(),
  loadDigitalExperts: vi.fn(),
  surveyRequest: vi.fn(),
  listPersonalTranscriptions: vi.fn(),
  listPersonalTranscriptionTags: vi.fn(),
  listGuidedResearchSessions: vi.fn(),
  fetchPersonalKnowledge: vi.fn(),
  fetchBrainOverview: vi.fn(),
  listProjects: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/research",
  useSearchParams: () => new URLSearchParams("guest=1"),
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => mockSessionState,
  useOptionalSession: () => mockSessionState,
}));

vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div data-testid="mock-app-shell">{children}</div>,
}));

vi.mock("@/features/aidt/lib/aidt-module-config", () => ({
  isAidtModuleEnabled: () => true,
}));

vi.mock("@/features/aidt/lib/aidt-course-context", () => ({
  loadAidtCourseGroups: mocks.loadAidtCourseGroups,
}));

vi.mock("@/features/aidt/components/aidt-studio-frame", () => ({
  AidtStudioFrame: () => <div data-testid="aidt-studio-frame-direct">AIDT 7-Step Studio</div>,
}));

vi.mock("@/lib/live-projects", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-projects")>();
  return {
    ...actual,
    listProjects: mocks.listProjects,
  };
});

vi.mock("@/lib/interview-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/interview-api")>();
  return {
    ...actual,
    loadDigitalInterviewHistory: mocks.loadDigitalInterviewHistory,
    loadDigitalExperts: mocks.loadDigitalExperts,
  };
});

vi.mock("@/components/itv/interview-expert-library", () => ({
  InterviewExpertLibrary: ({ onCount }: { onCount?: (n: number) => void }) => {
    React.useEffect(() => { onCount?.(104); }, [onCount]);
    return <div data-testid="builtin-104-experts">104 Built-in Experts</div>;
  },
}));

vi.mock("@/components/itv/digital-interview-create-modal", () => ({
  DigitalInterviewCreateModal: () => null,
}));

vi.mock("@/lib/survey/runtime-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/survey/runtime-client")>();
  return {
    ...actual,
    surveyRequest: mocks.surveyRequest,
  };
});

vi.mock("@/lib/live-personal-transcriptions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-personal-transcriptions")>();
  return {
    ...actual,
    listPersonalTranscriptions: mocks.listPersonalTranscriptions,
    listPersonalTranscriptionTags: mocks.listPersonalTranscriptionTags,
  };
});

vi.mock("@/lib/guided-research-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/guided-research-api")>();
  return {
    ...actual,
    listGuidedResearchSessions: mocks.listGuidedResearchSessions,
  };
});

vi.mock("@/lib/knowledge-graph-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/knowledge-graph-api")>();
  return {
    ...actual,
    fetchPersonalKnowledge: mocks.fetchPersonalKnowledge,
    fetchBrainOverview: mocks.fetchBrainOverview,
  };
});

vi.mock("@/components/brain/consolidation-history", () => ({
  ConsolidationHistory: () => null,
}));

vi.mock("@/lib/i18n/server", () => ({
  readLocale: () => "en",
}));

import {
  createGuestInterview,
  createGuestResearchSession,
  createGuestTranscription,
  listGuestProjects,
  listGuestSurveys,
} from "@/lib/guest-workspace-store";
import { ProjectsScreen } from "@/components/projects/projects-screen";
import { AidtHome } from "@/features/aidt/components/aidt-home";
import { InterviewStudioHome } from "@/components/itv/interview-studio-home";
import { LiveSurveyLibrary } from "@/components/survey/live/survey-library";
import { TranscriptionHistory } from "@/components/rec/transcription-history";
import { ResearchStudioApp } from "@/components/research-studio/research-studio-app";
import { BrainScreen } from "@/components/brain/brain-screen";
import RecPage from "@/app/rec/page";

function unauthorized(): ApiError {
  return new ApiError(401, "UNAUTHORIZED", "Authentication required");
}

describe("Rounds E05-E10: Guest mode studio & projects fallback (zero 401 errors)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    mocks.listProjects.mockRejectedValue(unauthorized());
    mocks.loadAidtCourseGroups.mockRejectedValue(unauthorized());
    mocks.loadDigitalInterviewHistory.mockRejectedValue(unauthorized());
    mocks.loadDigitalExperts.mockRejectedValue(unauthorized());
    mocks.surveyRequest.mockRejectedValue(unauthorized());
    mocks.listPersonalTranscriptions.mockRejectedValue(unauthorized());
    mocks.listPersonalTranscriptionTags.mockRejectedValue(unauthorized());
    mocks.listGuidedResearchSessions.mockRejectedValue(unauthorized());
    mocks.fetchPersonalKnowledge.mockRejectedValue(unauthorized());
    mocks.fetchBrainOverview.mockRejectedValue(unauthorized());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("E05 ProjectsScreen falls back to localStorage on 401, creates a local project, and links to Project Brain", async () => {
    render(<ProjectsScreen />);

    await screen.findByTestId("projects-list-empty");
    expect(screen.queryByTestId("projects-list-error")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("projects-new"));
    fireEvent.change(screen.getByTestId("project-new-name"), { target: { value: "Guest Launch Plan" } });
    fireEvent.click(screen.getByTestId("project-new-create"));

    const list = await screen.findByTestId("projects-list");
    expect(within(list).getByText("Guest Launch Plan")).toBeInTheDocument();

    const stored = listGuestProjects();
    expect(stored).toHaveLength(1);
    const createdId = stored[0]!.id;
    expect(screen.getByTestId(`projects-card-${createdId}-enter`)).toHaveAttribute(
      "href",
      `/projects/${createdId}?org=guest-local-org&guest=1`,
    );
    expect(screen.getByTestId(`projects-card-${createdId}-brain`)).toHaveAttribute(
      "href",
      `/project/${createdId}/brain?guest=1`,
    );
  });

  it("E06 AidtHome opens AidtStudioFrame directly in guest mode without calling cloud groups or showing empty lobby", () => {
    render(<AidtHome />);

    expect(screen.getByTestId("aidt-studio-frame-direct")).toBeInTheDocument();
    expect(screen.queryByTestId("aidt-home-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("aidt-home-empty")).not.toBeInTheDocument();
    expect(mocks.loadAidtCourseGroups).not.toHaveBeenCalled();
  });

  it("E07 InterviewStudioHome falls back to local history and built-in 104 experts on 401", async () => {
    const localRow = createGuestInterview({ name: "Guest Discovery Interview", topic: "Onboarding flow" });
    const view = render(<InterviewStudioHome />);

    expect(await screen.findByTestId(`itv-history-card-${localRow.interviewId}`)).toBeInTheDocument();
    expect(screen.queryByTestId("itv-history-error")).not.toBeInTheDocument();
    view.unmount();

    render(<InterviewStudioHome initialTab="experts" />);
    expect(await screen.findByTestId("builtin-104-experts")).toBeInTheDocument();
    expect(screen.queryByTestId("itv-experts-error")).not.toBeInTheDocument();
  });

  it("E08 LiveSurveyLibrary falls back to localStorage on 401 and creates a local survey", async () => {
    render(<LiveSurveyLibrary />);

    await screen.findByTestId("empty");
    expect(screen.queryByTestId("err-survey-library")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("survey-create-primary"));
    fireEvent.change(screen.getByTestId("survey-guest-create-name"), { target: { value: "Guest NPS Pulse" } });
    fireEvent.click(screen.getByTestId("survey-guest-create-submit"));

    await waitFor(() => expect(listGuestSurveys()).toHaveLength(1));
    expect(await screen.findByText("Guest NPS Pulse")).toBeInTheDocument();
    expect(screen.queryByTestId("err-survey-library")).not.toBeInTheDocument();
  });

  it("E09 TranscriptionHistory falls back to localStorage on 401 and RecPage does not leak org-yuanyang", async () => {
    const saved = createGuestTranscription({ name: "Guest Field Note", tags: ["field"] });
    render(<TranscriptionHistory uiState="default" />);

    expect(await screen.findByTestId(`rec-history-card-${saved.sessionId}`)).toBeInTheDocument();
    expect(screen.queryByTestId("rec-history-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("rec-history-tag-error")).not.toBeInTheDocument();

    const pageElement = RecPage({ searchParams: {} });
    expect(pageElement.props.identity.org.id).not.toBe("org-yuanyang");
    expect(pageElement.props.identity.org.kind).toBe("personal-local");
  });

  it("E10a ResearchStudioApp falls back to local sessions on 401 and links to /research/new?guest=1", async () => {
    const localSession = createGuestResearchSession({ title: "Guest Market Scan", topic: "AI workspace tools" });
    render(
      <ResearchStudioApp
        uiState="default"
        screen="list"
        view="owner"
        flow="home"
        qs={{}}
      />,
    );

    expect(await screen.findByTestId(`research-history-${localSession.sessionId}`)).toBeInTheDocument();
    expect(screen.queryByTestId("research-history-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("research-create")).toHaveAttribute("href", "/research/new?guest=1");
  });

  it("E10b BrainScreen renders a clean local personal knowledge workspace instead of denied/dep-failed on 401", async () => {
    render(<BrainScreen />);

    expect(await screen.findByTestId("brain-tabs")).toBeInTheDocument();
    expect(screen.getByTestId("brain-tab-personal")).toBeInTheDocument();
    expect(screen.getByTestId("brain-tab-sessions")).toBeInTheDocument();
    expect(screen.getByTestId("brain-tab-shared")).toBeInTheDocument();
    expect(screen.queryByTestId("state-dep-failed")).not.toBeInTheDocument();
    expect(screen.queryByTestId("state-denied")).not.toBeInTheDocument();
  });
});
