/**
 * #946 · V9-a F150 -- authoritative server-side byte sniffing for attachment MIME validation
 * (pure domain, no I/O).
 *
 * Per coord-main ruling A (multer) item #4, server-side byte inspection is authoritative while
 * multer's `fileFilter` only screens the client-declared `mimetype`. We classify actual bytes
 * into a magic-number family and check that it matches the declared MIME's family; mismatches
 * return contract error `MIME_MISMATCH`.
 *
 * ⚠ Only covers `ATTACHMENT_MIME_ALLOWLIST` (unknown MIMEs fail closed with `false` and should
 *   already be blocked as `FILE_TYPE_REJECTED` by `checkAttachmentBytesAndType`).
 * ⚠ docx/xlsx/pptx are all ZIP containers (`PK\x03\x04`) and share the `"zip"` family: magic-byte
 *   sniffing blocks renamed executables (`.exe` as `.docx`), while OOXML inner-part validation
 *   happens later during V9-b anydoc parsing.
 */

/** Byte family for each allowlisted MIME type. Same family = bytes match declaration. */
type MimeFamily = "pdf" | "png" | "jpeg" | "webp" | "zip" | "text" | "wav" | "mp3";

const MIME_TO_FAMILY: Readonly<Record<string, MimeFamily>> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
  "text/plain": "text",
  "text/markdown": "text",
  "text/csv": "text",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mpeg": "mp3",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "zip",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "zip",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "zip",
};

function startsWith(bytes: Uint8Array, sig: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

/** Max control-byte ratio allowed in otherwise valid UTF-8 payloads before rejecting as non-text. */
const MAX_CONTROL_RATIO = 0.02;

/**
 * Valid first-continuation-byte range for a UTF-8 multi-byte lead byte (remaining continuation
 * bytes are always 0x80-0xBF). Returns `null` for invalid lead bytes (0x80-0xC1, 0xF5-0xFF).
 */
function sequenceSpec(lead: number): { length: number; firstMin: number; firstMax: number } | null {
  if (lead >= 0xc2 && lead <= 0xdf) return { length: 2, firstMin: 0x80, firstMax: 0xbf };
  if (lead === 0xe0) return { length: 3, firstMin: 0xa0, firstMax: 0xbf }; // Reject overlong encodings
  if (lead === 0xed) return { length: 3, firstMin: 0x80, firstMax: 0x9f }; // Reject UTF-16 surrogates
  if (lead >= 0xe1 && lead <= 0xef) return { length: 3, firstMin: 0x80, firstMax: 0xbf };
  if (lead === 0xf0) return { length: 4, firstMin: 0x90, firstMax: 0xbf }; // Reject overlong encodings
  if (lead === 0xf4) return { length: 4, firstMin: 0x80, firstMax: 0x8f }; // Cap at U+10FFFF
  if (lead >= 0xf1 && lead <= 0xf3) return { length: 4, firstMin: 0x80, firstMax: 0xbf };
  return null;
}

/**
 * Fail-closed UTF-8 text check over an 8 KiB prefix sample: rejects anything not provably valid text.
 *
 * ⚠ #964 (PR #961 postmortem): previously only rejected NUL (0x00), which failed open on
 *   NUL-free binaries (gzip `1F 8B 08`, stray continuation bytes, overlong encodings, UTF-16
 *   surrogates). Now validates strict UTF-8 sequences plus C0 control/DEL ratio <= `MAX_CONTROL_RATIO`
 *   (excluding TAB/LF/CR). A sequence cut off by the 8 KiB sample boundary is tolerated, whereas
 *   a truncated sequence at EOF fails. Empty files count as valid text (e.g. empty CSV).
 */
function looksLikeText(bytes: Uint8Array): boolean {
  const sample = Math.min(bytes.length, 8192);
  const windowTruncated = bytes.length > sample;
  let controls = 0;
  let i = 0;

  while (i < sample) {
    const lead = bytes[i]!;
    if (lead === 0x00) return false; // NUL is never valid text
    if (lead < 0x80) {
      const isPlainControl = lead < 0x20 && lead !== 0x09 && lead !== 0x0a && lead !== 0x0d;
      if (isPlainControl || lead === 0x7f) controls++;
      i++;
      continue;
    }

    const spec = sequenceSpec(lead);
    if (spec === null) return false;
    if (i + spec.length > sample) {
      // Multi-byte sequence straddles sample boundary: allow if truncated by window, reject if truncated at EOF.
      return windowTruncated ? controls / sample < MAX_CONTROL_RATIO : false;
    }
    const first = bytes[i + 1]!;
    if (first < spec.firstMin || first > spec.firstMax) return false;
    for (let k = 2; k < spec.length; k++) {
      const cont = bytes[i + k]!;
      if (cont < 0x80 || cont > 0xbf) return false;
    }
    i += spec.length;
  }

  return sample === 0 || controls / sample < MAX_CONTROL_RATIO;
}

/** Classifies bytes by magic number; falls back to `"text"` if valid UTF-8, else `null` (unknown binary). */
export function sniffMimeFamily(bytes: Uint8Array): MimeFamily | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "pdf"; // %PDF
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  // WEBP = RIFF....WEBP (bytes 0-3 "RIFF", bytes 8-11 "WEBP")
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "webp";
  }
  // WAV = RIFF....WAVE. Full PCM/container validation belongs to the sandbox decoder.
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x41, 0x56, 0x45], 8)) return "wav";
  // ID3 or MPEG audio frame sync (nonzero layer distinguishes ADTS AAC).
  if(startsWith(bytes,[0x49,0x44,0x33])||(bytes.length>=4&&bytes[0]===0xff&&(bytes[1]!&0xe0)===0xe0&&(bytes[1]!&0x06)!==0))return "mp3";
  // ZIP local file header (shared by OOXML docx/xlsx/pptx)
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return "zip";
  if (looksLikeText(bytes)) return "text";
  return null;
}

/**
 * Checks whether the declared MIME type matches the sniffed byte family (`false` -> `MIME_MISMATCH`).
 * Unknown declared MIMEs fail closed with `false`.
 */
export function declaredMimeMatchesBytes(declaredMime: string, bytes: Uint8Array): boolean {
  const expected = MIME_TO_FAMILY[declaredMime];
  if (expected === undefined) return false;
  return sniffMimeFamily(bytes) === expected;
}
