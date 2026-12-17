import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { LiveSurveyLibrary } from "@/components/survey/live/survey-library";
import { SurveyTemplateLibrary } from "@/components/survey/library/template-library";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/studio/survey",
  useSearchParams: () => new URLSearchParams("guest=1"),
}));

vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({
    status: "authenticated",
    session: {
      sessionToken: "guest-local-offline",
      userId: "guest-local",
      currentOrgId: "org-local",
    },
  }),
}));

const surveyRequestMock = vi.fn();

vi.mock("@/lib/survey/runtime-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/survey/runtime-client")>();
  return {
    ...actual,
    surveyRequest: (...args: unknown[]) => surveyRequestMock(...args),
  };
});

describe("/studio/survey?guest=1 local gateway envelope handling", () => {
  afterEach(() => {
    cleanup();
    surveyRequestMock.mockReset();
    mockPush.mockReset();
  });

  it("renders empty state cleanly without crashing when /surveys returns { items: [] }", async () => {
    surveyRequestMock.mockResolvedValueOnce({ items: [] });

    render(<LiveSurveyLibrary />);

    await waitFor(() => {
      expect(screen.getByTestId("empty")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("err-survey-library")).toBeNull();
  });

  it("renders templates cleanly without crashing when /surveys/templates returns { items: [{ id: 'stpl-product-nps', ... }] }", async () => {
    surveyRequestMock.mockResolvedValueOnce({
      items: [
        {
          id: "stpl-product-nps",
          title: "Product NPS Survey",
          category: "product",
        },
      ],
    });

    render(<SurveyTemplateLibrary kind="question" />);

    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });
});
