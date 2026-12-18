import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CreateTranscriptionDialog } from "@/components/rec/create-transcription-dialog";
import { TranscriptionHistory } from "@/components/rec/transcription-history";
import { ApiError } from "@/lib/api-client";

const api = vi.hoisted(() => ({
  list: vi.fn(), tags: vi.fn(), read: vi.fn(), save: vi.fn(), remove: vi.fn(), stop: vi.fn(),
  create: vi.fn(), link: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/rec",
}));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ session: { sessionToken: "mine", currentOrgId: "org" } }),
}));
vi.mock("@/lib/live-personal-transcriptions", () => ({
  createPersonalTranscription: api.create,
  listPersonalTranscriptions: api.list, listPersonalTranscriptionTags: api.tags,
  readPersonalTranscription: api.read, updatePersonalTranscriptionMetadata: api.save,
  deletePersonalTranscription: api.remove, stopPersonalTranscription: api.stop,
}));
vi.mock("@/lib/live-project-resources", () => ({ linkProjectResource: api.link }));

const note = {
  sessionId: "a", status: "idle", durationMs: 1000, name: "项目周会", tags: ["Beta"],
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:01Z",
};
const other = { ...note, sessionId: "b", name: "访谈记录" };

beforeEach(() => {
  vi.resetAllMocks();
  api.list.mockResolvedValue({ items: [note], nextCursor: null });
  api.tags.mockResolvedValue({ tags: ["Beta", "Alpha"] });
  api.save.mockResolvedValue(note);
  api.remove.mockResolvedValue({ deleted: true });
});

async function showHistory() {
  render(<TranscriptionHistory uiState="default" />);
  await screen.findByTestId("rec-history-open-a");
}

async function choose(action: "edit" | "delete" | "stop") {
  fireEvent.pointerDown(screen.getByTestId("rec-history-more-a"), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByTestId(`rec-history-${action}-a`));
}

it("locks creation before invoking the request and unlocks on rejection", async () => {
  const create = vi.fn().mockImplementationOnce(() => {
    fireEvent.submit(screen.getByTestId("rec-create-submit").closest("form")!);
    return Promise.reject(new Error("offline"));
  });
  render(<CreateTranscriptionDialog open onOpenChange={vi.fn()} onCreate={create} />);
  const submit = screen.getByTestId("rec-create-submit");
  fireEvent.click(submit);
  await screen.findByRole("alert");
  expect(create).toHaveBeenCalledOnce();
  fireEvent.click(submit);
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
});

it("merges rapid search input into one request without displaying the prior filter", async () => {
  await showHistory();
  const field = screen.getByTestId("rec-history-search");
  for (const value of ["项", "项目", "项目周"]) fireEvent.change(field, { target: { value } });
  expect(screen.queryByTestId("rec-history-card-a")).not.toBeInTheDocument();
  await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ query: "项目周" }, "mine", expect.any(AbortSignal)));
  expect(api.list).toHaveBeenCalledTimes(2);
});

it.each(["create", "link"] as const)("ignores a late %s result after leaving history", async (step) => {
  let finish!: (value: typeof note) => void;
  api.create.mockResolvedValue(note);
  api[step].mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<TranscriptionHistory uiState="default" projectId="old" initialCreateOpen />);
  fireEvent.click(await screen.findByTestId("rec-create-submit"));
  await waitFor(() => expect(api[step]).toHaveBeenCalledOnce());
  view.unmount();
  const before = window.location.href;
  window.history.replaceState({}, "", "/rec?create=1&projectId=new");
  try {
    await act(async () => finish(note));
    expect(window.location.search).toBe("?create=1&projectId=new");
    if (step === "create") expect(api.link).not.toHaveBeenCalled();
  } finally {
    window.history.replaceState({}, "", before);
  }
});

it("sorts and de-duplicates exact tags while keeping case-sensitive filter identities", async () => {
  api.tags.mockResolvedValue({ tags: ["Zulu", "alpha", "alpha", "Alpha"] });
  await showHistory();
  const filters = screen.getByTestId("rec-history-tag-all").parentElement!;
  const buttons = within(filters).getAllByRole("button");
  expect(buttons.slice(1).map(button => button.textContent)).toEqual(["alpha", "Alpha", "Zulu"]);
  fireEvent.click(screen.getByTestId("rec-history-tag-Alpha"));
  await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ tag: "Alpha" }, "mine", expect.any(AbortSignal)));
});

it("offers real unselected tags in edit and saves the chosen suggestion", async () => {
  await showHistory();
  await choose("edit");
  expect(screen.queryByTestId("rec-edit-tag-suggestion-Beta")).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId("rec-edit-tag-suggestion-Alpha"));
  fireEvent.click(screen.getByTestId("rec-edit-submit"));
  await waitFor(() => expect(api.save).toHaveBeenCalledWith("a", { name: note.name, tags: ["Beta", "Alpha"] }, "mine"));
});

it("closes an unchanged edit without rewriting metadata or bumping its sort position", async () => {
  await showHistory();
  await choose("edit");
  fireEvent.change(screen.getByTestId("rec-edit-name"), { target: { value: `  ${note.name} ` } });
  fireEvent.click(screen.getByTestId("rec-edit-submit"));
  await waitFor(() => expect(screen.queryByTestId("rec-edit-dialog")).not.toBeInTheDocument());
  expect(api.save).not.toHaveBeenCalled();
  expect(api.list).toHaveBeenCalledOnce();
});

it("prevents a late detail read from navigating over a management dialog", async () => {
  let resolve!: (detail: typeof note & { content: string }) => void;
  api.read.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await showHistory();
  fireEvent.click(screen.getByTestId("rec-history-open-a"));
  await choose("delete");
  expect(api.read.mock.calls[0]![2].aborted).toBe(true);
  await act(async () => resolve({ ...note, content: "旧正文" }));
  expect(screen.getByTestId("rec-delete-dialog")).toBeVisible();
  expect(api.remove).not.toHaveBeenCalled();
});

it("refreshes after deletion, showing new cards without reviving a stale deleted copy", async () => {
  await showHistory();
  api.list.mockResolvedValueOnce({ items: [other, note], nextCursor: null });
  await choose("delete");
  fireEvent.click(screen.getByTestId("rec-delete-confirm"));
  expect(await screen.findByTestId("rec-history-card-b")).toBeVisible();
  expect(screen.queryByTestId("rec-history-card-a")).not.toBeInTheDocument();
  expect(api.list).toHaveBeenCalledTimes(2);
});

it("only locks the card being stopped, and unlocks it even on failure", async () => {
  let reject!: (error: Error) => void;
  api.stop.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  api.list.mockResolvedValue({ items: [{ ...note, status: "recording" }, other], nextCursor: null });
  await showHistory();
  await choose("stop");
  expect(screen.getByTestId("rec-history-more-a")).toBeDisabled();
  expect(screen.getByTestId("rec-history-open-a")).toBeDisabled();
  expect(screen.getByTestId("rec-history-open-b")).toBeEnabled();
  await act(async () => reject(new Error("offline")));
  expect(screen.getByTestId("rec-history-more-a")).toBeEnabled();
  expect(screen.getByTestId("rec-history-open-a")).toBeEnabled();
});

it("keeps same-filter cards on transient refresh failure but hides them if access is denied", async () => {
  api.list.mockResolvedValueOnce({ items: [note, other], nextCursor: null })
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", null));
  await showHistory();
  await choose("delete");
  fireEvent.click(screen.getByTestId("rec-delete-confirm"));
  const reload = await screen.findByRole("button", { name: "重新加载" });
  expect(screen.getByTestId("rec-history-card-b")).toBeVisible();
  expect(screen.queryByTestId("rec-history-count")).not.toBeInTheDocument();
  fireEvent.click(reload);
  await screen.findByTestId("rec-history-error");
  expect(screen.queryByTestId("rec-history-card-b")).not.toBeInTheDocument();
});

it("keeps a historical item usable even if its persisted timestamp cannot be formatted", async () => {
  api.list.mockResolvedValue({ items: [{ ...note, updatedAt: "invalid" }, other], nextCursor: null });
  await showHistory();
  expect(screen.getByTestId("rec-history-card-a").querySelector("time")).toBeNull();
  expect(screen.getByTestId("rec-history-card-b").querySelector("time")).toHaveAttribute("datetime", other.updatedAt);
});
