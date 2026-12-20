import { SURVEY_LOGO_MAX_HEIGHT, SURVEY_LOGO_MAX_LENGTH } from "@repo/contracts/survey-runtime";

export const logoFormats = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];
export const logoMaxMiB = 3;
export type LogoError = "logoType" | "logoSize" | "logoInvalid" | "logoPixels";

// Only persist rasterized pixels. In particular, SVG source never goes into the
// document, the survey draft or the public response.
export async function readSurveyLogo(file: File): Promise<{ src: string } | { error: LogoError }> {
  if (!logoFormats.includes(file.type)) return { error: "logoType" };
  if (file.size > logoMaxMiB * 1024 * 1024) return { error: "logoSize" };
  if (!file.size) return { error: "logoInvalid" };

  let url: string | undefined;
  try {
    url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) return { error: "logoInvalid" };
    if (width * height > 32_000_000) return { error: "logoPixels" };

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return { error: "logoInvalid" };
    // Keep fine lettering crisp on HiDPI screens. Try lossless PNG first,
    // then WebP and progressively smaller transparent renditions.
    const scale = Math.min(768 / width, (SURVEY_LOGO_MAX_HEIGHT * 3) / height,
      file.type === "image/svg+xml" ? Infinity : 1);
    for (const factor of [1, 0.75, 0.5, 0.25]) {
      canvas.width = Math.max(1, Math.round(width * scale * factor));
      canvas.height = Math.max(1, Math.round(height * scale * factor));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const format of ["image/png", "image/webp"]) {
        const src = canvas.toDataURL(format, 0.9);
        if (src.length <= SURVEY_LOGO_MAX_LENGTH && src.startsWith(`data:${format};base64,`)) return { src };
      }
    }
  } catch {
    // Corrupt files, unavailable decoders and tainted canvases fail closed.
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
  return { error: "logoInvalid" };
}
