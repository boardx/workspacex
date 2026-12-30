import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { workspaceSpatial3d as S } from "@repo/contracts";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import { extractEditableAvatar } from "@/lib/workspace-messaging/avatar-3d-catalog";
import { buildCustomizableAvatar } from "@/lib/workspace-messaging/spatial-office-builder";
import { disposeViewxSafe } from "./viewx-sculpt";
import {
  DEFAULT_AVATAR_MOTION,
  normalizeAvatarMotion,
  type AvatarMotionSettings,
} from "./viewx-speech-motion";

export interface AvatarRecipeFileV1 {
  readonly version: 1;
  readonly source: "workspacex-viewx-avatar-3d";
  readonly exportedAt: string;
  readonly avatar: Omit<AvatarConfig, "userId" | "updatedAt">;
  readonly motion: AvatarMotionSettings;
  readonly greeting?: string;
}

/**
 * Exports a self-contained binary `.glb` 3D model (reusing ViewX's texture-free
 * tessellated contour & SDF hair architecture so Blender / QuickLook opens it directly).
 */
export async function exportAvatarToGlbBuffer(
  avatar: AvatarConfig,
  displayName: string,
): Promise<ArrayBuffer> {
  const root = buildCustomizableAvatar(avatar, {
    name: displayName || "WorkspaceX-Avatar",
    hideNameplate: true,
    showEmoteBubble: false,
    omitGroundRings: true,
  });
  root.name = (displayName || "avatar").replace(/[^\w\u4e00-\u9fa5-]+/g, "-");
  root.userData = {
    source: "workspacex-viewx-avatar-3d",
    revision: 2,
    archetype: avatar.archetype,
    hairStyle: avatar.hairStyle,
    outfitStyle: avatar.outfitStyle,
  };
  try {
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(root, { binary: true, trs: true });
    if (result instanceof ArrayBuffer) return result;
    const encoded = new TextEncoder().encode(JSON.stringify(result));
    return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  } finally {
    disposeViewxSafe(root);
  }
}

export function serializeAvatarRecipe(
  avatar: AvatarConfig,
  motion: AvatarMotionSettings = DEFAULT_AVATAR_MOTION,
  greeting?: string,
): string {
  const payload: AvatarRecipeFileV1 = {
    version: 1,
    source: "workspacex-viewx-avatar-3d",
    exportedAt: new Date().toISOString(),
    avatar: extractEditableAvatar(avatar),
    motion: normalizeAvatarMotion(motion),
    ...(greeting?.trim() ? { greeting: greeting.trim().slice(0, 120) } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedAvatarRecipe(rawText: string): {
  readonly avatar: Omit<AvatarConfig, "userId" | "updatedAt">;
  readonly motion: AvatarMotionSettings;
  readonly greeting?: string;
} {
  if (rawText.length > 16_384) {
    throw new Error("RECIPE_TOO_LARGE");
  }
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object" || parsed.version !== 1) {
    throw new Error("RECIPE_UNSUPPORTED_VERSION");
  }
  const editableSchema = S.AvatarConfig.omit({ userId: true, updatedAt: true });
  const avatar = editableSchema.parse(parsed.avatar);
  const motion = normalizeAvatarMotion(
    typeof parsed.motion === "object" && parsed.motion !== null
      ? (parsed.motion as Partial<AvatarMotionSettings>)
      : DEFAULT_AVATAR_MOTION,
  );
  const greeting =
    typeof parsed.greeting === "string" && parsed.greeting.trim()
      ? parsed.greeting.trim().slice(0, 120)
      : undefined;
  return { avatar, motion, greeting };
}

export function triggerBrowserDownload(filename: string, data: BlobPart, mimeType: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const url = URL.createObjectURL(new Blob([data], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
