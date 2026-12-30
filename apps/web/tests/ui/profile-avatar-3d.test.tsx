import * as React from "react";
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

describe("Profile 3D Avatar Studio (10-iteration architecture & 3D capability suite)", () => {
  it("builds articulated 3D avatar meshes across all 4 outfit styles, 6 hairstyles, 5 accessories, and 4 studio poses", () => {
    const outfits = ["blazer", "hoodie", "sweater", "tshirt"] as const;
    const hairs = ["short", "bob", "bun", "spiky", "wave", "bald"] as const;
    const accessories = ["none", "glasses", "headphones", "hat", "vr_visor"] as const;

    const childCountsByOutfit = new Map<string, number>();
    for (const outfitStyle of outfits) {
      const cfg = S.AvatarConfig.parse({ outfitStyle, accentColor: "#38bdf8" });
      const group = buildCustomizableAvatar(cfg, { name: "Alice", showEmoteBubble: true });
      expect(group.getObjectByName("leftLeg")).toBeTruthy();
      expect(group.getObjectByName("rightLeg")).toBeTruthy();
      expect(group.getObjectByName("leftArm")).toBeTruthy();
      expect(group.getObjectByName("rightArm")).toBeTruthy();
      expect(group.getObjectByName("torso")).toBeTruthy();
      expect(group.getObjectByName("headGroup")).toBeTruthy();
      expect(group.getObjectByName("eyelids")).toBeTruthy();
      expect(group.getObjectByName("studio-emote-bubble")).toBeTruthy();

      let meshCount = 0;
      group.traverse(() => {
        meshCount += 1;
      });
      childCountsByOutfit.set(outfitStyle, meshCount);
    }
    // Tailored blazer, hoodie, sweater, and tshirt produce distinct sculpted geometry structures
    expect(new Set(childCountsByOutfit.values()).size).toBeGreaterThanOrEqual(3);

    for (const hairStyle of hairs) {
      const group = buildCustomizableAvatar(S.AvatarConfig.parse({ hairStyle }), { name: "Alice" });
      expect(group.getObjectByName("headGroup")).toBeTruthy();
    }

    for (const accessory of accessories) {
      const group = buildCustomizableAvatar(S.AvatarConfig.parse({ accessory }), { name: "Alice" });
      expect(group.getObjectByName("headGroup")).toBeTruthy();
    }

    // Verify all 4 studio poses & periodic blink articulation
    const sample = buildCustomizableAvatar(S.AvatarConfig.parse({}), { name: "Alice", showEmoteBubble: true });
    applyAvatarStudioPose(sample, "wave", 0.5);
    expect(sample.getObjectByName("rightArm")!.rotation.z).toBeGreaterThan(2.0);

    applyAvatarStudioPose(sample, "seated", 1.0);
    expect(sample.getObjectByName("leftLeg")!.rotation.x).toBeLessThan(-1.0);

    applyAvatarStudioPose(sample, "celebrate", 0.3);
    expect(sample.getObjectByName("leftArm")!.rotation.z).toBeLessThan(-2.0);
    expect(sample.getObjectByName("rightArm")!.rotation.z).toBeGreaterThan(2.0);

    // Blink window around 3.70s
    applyAvatarStudioPose(sample, "idle", 3.7);
    expect(sample.getObjectByName("eyelids")!.visible).toBe(true);
    applyAvatarStudioPose(sample, "idle", 1.0);
    expect(sample.getObjectByName("eyelids")!.visible).toBe(false);
  });

  it("renders 3D Avatar Studio directly under /profile, supports presets, 3 tabs, dirty/reset, and syncs live on save", async () => {
    const receivedEvents: S.AvatarConfig[] = [];
    const unsub = subscribeAvatar3dUpdated((av) => receivedEvents.push(av));

    renderProfile("zh-CN");
    expect(await screen.findByTestId("profile-avatar-3d-section")).toBeTruthy();
    expect(screen.getByTestId("avatar-live-preview")).toBeTruthy();

    // Initially synced
    await waitFor(() =>
      expect(screen.getByTestId("avatar-3d-sync-badge").textContent).toContain("已与 3D 空间同步"),
    );

    // Apply AI Researcher persona preset -> marks dirty & populates badgeTitle
    fireEvent.click(screen.getByTestId("avatar-3d-preset-ai_researcher"));
    expect(screen.getByTestId("avatar-3d-sync-badge").textContent).toContain("有未保存的造型更改");
    expect(screen.getByTestId("avatar-3d-reset")).toBeTruthy();

    // Switch to Wardrobe tab and pick sweater + accent color + headphones
    fireEvent.click(screen.getByTestId("avatar-3d-tab-wardrobe"));
    fireEvent.click(screen.getByTestId("avatar-3d-outfit-sweater"));
    fireEvent.click(screen.getByTestId("avatar-3d-accent-color-34d399"));
    fireEvent.click(screen.getByTestId("avatar-3d-acc-headphones"));

    // Switch to Identity tab and customize badge title & quick emote
    fireEvent.click(screen.getByTestId("avatar-3d-tab-identity"));
    fireEvent.change(screen.getByTestId("avatar-3d-badge-input"), {
      target: { value: "空间智能负责人" },
    });
    fireEvent.click(screen.getByTestId("avatar-3d-emote-pick-5")); // 🚀

    // Stage pose, lighting, and camera framing controls respond
    fireEvent.click(screen.getByTestId("avatar-3d-pose-seated"));
    expect(screen.getByTestId("avatar-3d-pose-seated").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("avatar-3d-light-neon_cyber"));
    expect(screen.getByTestId("avatar-3d-light-neon_cyber").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("avatar-3d-cam-portrait"));
    expect(screen.getByTestId("avatar-3d-cam-portrait").getAttribute("aria-pressed")).toBe("true");

    // Save & verify API payload + live event broadcast + activity refresh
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
    expect(receivedEvents[0]?.badgeTitle).toBe("空间智能负责人");

    unsub();
  });

  it("preserves unsaved 3D draft edits across zh-CN / en language switches and resets cleanly", async () => {
    renderProfile("en");
    expect(await screen.findByText("3D Spatial Avatar Studio")).toBeTruthy();

    fireEvent.click(screen.getByTestId("avatar-3d-tab-identity"));
    fireEvent.change(screen.getByTestId("avatar-3d-badge-input"), {
      target: { value: "3D Design Lead" },
    });

    // Switch to Chinese without losing draft badge title
    fireEvent.click(screen.getByText("切换中文"));
    expect(screen.getByText("3D 空间化身工作坊")).toBeTruthy();
    expect((screen.getByTestId("avatar-3d-badge-input") as HTMLInputElement).value).toBe("3D Design Lead");

    // Reset restores saved state
    fireEvent.click(screen.getByTestId("avatar-3d-reset"));
    expect((screen.getByTestId("avatar-3d-badge-input") as HTMLInputElement).value).toBe("");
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
