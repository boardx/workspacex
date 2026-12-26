import { z } from "zod";

/** Small, embedded JPEG thumbnail produced by the AIDT cover picker. */
export const AIDT_COVER_MAX_CHARS = 120_000;
const JPEG_PREFIX = "data:image/jpeg;base64,";

export const AidtCover = z.string().max(AIDT_COVER_MAX_CHARS).refine((value) => {
  if (value.length > AIDT_COVER_MAX_CHARS || !value.startsWith(JPEG_PREFIX)) return false;
  const encoded = value.slice(JPEG_PREFIX.length);
  // Validate the alphabet, padding and JPEG start/end markers without decoding the whole thumbnail.
  if (encoded.length < 8 || encoded.length % 4 !== 0 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return false;
  return atob(encoded.slice(-8)).endsWith("\xff\xd9");
}, "Expected a JPEG thumbnail data URL");
