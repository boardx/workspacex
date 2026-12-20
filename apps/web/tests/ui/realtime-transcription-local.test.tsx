import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import { TranscriptionHistory } from "@/components/rec/transcription-history";
import {
  createGuestTranscription, deleteGuestTranscription, GUEST_LOCAL_OFFLINE_TOKEN, GUEST_TRANSCRIPTIONS_STORAGE_KEY,
  readGuestTranscription, updateGuestTranscriptionContent,
} from "@/lib/guest-workspace-store";

const api = vi.hoisted(() => ({
  token: "", list: vi.fn(), tags: vi.fn(), read: vi.fn(), open: vi.fn(), update: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}), useSearchParams: () => new URLSearchParams(), usePathname: () => "/rec",
}));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ session: { sessionToken: api.token, currentOrgId: "test" } }),
}));
vi.mock("@/lib/BoardxRealtimeAsrClient", () => ({ openBoardxRealtimeAsr: api.open }));
vi.mock("@/lib/live-personal-transcriptions", () => ({
  listPersonalTranscriptions: api.list, listPersonalTranscriptionTags: api.tags,
  readPersonalTranscription: api.read, updatePersonalTranscriptionContent: api.update,
}));

beforeEach(() => {
  vi.resetAllMocks();
  api.token = GUEST_LOCAL_OFFLINE_TOKEN;
  api.list.mockRejectedValue(new TypeError("offline"));
  api.tags.mockRejectedValue(new TypeError("offline"));
  api.read.mockRejectedValue(new TypeError("offline"));
});

afterEach(() => {
  localStorage.removeItem(GUEST_TRANSCRIPTIONS_STORAGE_KEY);
  window.history.replaceState(null, "", "/rec");
});

it("explains offline storage and never opens ASR on a newly created local note", async () => {
  render(<TranscriptionHistory uiState="default" />);
  await waitFor(() => expect(screen.getByTestId("rec-mic-readiness-banner")).toHaveTextContent("本机"));
  expect(screen.getByRole("button", { name: "重新加载" })).toBeEnabled();
  fireEvent.click(screen.getByTestId("rec-create-open"));
  fireEvent.click(await screen.findByTestId("rec-create-submit"));
  const toggle = await screen.findByTestId("rec-live-toggle");
  expect(toggle).toBeDisabled();
  expect(toggle).toHaveAccessibleDescription(/本机/);
  fireEvent.click(toggle);
  expect(api.open).not.toHaveBeenCalled();
  expect(screen.getByTestId("rec-live-edit")).toBeEnabled();
  expect(screen.getByTestId("rec-live-back")).toBeEnabled();
});

it("guides cloud guests to sign in and keeps local text out of the Brain action", async () => {
  api.list.mockRejectedValue(new ApiError(401, "GUEST_LOCAL_OFFLINE", {}));
  const { sessionId } = createGuestTranscription({ name: "本机记录" });
  updateGuestTranscriptionContent(sessionId, "仅保存在浏览器中的文本");
  render(<TranscriptionHistory uiState="default" />);
  const open = await screen.findByTestId(`rec-history-open-${sessionId}`);
  expect(screen.getByTestId("rec-mic-readiness-banner")).toHaveTextContent("登录");
  expect(screen.queryByRole("button", { name: "重新加载" })).toBeNull();
  expect(screen.getByTestId(`rec-history-card-${sessionId}`)).toHaveTextContent("仅本机");
  expect(screen.queryByText("可续录")).toBeNull();
  fireEvent.click(open);
  expect(screen.getByTestId("rec-live-reading-hint")).toHaveTextContent("登录");
  fireEvent.click(screen.getByRole("button", { name: "检查麦克风" }));
  expect(screen.queryByText(/关闭麦克风检查后即可开始/)).toBeNull();
  expect(screen.getByTestId("rec-live-toggle")).toHaveAccessibleDescription(/本机/);
  expect(screen.queryByTestId("rec-live-distill-brain")).toBeNull();
  expect(screen.queryByRole("button", { name: "专名纠正" })).toBeNull();
  expect(screen.getByTestId("rec-live-export-txt")).toBeEnabled();
  expect(screen.getByTestId("rec-live-edit")).toBeEnabled();
});

it("restores the local link and keeps edits local even when the remote list recovers", async () => {
  const { sessionId } = createGuestTranscription({ name: "本地评审" });
  updateGuestTranscriptionContent(sessionId, "目标一");
  api.list.mockResolvedValue({ items: [], nextCursor: null });
  render(<TranscriptionHistory uiState="default" initialSessionId={sessionId} />);
  await screen.findByText("目标一");
  expect(api.read).not.toHaveBeenCalled();
  expect(screen.queryByTestId("rec-live-distill-brain")).toBeNull();
  fireEvent.click(screen.getByTestId("rec-live-edit"));
  expect(screen.queryByRole("button", { name: "专名纠正" })).toBeNull();
  fireEvent.change(screen.getByTestId("rec-live-editor"), { target: { value: "目标二" } });
  fireEvent.click(screen.getByTestId("rec-live-save"));
  await screen.findByText("目标二");
  expect(api.update).not.toHaveBeenCalled();
  expect(readGuestTranscription(sessionId)?.content).toBe("目标二");
  expect(screen.getByTestId("rec-live-toggle")).toBeDisabled();
  fireEvent.click(screen.getByTestId("rec-live-back"));
  expect(screen.queryByTestId("rec-live-workspace")).toBeNull();
});

it("retains an unsaved draft when the note was removed in another tab", async () => {
  const { sessionId } = createGuestTranscription({ name: "本地评审" });
  render(<TranscriptionHistory uiState="default" />);
  fireEvent.click(await screen.findByTestId(`rec-history-open-${sessionId}`));
  fireEvent.click(screen.getByTestId("rec-live-edit"));
  fireEvent.change(screen.getByTestId("rec-live-editor"), { target: { value: "仅有的草稿" } });
  deleteGuestTranscription(sessionId);
  fireEvent.click(screen.getByTestId("rec-live-save"));
  expect(await screen.findByRole("alert")).toHaveTextContent("正文保存失败");
  expect(screen.getByTestId("rec-live-editor")).toHaveValue("仅有的草稿");
});

it("does not open browser guest data when a signed-in user follows the same link", async () => {
  const { sessionId } = createGuestTranscription({ name: "私人草稿" });
  api.token = "signed-in";
  render(<TranscriptionHistory uiState="default" initialSessionId={sessionId} />);
  await waitFor(() => expect(api.read).toHaveBeenCalledOnce());
  expect(screen.queryByTestId("rec-live-workspace")).toBeNull();
});
