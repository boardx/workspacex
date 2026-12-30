import * as React from "react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { workspaceSpatial3d as S } from "@repo/contracts";

const spatialApi = vi.hoisted(() => ({
  readMyAvatar: vi.fn(),
  saveMyAvatar: vi.fn(),
}));

const identityApi = vi.hoisted(() => ({
  listOwnActivity: vi.fn(),
  updateOwnProfile: vi.fn(),
}));

const sessionState = vi.hoisted(() => ({
  sessionToken: "live-session-token",
  userId: "user-alice",
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: {
      sessionToken: sessionState.sessionToken,
      userId: sessionState.userId,
      currentOrgId: "org-current",
    },
    identity: { displayName: "Alice Chen", avatarUrl: null },
    updateDisplayName: vi.fn(),
    updateAvatarUrl: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/lib/live-identity", () => ({
  fetchAvatarObjectUrl: vi.fn(),
  listOwnActivity: identityApi.listOwnActivity,
  updateOwnProfile: identityApi.updateOwnProfile,
  uploadOwnAvatar: vi.fn(),
  changeOwnPassword: vi.fn(),
}));

vi.mock("@/lib/workspace-messaging/spatial-3d-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workspace-messaging/spatial-3d-api")>();
  return {
    ...actual,
    readMyAvatar: spatialApi.readMyAvatar,
    saveMyAvatar: spatialApi.saveMyAvatar,
  };
});

import { ProfileScreen } from "@/components/profile/profile-screen";
import { I18nProvider, useI18n } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import {
  applyAvatarStudioPose,
  buildCustomizableAvatar,
} from "@/lib/workspace-messaging/spatial-office-builder";
import { subscribeAvatar3dUpdated } from "@/lib/workspace-messaging/avatar-3d-catalog";
import {
  disposeViewxSafe,
  getCachedViewxHairGeometry,
} from "@/lib/avatar-3d/viewx-sculpt";
import {
  buildSpeechRhythm,
  sampleSpeechFrame,
} from "@/lib/avatar-3d/viewx-speech-motion";
import {
  exportAvatarToGlbBuffer,
  parseImportedAvatarRecipe,
  serializeAvatarRecipe,
} from "@/lib/avatar-3d/viewx-export";

function LanguageBar() {
  const { setLocale } = useI18n();
  return (
    <div>
      <button type="button" onClick={() => setLocale("zh-CN")}>
        切换中文
      </button>
      <button type="button" onClick={() => setLocale("en")}>
        Switch EN
      </button>
    </div>
  );
}

function renderProfile(initialLocale: "zh-CN" | "en" = "zh-CN") {
  return render(
    <I18nProvider initialLocale={initialLocale}>
      <LanguageBar />
      <ProfileScreen />
    </I18nProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  sessionState.sessionToken = "live-session-token";
  sessionState.userId = "user-alice";
  identityApi.listOwnActivity.mockResolvedValue({ events: [], nextCursor: null });
  spatialApi.readMyAvatar.mockResolvedValue(S.AvatarConfig.parse({ userId: "user-alice" }));
  spatialApi.saveMyAvatar.mockImplementation(async (_token, input) =>
    S.AvatarConfig.parse({
      ...input,
      userId: "user-alice",
      updatedAt: "2026-12-30T10:00:00.000Z",
    }),
  );
});

afterEach(() => {
  cleanup();
});

describe("Profile 3D Avatar Studio + ViewX 5-Round Sculpting/Lip-Sync/GLB Architecture", () => {
  it("R1 & R2: builds ViewX lofted face, cached Surface Nets SDF hair, gaze-sliding eyes, and deforming lip ribbons", () => {
    const outfits = ["blazer", "hoodie", "sweater", "tshirt"] as const;
    const hairs = ["short", "bob", "bun", "spiky", "wave", "bald"] as const;
    const accessories = ["none", "glasses", "headphones", "hat", "vr_visor"] as const;

    // Verify Surface Nets SDF hair cache returns shared immutable BufferGeometry
    const waveHairA = getCachedViewxHairGeometry("wave");
    const waveHairB = getCachedViewxHairGeometry("wave");
    expect(waveHairA).toBe(waveHairB);
    expect(waveHairA.userData.sharedCached).toBe(true);
    expect(waveHairA.attributes.position!.count).toBeGreaterThan(200);

    const childCountsByOutfit = new Map<string, number>();
    for (const outfitStyle of outfits) {
      const cfg = S.AvatarConfig.parse({ outfitStyle, hairStyle: "wave", accentColor: "#38bdf8" });
      const group = buildCustomizableAvatar(cfg, { name: "Alice", showEmoteBubble: true });
      expect(group.getObjectByName("leftLeg")).toBeTruthy();
      expect(group.getObjectByName("rightLeg")).toBeTruthy();
      expect(group.getObjectByName("leftArm")).toBeTruthy();
      expect(group.getObjectByName("rightArm")).toBeTruthy();
      expect(group.getObjectByName("torso")).toBeTruthy();
      expect(group.getObjectByName("headGroup")).toBeTruthy();
      expect(group.getObjectByName("Face")).toBeTruthy();
      expect(group.getObjectByName("SmileRibbon")).toBeTruthy();
      expect(group.getObjectByName("EyeLeft")).toBeTruthy();
      expect(group.getObjectByName("eyelids")).toBeTruthy();
      expect(group.getObjectByName("studio-emote-bubble")).toBeTruthy();

      let count = 0;
      group.traverse(() => {
        count += 1;
      });
      childCountsByOutfit.set(outfitStyle, count);
      disposeViewxSafe(group);
    }
    expect(new Set(childCountsByOutfit.values()).size).toBeGreaterThanOrEqual(3);

    for (const hairStyle of hairs) {
      const group = buildCustomizableAvatar(S.AvatarConfig.parse({ hairStyle }), { name: "Alice" });
      expect(group.getObjectByName("headGroup")).toBeTruthy();
      disposeViewxSafe(group);
    }

    for (const accessory of accessories) {
      const group = buildCustomizableAvatar(S.AvatarConfig.parse({ accessory }), { name: "Alice" });
      expect(group.getObjectByName("headGroup")).toBeTruthy();
      disposeViewxSafe(group);
    }

    // Verify ViewX dynamic lip ribbon deformation & speech syllable cadence
    const sample = buildCustomizableAvatar(S.AvatarConfig.parse({}), { name: "Alice", showEmoteBubble: true });
    const smileRibbon = sample.getObjectByName("SmileRibbon") as THREE.Mesh;
    const closedSnap = Float32Array.from((smileRibbon.geometry.attributes.position as THREE.BufferAttribute).array);

    const rhythm = buildSpeechRhythm("你好，欢迎来到三维画像馆！Hello ViewX!", 1.0);
    expect(rhythm.beats.length).toBeGreaterThan(5);
    const frameMid = sampleSpeechFrame(rhythm, 0.22);
    expect(frameMid.mouth).toBeGreaterThan(0.05);

    applyAvatarStudioPose(sample, "idle", 0.5, {
      mouth: 0.85,
      speechSignals: frameMid,
    });
    const openSnap = Float32Array.from((smileRibbon.geometry.attributes.position as THREE.BufferAttribute).array);
    expect(openSnap).not.toEqual(closedSnap);

    // Verify wave / seated / celebrate poses & periodic blink window (~3.45s in 4.25s cycle)
    applyAvatarStudioPose(sample, "wave", 0.5);
    expect(sample.getObjectByName("rightArm")!.rotation.z).toBeGreaterThan(2.0);

    applyAvatarStudioPose(sample, "seated", 1.0);
    expect(sample.getObjectByName("leftLeg")!.rotation.x).toBeLessThan(-1.0);

    applyAvatarStudioPose(sample, "celebrate", 0.3);
    expect(sample.getObjectByName("leftArm")!.rotation.z).toBeLessThan(-2.0);

    // With seed=0.23 and blink=1.0, phase = (t + 0.23) % 4.25 hits 3.45 at t = 3.22s
    applyAvatarStudioPose(sample, "idle", 3.22);
    expect(sample.getObjectByName("eyelids")!.visible).toBe(true);
    applyAvatarStudioPose(sample, "idle", 1.0);
    expect(sample.getObjectByName("eyelids")!.visible).toBe(false);
    disposeViewxSafe(sample);
  });

  it("R4: exports valid binary glTF (.glb) 3D models and round-trips validated JSON recipes", async () => {
    const cfg = S.AvatarConfig.parse({
      archetype: "slim",
      hairStyle: "bun",
      outfitStyle: "sweater",
      outfitColor: "#3b6e66",
      accentColor: "#e06d53",
      accessory: "glasses",
      badgeTitle: "ViewX 3D Lead",
      favoriteEmote: "✨",
    });

    const glbBuffer = await exportAvatarToGlbBuffer(cfg, "Alice Chen");
    expect(glbBuffer.byteLength).toBeGreaterThan(1000);
    // Binary glTF magic header: ASCII "glTF" (0x46546C67 little-endian)
    const headerView = new DataView(glbBuffer);
    expect(headerView.getUint32(0, true)).toBe(0x46546c67);
    expect(headerView.getUint32(4, true)).toBe(2); // glTF 2.0

    const jsonText = serializeAvatarRecipe(
      cfg,
      { speed: 1.15, jaw: 1.25, head: 0.9, blink: 1.1, pitch: 1.02 },
      "欢迎体验三维空间！",
    );
    const roundTripped = parseImportedAvatarRecipe(jsonText);
    expect(roundTripped.avatar.badgeTitle).toBe("ViewX 3D Lead");
    expect(roundTripped.avatar.outfitStyle).toBe("sweater");
    expect(roundTripped.motion.speed).toBe(1.15);
    expect(roundTripped.motion.jaw).toBe(1.25);
    expect(roundTripped.greeting).toBe("欢迎体验三维空间！");

    expect(() => parseImportedAvatarRecipe('{"version":99}')).toThrow();
  });

  it("renders ViewX-powered 3D Studio in /profile, drives voice lip-sync & motion tuning, and syncs live on save", async () => {
    const receivedEvents: S.AvatarConfig[] = [];
    const unsub = subscribeAvatar3dUpdated((av) => receivedEvents.push(av));

    renderProfile("zh-CN");
    expect(await screen.findByTestId("profile-avatar-3d-section")).toBeTruthy();
    expect(screen.getByTestId("avatar-live-preview")).toBeTruthy();

    await waitFor(() =>
      expect(screen.getByTestId("avatar-3d-sync-badge").textContent).toContain("已与 3D 空间同步"),
    );

    // Trigger ViewX voice lip-sync audition -> stage enters speaking state & portrait framing
    fireEvent.click(screen.getByTestId("avatar-3d-audition-btn"));
    expect(screen.getByTestId("avatar-live-preview").getAttribute("data-speaking")).toBe("true");
    expect(screen.getByTestId("avatar-3d-cam-portrait").getAttribute("aria-pressed")).toBe("true");
    // Click again to stop audition cleanly
    fireEvent.click(screen.getByTestId("avatar-3d-audition-btn"));
    expect(screen.getByTestId("avatar-live-preview").getAttribute("data-speaking")).toBe("false");

    // Apply AI Researcher persona preset & customize wardrobe
    fireEvent.click(screen.getByTestId("avatar-3d-preset-ai_researcher"));
    expect(screen.getByTestId("avatar-3d-sync-badge").textContent).toContain("有未保存的造型更改");

    fireEvent.click(screen.getByTestId("avatar-3d-tab-wardrobe"));
    fireEvent.click(screen.getByTestId("avatar-3d-outfit-sweater"));
    fireEvent.click(screen.getByTestId("avatar-3d-accent-color-34d399"));
    fireEvent.click(screen.getByTestId("avatar-3d-acc-headphones"));

    // Identity tab: badge, emote, and ViewX motion sliders
    fireEvent.click(screen.getByTestId("avatar-3d-tab-identity"));
    fireEvent.change(screen.getByTestId("avatar-3d-badge-input"), {
      target: { value: "空间智能负责人" },
    });
    fireEvent.click(screen.getByTestId("avatar-3d-emote-pick-5")); // 🚀
    fireEvent.change(screen.getByTestId("avatar-3d-motion-jaw"), {
      target: { value: "1.3" },
    });
    expect(screen.getByTestId("avatar-3d-motion-reset")).toBeTruthy();

    fireEvent.click(screen.getByTestId("avatar-3d-save"));
    await waitFor(() => expect(spatialApi.saveMyAvatar).toHaveBeenCalledTimes(1));
    expect(spatialApi.saveMyAvatar).toHaveBeenCalledWith(
      "live-session-token",
      expect.objectContaining({
        outfitStyle: "sweater",
        accentColor: "#34d399",
        accessory: "headphones",
        badgeTitle: "空间智能负责人",
        favoriteEmote: "🚀",
      }),
    );
    expect(await screen.findByTestId("avatar-3d-saved")).toBeTruthy();
    expect(receivedEvents).toHaveLength(1);

    unsub();
  });

  it("preserves unsaved 3D draft edits across zh-CN / en language switches and handles invalid recipe imports cleanly", async () => {
    renderProfile("en");
    expect(await screen.findByText("3D Spatial Avatar Studio")).toBeTruthy();

    fireEvent.click(screen.getByTestId("avatar-3d-tab-identity"));
    fireEvent.change(screen.getByTestId("avatar-3d-badge-input"), {
      target: { value: "3D Design Lead" },
    });

    fireEvent.click(screen.getByText("切换中文"));
    expect(screen.getByText("3D 空间化身工作坊")).toBeTruthy();
    expect((screen.getByTestId("avatar-3d-badge-input") as HTMLInputElement).value).toBe("3D Design Lead");

    // Invalid JSON recipe file import shows human-readable error without internal stack trace
    const badFile = new File(["{invalid-json"], "bad.json", { type: "application/json" });
    Object.defineProperty(badFile, "text", {
      value: async () => '{"version":999}',
    });
    fireEvent.change(screen.getByTestId("avatar-3d-import-file-input"), {
      target: { files: [badFile] },
    });
    const alert = await screen.findByTestId("err-avatar-3d");
    expect(alert.textContent).toContain("配方文件格式不兼容");
  });

  it("surfaces human-readable error state when saving fails without leaking internal reason codes", async () => {
    spatialApi.saveMyAvatar.mockRejectedValueOnce(new ApiError(503, "INTERNAL_STORAGE_DOWN", null));
    renderProfile("zh-CN");
    await screen.findByTestId("profile-avatar-3d-section");

    fireEvent.click(screen.getByTestId("avatar-3d-randomize"));
    fireEvent.click(screen.getByTestId("avatar-3d-save"));

    const alert = await screen.findByTestId("err-avatar-3d");
    expect(alert.textContent).toContain("3D 化身保存失败");
    expect(alert.textContent).not.toContain("INTERNAL_STORAGE_DOWN");
  });
});
