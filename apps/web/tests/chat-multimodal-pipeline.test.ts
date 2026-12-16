import { describe, expect, it, vi } from "vitest";
import {
  preprocessChatAttachmentsLocally,
  selectAttachmentCapability,
} from "../lib/chat-multimodal-pipeline";

describe("chat-multimodal-pipeline (RT2-104)", () => {
  it("maps MIME types to the expected Local AI Runtime 2.0 capability", () => {
    expect(selectAttachmentCapability("image/png")).toBe("vision.analyze");
    expect(selectAttachmentCapability("audio/wav")).toBe("audio.transcribe");
    expect(selectAttachmentCapability("application/pdf")).toBe("document.ocr");
    expect(selectAttachmentCapability("text/plain")).toBeNull();
  });

  it("extracts structured chunks with provenance and skips unsupported files", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        output: { text: "Whiteboard sticky note: Launch v0.3.17" },
        provenance: { modelId: "qwen3.5:4b", backend: "ollama", simulated: false },
      }),
    })) as unknown as typeof fetch;

    const result = await preprocessChatAttachmentsLocally({
      securityMode: "local-only",
      fetchImpl,
      attachments: [
        { id: "a1", name: "board.png", mimeType: "image/png", contentRef: "/tmp/board.png" },
        { id: "a2", name: "notes.txt", mimeType: "text/plain", contentRef: "/tmp/notes.txt" },
      ],
    });

    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.capability).toBe("vision.analyze");
    expect(result.chunks[0]?.extractedText).toContain("Launch v0.3.17");
    expect(result.chunks[0]?.provenance.simulated).toBe(false);
    expect(result.skipped).toEqual([{ attachmentId: "a2", reason: "UNSUPPORTED_MIME:text/plain" }]);
  });
});
