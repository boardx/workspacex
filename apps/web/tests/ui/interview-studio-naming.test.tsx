import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { interview } from "@repo/contracts";
import { GUEST_LOCAL_OFFLINE_TOKEN } from "@/lib/guest-workspace-store";
import { createDigitalInterviewDraft, loadDigitalInterview } from "@/lib/itv-guest-runtime";
import { InterviewStudioHome } from "@/components/itv/interview-studio-home";
import { InterviewWorkspace } from "@/components/itv/studio/workspace";
import { putStudio } from "@/components/itv/studio/studio-store";
import { readStudy } from "@/components/itv/studio/live-data";
import type { StudioData } from "@/components/itv/studio/studio-types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ session: { sessionToken: GUEST_LOCAL_OFFLINE_TOKEN } }),
  useSession: () => ({ session: { sessionToken: GUEST_LOCAL_OFFLINE_TOKEN } }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const brief = "供应商入围条件";
const data: StudioData = {
  title: "采购 · 第二轮",
  brief,
  mode: "real",
  stage: "real-people",
  tags: [],
  payload: {},
  summary: { people: 0, total: 0, done: 0, recordings: 0, roster: "" },
};

it("uses the topic in real questions and never regenerates a saved outline on rename", () => {
  const study = readStudy(data)!;
  expect(study.items[0]!.text).toContain(brief);
  expect(study.items[0]!.text).not.toContain(data.title);
  study.items[0]!.text = "自定义首题";
  expect(readStudy({ ...data, title: "第三轮", payload: study })).toEqual(study);
});

it("keeps long or multiline topics valid when excerpting an initial question", () => {
  const long = { ...data, brief: "研".repeat(59) + "💡\n" + "题".repeat(1000) };
  const payload = readStudy(long)!;
  expect(payload.items[0]!.text.length).toBeLessThan(120);
  expect(interview.DigitalInterviewStudioData.safeParse({ ...long, payload }).success).toBe(true);
});

it("keeps the first-screen name, topic search and reopened workspace in sync after renaming", async () => {
  localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, GUEST_LOCAL_OFFLINE_TOKEN);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  const create = async (snapshot: StudioData) => {
    const draft = await createDigitalInterviewDraft({
      name: snapshot.title,
      tags: [],
      requestId: crypto.randomUUID(),
      scope: { kind: "none", projectId: null, researchProjectId: null },
    });
    await putStudio("guest", draft.interviewId, 0, snapshot);
    return draft.interviewId;
  };
  const sim = await create({ ...data, mode: "sim", stage: "sim-people", title: "采购 · 初访" });
  const real = await create(data);
  const home = render(<InterviewStudioHome />);
  const card = (id: string) => screen.getByTestId("itv-history-card-" + id);
  const search = (value: string) =>
    fireEvent.change(screen.getByTestId("itv-history-search"), { target: { value } });
  await waitFor(() => expect(screen.getAllByText(brief)).toHaveLength(2));
  search(brief);
  expect(within(card(sim)).getByRole("heading")).toHaveTextContent("采购 · 初访");
  expect(within(card(real)).getByRole("heading")).toHaveTextContent(data.title);
  search("第二轮");
  expect(screen.queryByTestId("itv-history-card-" + sim)).not.toBeInTheDocument();
  search("");
  const trigger = screen.getByTestId("itv-history-actions-" + real);
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.pointerUp(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByTestId("itv-history-edit-" + real));
  const updated = "采购 · 财务复访";
  fireEvent.change(screen.getByTestId("itv-edit-name"), { target: { value: updated } });
  fireEvent.click(screen.getByTestId("itv-edit-submit"));
  await waitFor(() => expect(within(card(real)).getByRole("heading")).toHaveTextContent(updated));
  expect(card(real)).toHaveTextContent(brief);
  expect(card(sim)).toHaveTextContent("采购 · 初访");
  search("第二轮");
  expect(screen.queryByTestId("itv-history-card-" + real)).not.toBeInTheDocument();
  search("财务");
  expect(card(real)).toHaveTextContent(brief);
  fireEvent.click(screen.getByTestId("itv-create"));
  const title = await screen.findByTestId("itv-create-name");
  fireEvent.change(title, { target: { value: data.title } });
  expect(title).not.toHaveAccessibleDescription(/已有同名访谈/);
  fireEvent.change(title, { target: { value: updated } });
  expect(title).toHaveAccessibleDescription(/已有同名访谈/);
  home.unmount();
  const identity = await loadDigitalInterview(real);
  if (!("revisionId" in identity)) throw new Error("Expected a guest workflow, not a mock draft");
  render(<InterviewWorkspace identity={identity} />);
  expect(await screen.findByTestId("screen-real-people")).toHaveTextContent(updated);
  expect(screen.getByTestId("screen-real-people")).toHaveTextContent(brief);
});
