import { describe, expect, it, vi } from "vitest";
import {
  describeAttachmentSkipReason,
  isRealVerifiedMultimodalChunk,
  preprocessChatAttachmentsLocally,
} from "../../lib/chat-multimodal-pipeline";

describe("chat-multimodal-pipeline provenance (BL-005)", () => {
  it("T1: strictly preserves simulated: true from OCR provenance and never rewrites it to false", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        output: { text: "Simulated OCR extract from contract.pdf" },
        provenance: {
          modelId: "sim-ocr-stub",
          backend: "simulated-adapter",
          simulated: true,
        },
      }),
    })) as unknown as typeof fetch;

    const result = await preprocessChatAttachmentsLocally({
      securityMode: "local-only",
      fetchImpl,
      attachments: [
        {
          id: "att-t1-a",
          name: "contract.pdf",
          mimeType: "application/pdf",
          contentRef: "/tmp/synthetic/contract.pdf",
        },
      ],
    });

    expect(result.skipped).toEqual([]);
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.provenance).toEqual({
      modelId: "sim-ocr-stub",
      backend: "simulated-adapter",
      securityMode: "local-only",
      simulated: true,
      verified: true,
    });
  });

  it("T1: preserves top-level simulated: true even if nested provenance omits or disagrees", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        simulated: true,
        output: { text: "Fallback simulated OCR extract" },
        provenance: {
          model: "pp-ocrv5-mobile",
          engine: "onnx",
          simulated: false,
        },
      }),
    })) as unknown as typeof fetch;

    const result = await preprocessChatAttachmentsLocally({
      securityMode: "local-only",
      fetchImpl,
      attachments: [
        {
          id: "att-t1-b",
          name: "scan.pdf",
          mimeType: "application/pdf",
          contentRef: "/tmp/synthetic/scan.pdf",
        },
      ],
    });

    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.provenance.simulated).toBe(true);
  });

  it("T2: never fabricates qwen3.5:4b, ollama, or simulated: false when provenance is missing", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        output: { text: "OCR text without provenance metadata" },
      }),
    })) as unknown as typeof fetch;

    const result = await preprocessChatAttachmentsLocally({
      securityMode: "local-only",
      fetchImpl,
      attachments: [
        {
          id: "att-t2-a",
          name: "invoice.pdf",
          mimeType: "application/pdf",
          contentRef: "/tmp/synthetic/invoice.pdf",
        },
      ],
    });

    expect(result.chunks).toHaveLength(1);
    const provenance = result.chunks[0]?.provenance;
    expect(provenance).toEqual({
      modelId: null,
      backend: null,
      securityMode: "local-only",
      simulated: null,
      verified: false,
    });
    expect(provenance?.modelId).not.toBe("qwen3.5:4b");
    expect(provenance?.backend).not.toBe("ollama");
    expect(provenance?.simulated).not.toBe(false);
  });

  it("T2: marks provenance unverified and keeps missing simulated as null when partially present", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        output: { text: "Partial provenance OCR text" },
        provenance: {
          modelId: "pp-ocrv5-mobile",
          backend: "   ",
        },
      }),
    })) as unknown as typeof fetch;

    const result = await preprocessChatAttachmentsLocally({
      securityMode: "local-only",
      fetchImpl,
      attachments: [
        {
          id: "att-t2-b",
          name: "receipt.png",
          mimeType: "image/png",
          contentRef: "/tmp/synthetic/receipt.png",
        },
      ],
    });

    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.provenance).toEqual({
      modelId: "pp-ocrv5-mobile",
      backend: null,
      securityMode: "local-only",
      simulated: null,
      verified: false,
    });
  });

  it("T3: preserves real OCR provenance verbatim for both runtime-v2 and model/engine fields", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          output: { text: "OCR line 1" },
          provenance: {
            modelId: "pp-ocrv5-mobile",
            backend: "ort-pp-ocrv5",
            simulated: false,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          output: { text: "OCR line 2" },
          provenance: {
            model: "pp-ocrv5-mobile",
            engine: "onnx",
            simulated: false,
          },
        }),
      }) as unknown as typeof fetch;

    const result = await preprocessChatAttachmentsLocally({
      securityMode: "local-only",
      fetchImpl,
      attachments: [
        {
          id: "att-t3-a",
          name: "doc1.pdf",
          mimeType: "application/pdf",
          contentRef: "/tmp/synthetic/doc1.pdf",
        },
        {
          id: "att-t3-b",
          name: "doc2.pdf",
          mimeType: "application/pdf",
          contentRef: "/tmp/synthetic/doc2.pdf",
        },
      ],
    });

    expect(result.chunks).toHaveLength(2);
    expect(result.chunks[0]?.provenance).toEqual({
      modelId: "pp-ocrv5-mobile",
      backend: "ort-pp-ocrv5",
      securityMode: "local-only",
      simulated: false,
      verified: true,
    });
    expect(result.chunks[1]?.provenance).toEqual({
      modelId: "pp-ocrv5-mobile",
      backend: "onnx",
      securityMode: "local-only",
      simulated: false,
      verified: true,
    });
    expect(isRealVerifiedMultimodalChunk(result.chunks[0]!)).toBe(true);
    expect(isRealVerifiedMultimodalChunk(result.chunks[1]!)).toBe(true);
  });

  it("T4: rejects mock/stub adapters claiming simulated: false and validates v0.3.22 qwen3.5:4b provenance", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          output: { text: "Disguised mock OCR" },
          provenance: {
            modelId: "mock-ocr-v1",
            backend: "simulated-adapter",
            simulated: false,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          output: { text: "Real VLM diagram note" },
          provenance: {
            modelId: "qwen3.5:4b",
            backend: "ollama",
            simulated: false,
          },
        }),
      }) as unknown as typeof fetch;

    const result = await preprocessChatAttachmentsLocally({
      securityMode: "local-only",
      fetchImpl,
      attachments: [
        {
          id: "att-t4-mock",
          name: "fake.pdf",
          mimeType: "application/pdf",
          contentRef: "/tmp/synthetic/fake.pdf",
        },
        {
          id: "att-t4-vlm",
          name: "whiteboard.png",
          mimeType: "image/png",
          contentRef: "/tmp/synthetic/whiteboard.png",
        },
      ],
    });

    expect(result.chunks).toHaveLength(2);
    expect(result.chunks[0]?.provenance.simulated).toBe(true);
    expect(isRealVerifiedMultimodalChunk(result.chunks[0]!)).toBe(false);
    expect(result.chunks[1]?.provenance).toEqual({
      modelId: "qwen3.5:4b",
      backend: "ollama",
      securityMode: "local-only",
      simulated: false,
      verified: true,
    });
    expect(isRealVerifiedMultimodalChunk(result.chunks[1]!)).toBe(true);
  });

  it("T5: fails gracefully with user-friendly diagnostics when local runtime is offline or unavailable", async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED 127.0.0.1:17420"))
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ ok: false }),
      }) as unknown as typeof fetch;

    const result = await preprocessChatAttachmentsLocally({
      securityMode: "local-only",
      fetchImpl,
      attachments: [
        {
          id: "att-offline-1",
          name: "scan.pdf",
          mimeType: "application/pdf",
          contentRef: "/tmp/scan.pdf",
        },
        {
          id: "att-offline-2",
          name: "voice.wav",
          mimeType: "audio/wav",
          contentRef: "/tmp/voice.wav",
        },
      ],
    });

    expect(result.chunks).toEqual([]);
    expect(result.skipped).toEqual([
      { attachmentId: "att-offline-1", reason: "LOCAL_RUNTIME_UNREACHABLE" },
      { attachmentId: "att-offline-2", reason: "HTTP_503" },
    ]);
    expect(describeAttachmentSkipReason(result.skipped[0]!.reason)).toContain(
      "本地 AI 运行时未启动或离线",
    );
    expect(describeAttachmentSkipReason(result.skipped[1]!.reason)).toContain("HTTP 503");
  });
});
