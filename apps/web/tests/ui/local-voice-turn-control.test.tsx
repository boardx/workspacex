import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocalVoiceTurnControl } from "@/components/chat/local-voice-turn-control";
import type { ComposerVoicePhase, ComposerVoiceSession } from "@/lib/use-composer-voice-session";
import { I18nProvider } from "@/lib/i18n/provider";

function voiceSession(phase: ComposerVoicePhase): ComposerVoiceSession {
  return {
    phase, totalSeconds: 0, transcribedChars: 0, silentSeconds: 0,
    silenceHint: false, autoPause: false, deviceMenuRequest: 0,
    setAutoPause: vi.fn(), start: vi.fn(), pause: vi.fn(), finish: vi.fn(),
    discard: vi.fn(), undo: vi.fn(), dismiss: vi.fn(), requestDeviceMenu: vi.fn(),
  };
}

function mount(enabled = true) {
  const checkLocalVoice = vi.fn().mockResolvedValue(true);
  const speakLocally = vi.fn().mockResolvedValue(new ArrayBuffer(44));
  const play = vi.fn().mockResolvedValue(undefined);
  const cancelLocalSpeech = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("workspaceXDesktop", { checkLocalVoice, speakLocally, cancelLocalSpeech });
  vi.stubGlobal("Audio", class extends EventTarget { play = play; pause = vi.fn(); });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn().mockReturnValue("blob:voice");
    static revokeObjectURL = vi.fn();
  });
  const send = vi.fn().mockResolvedValue(true);
  const messages = vi.fn().mockReturnValue([]);
  const initial = voiceSession("idle");
  const view = (voice: ComposerVoiceSession, inputDraft = "") => (
    <I18nProvider initialLocale="en">
      <LocalVoiceTurnControl {...{ enabled, voice, inputDraft, send, messages }} disabled={false} />
    </I18nProvider>
  );
  const { rerender } = render(view(initial));
  return {
    initial, send, messages, checkLocalVoice, speakLocally, play,
    update: (voice: ComposerVoiceSession, text?: string) => rerender(view(voice, text)),
  };
}

afterEach(() => vi.unstubAllGlobals());

it("sends finalized transcription once and reads aloud only the corresponding reply", async () => {
  const { initial, send, messages, speakLocally, play, update } = mount();
  send.mockImplementation(async (text, { clientMessageId }) => {
    messages.mockReturnValue([
      { id: "old", role: "assistant", content: "Yesterday's reply" },
      { id: clientMessageId, role: "user", content: text },
      { id: "new", role: "assistant", content: "Today's reply" },
    ]);
    return true;
  });
  fireEvent.click(await screen.findByRole("button", { name: "Local voice chat" }));
  expect(initial.start).toHaveBeenCalledOnce();
  const listening = voiceSession("listening");
  update(listening, "partial");
  fireEvent.click(screen.getByRole("button", { name: "Finish and send" }));
  expect(listening.finish).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  update(voiceSession("done"), "final transcription");
  await waitFor(() => expect(play).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledWith("final transcription", {
    attachments: [], clientMessageId: expect.any(String),
  });
  expect(speakLocally).toHaveBeenCalledOnce();
  expect(speakLocally).toHaveBeenCalledWith("Today's reply");
});

it("never reads another turn or a historical reply", async () => {
  const { send, messages, speakLocally, update } = mount();
  messages.mockReturnValue([{ id: "stale", role: "assistant", content: "Previous reply" }]);
  fireEvent.click(await screen.findByRole("button", { name: "Local voice chat" }));
  update(voiceSession("listening"));
  fireEvent.click(screen.getByRole("button", { name: "Finish and send" }));
  update(voiceSession("done"), "new transcription");
  await screen.findByRole("button", { name: "Local voice chat" });
  expect(send).toHaveBeenCalledOnce();
  expect(speakLocally).not.toHaveBeenCalled();
});

it("suppresses playback after the user stops waiting", async () => {
  const { send, messages, speakLocally, update } = mount();
  let complete!: (accepted: boolean) => void;
  send.mockImplementation((text, { clientMessageId }) => {
    messages.mockReturnValue([
      { id: clientMessageId, role: "user", content: text },
      { id: "new", role: "assistant", content: "Delayed reply" },
    ]);
    return new Promise<boolean>(resolve => { complete = resolve; });
  });
  fireEvent.click(await screen.findByRole("button", { name: "Local voice chat" }));
  update(voiceSession("listening"));
  fireEvent.click(screen.getByRole("button", { name: "Finish and send" }));
  update(voiceSession("done"), "new transcription");
  fireEvent.click(await screen.findByRole("button", { name: "Stop waiting for speech" }));
  await act(async () => { complete(true); });
  expect(speakLocally).not.toHaveBeenCalled();
});

it("only sends after the explicit voice send action", async () => {
  const { send, update } = mount();
  fireEvent.click(await screen.findByRole("button", { name: "Local voice chat" }));
  update(voiceSession("done"), "keep this as a draft");
  await screen.findByRole("button", { name: "Local voice chat" });
  expect(send).not.toHaveBeenCalled();
});

it("does not query native voice from an online conversation", () => {
  const { checkLocalVoice } = mount(false);
  expect(screen.queryByRole("button", { name: "Local voice chat" })).toBeNull();
  expect(checkLocalVoice).not.toHaveBeenCalled();
});


it("reads the answer after a tool-only assistant message", async () => {
  const { send, messages, speakLocally, update } = mount();
  send.mockImplementation(async (text, { clientMessageId }) => {
    messages.mockReturnValue([
      { id: clientMessageId, role: "user", content: text },
      { id: "call", role: "assistant", content: "", toolCalls: [{ id: "python", type: "function" }] },
      { id: "tool", role: "tool", content: "5", toolCallId: "python" },
      { id: "answer", role: "assistant", content: "The answer is 5." },
    ]);
    return true;
  });
  fireEvent.click(await screen.findByRole("button", { name: "Local voice chat" }));
  update(voiceSession("listening"));
  fireEvent.click(screen.getByRole("button", { name: "Finish and send" }));
  update(voiceSession("done"), "Use the calculator to answer two plus three.");
  await waitFor(() => expect(speakLocally).toHaveBeenCalledWith("The answer is 5."));
});

it("does not read a later turn when the current turn has no spoken text", async () => {
  const { send, messages, speakLocally, update } = mount();
  send.mockImplementation(async (text, { clientMessageId }) => {
    messages.mockReturnValue([
      { id: clientMessageId, role: "user", content: text },
      { id: "call", role: "assistant", content: " " },
      { id: "next", role: "user", content: "Another question" },
      { id: "answer", role: "assistant", content: "Another answer" },
    ]);
    return true;
  });
  fireEvent.click(await screen.findByRole("button", { name: "Local voice chat" }));
  update(voiceSession("listening"));
  fireEvent.click(screen.getByRole("button", { name: "Finish and send" }));
  update(voiceSession("done"), "first question");
  await screen.findByRole("button", { name: "Local voice chat" });
  expect(speakLocally).not.toHaveBeenCalled();
});
