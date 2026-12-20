import { z } from "zod";

export const SURVEY_LOGO_MAX_LENGTH = 120_000;
export const SURVEY_LOGO_MIN_HEIGHT = 20;
export const SURVEY_LOGO_MAX_HEIGHT = 72;

// The designer rasterizes uploads before saving. Neither remote URLs nor the
// original SVG source may cross the boundary into a public questionnaire.
function isSurveyLogo(value: string): boolean {
  if (value.length > SURVEY_LOGO_MAX_LENGTH) return false;
  const match = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  const encoded = match?.[2];
  if (!encoded || encoded.length < 40 || encoded.length % 4 !== 0) return false;
  const header = atob(encoded.slice(0, 32));
  if (match[1] === "png") {
    return header.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR");
  }
  return header.startsWith("RIFF") && header.slice(8, 12) === "WEBP" &&
    ["VP8 ", "VP8L", "VP8X"].includes(header.slice(12, 16));
}

export const SurveyAppearanceSchema = z.object({
  theme: z.enum([
    "brand", "team", "business", "citrus", "education", "health",
    "travel", "event", "tech", "retail", "ecology", "minimal",
  ]),
  plain: z.boolean(),
  logo: z.object({
    src: z.string().max(SURVEY_LOGO_MAX_LENGTH).refine(isSurveyLogo),
    position: z.enum(["left", "center", "right"]),
    height: z.number().int().min(SURVEY_LOGO_MIN_HEIGHT).max(SURVEY_LOGO_MAX_HEIGHT),
    backing: z.boolean(),
  }).strict().optional(),
}).strict();

export type SurveyAppearance = z.infer<typeof SurveyAppearanceSchema>;
