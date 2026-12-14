import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  extractStickyNotesFromBoardSnapshot,
  generateMoodboardImageWithFlux2,
} from "../lib/whiteboard-multimodal-actions";
import {
  applyYDocUpdateBase64,
  claimGuestWhiteboardsToCloud,
  createGuestWhiteboard,
  deleteGuestWhiteboard,
  loadGuestWhiteboards,
  renameGuestWhiteboard,
  saveGuestWhiteboard,
  saveGuestWhiteboardYDoc,
  type KeyValueStorageLike,
} from "../lib/guest-whiteboard-persistence";
import {
  MEETING_SPACE_STATIONS,
  moveAvatarByKeyboard,
} from "../lib/meeting-space-3d-navigation";
import { runOfflineDigitalHumanTurn } from "../lib/offline-digital-human-loop";

function createMemoryStorage(): KeyValueStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe("Rounds 5 & 6: Whiteboard Multimodal, Guest Persistence, 3D Nav & Offline Digital Human", () => {
  it("RT2-501: extracts sticky notes via Qwen3.5 4B and generates moodboard images strictly via FLUX.2 Klein 4B", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        capability?: string;
        preferredModelId?: string;
      };
      if (body.capability === "vision.analyze") {
        expect(body.preferredModelId).toBe("qwen3.5:4b");
        return {
          ok: true,
          json: async () => ({
            ok: true,
            output: { text: "- Validate onboarding\n- Ship v0.3.17\n- Keep zero egress" },
            provenance: { modelId: "qwen3.5:4b" },
          }),
        };
      }
      expect(body.preferredModelId).toBe("flux-2-klein-4b");
      return {
        ok: true,
        json: async () => ({
          ok: true,
          output: { imageDataUrl: "data:image/png;base64,AAA=" },
        }),
      };
    }) as unknown as typeof fetch;

    const stickies = await extractStickyNotesFromBoardSnapshot({
      imageRef: "/tmp/board.png",
      securityMode: "local-only",
      fetchImpl,
    });
    expect(stickies).toHaveLength(3);
    expect(stickies[0]?.text).toBe("Validate onboarding");
    expect(stickies[0]?.modelId).toBe("qwen3.5:4b");

    const image = await generateMoodboardImageWithFlux2({
      prompt: "Minimalist studio workspace moodboard",
      securityMode: "local-only",
      fetchImpl,
    });
    expect(image.modelId).toBe("flux-2-klein-4b");
    expect(image.imageDataUrl).toContain("data:image/png");
  });

  it("RT2-502: persists guest whiteboards across reloads and claims them idempotently on sign-in", async () => {
    const storage = createMemoryStorage();
    saveGuestWhiteboard(storage, {
      id: "guest-board-1",
      title: "Offline Brainstorm",
      updatedAt: "2026-12-13T16:00:00.000Z",
      stickies: [{ id: "s1", text: "Idea 1", x: 100, y: 120, color: "purple" }],
      connectors: [],
    });

    expect(loadGuestWhiteboards(storage)).toHaveLength(1);

    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true }),
    })) as unknown as typeof fetch;

    const firstClaim = await claimGuestWhiteboardsToCloud({
      storage,
      orgId: "org-123",
      fetchImpl,
    });
    expect(firstClaim).toEqual({ claimedCount: 1, skippedCount: 0 });

    const secondClaim = await claimGuestWhiteboardsToCloud({
      storage,
      orgId: "org-123",
      fetchImpl,
    });
    expect(secondClaim).toEqual({ claimedCount: 0, skippedCount: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("RT2-503: 3D stations contain zero forbidden third-party brand labels and bound avatar movement", () => {
    for (const station of MEETING_SPACE_STATIONS) {
      expect(station.labelZh.toLowerCase()).not.toContain("steelcase");
      expect(station.labelEn.toLowerCase()).not.toContain("steelcase");
    }
    const moved = moveAvatarByKeyboard({ x: 7.8, y: 0, z: 0 }, "d", 1.0);
    expect(moved.x).toBe(8);
  });

  it("RT2-601 & RT2-602: runs offline digital human voice loop and enforces simulated:true provenance", async () => {
    const ingestedPayloads: Array<Record<string, unknown>> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (url.endsWith("/v1/knowledge/ingest")) {
        ingestedPayloads.push(body);
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (body.capability === "audio.transcribe") {
        return { ok: true, json: async () => ({ ok: true, output: { text: "What slows down onboarding?" } }) };
      }
      if (body.capability === "text.generate") {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            output: { text: "Waiting for large model downloads before seeing the board." },
            provenance: { modelId: "qwen3.5:4b" },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ ok: true, output: { audioDataUrl: "data:audio/wav;base64,BBB=" } }),
      };
    }) as unknown as typeof fetch;

    const turn = await runOfflineDigitalHumanTurn({
      sessionId: "sim-session-1",
      personaName: "Product Designer Persona",
      personaPrompt: "You are a senior product designer evaluating desktop tools.",
      questionAudioRef: "/tmp/q1.wav",
      synthesizeVoice: true,
      securityMode: "local-only",
      fetchImpl,
    });

    expect(turn.provenance.simulated).toBe(true);
    expect(turn.provenance.persistedToLocalKnowledge).toBe(true);
    expect(turn.audioDataUrl).toContain("data:audio/wav");
    expect(ingestedPayloads).toHaveLength(1);
    expect(ingestedPayloads[0]?.simulated).toBe(true);
  });

  it("persists full Y.Doc state and supports guest board create/rename/delete", () => {
    const storage = createMemoryStorage();
    const created = createGuestWhiteboard(storage, "Local Canvas");
    expect(created.id.startsWith("local-")).toBe(true);

    const doc = new Y.Doc();
    doc.getMap("meta").set("title", "Architecture Sketch");
    doc.getArray("objects").insert(0, [{ id: "rect-1", type: "sticky", text: "Hello Yjs" }]);
    const saved = saveGuestWhiteboardYDoc(storage, created.id, doc);
    expect(saved.ydocUpdateBase64).toBeTruthy();

    const restored = new Y.Doc();
    const ok = applyYDocUpdateBase64(restored, saved.ydocUpdateBase64);
    expect(ok).toBe(true);
    expect(restored.getMap("meta").get("title")).toBe("Architecture Sketch");
    expect(restored.getArray("objects").toArray()).toEqual([
      { id: "rect-1", type: "sticky", text: "Hello Yjs" },
    ]);

    const renamed = renameGuestWhiteboard(storage, created.id, "Renamed Canvas");
    expect(renamed?.title).toBe("Renamed Canvas");

    const afterDelete = deleteGuestWhiteboard(storage, created.id);
    expect(afterDelete).toHaveLength(0);
  });
});
