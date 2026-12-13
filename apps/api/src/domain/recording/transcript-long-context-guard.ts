import { createHash } from "node:crypto";

export interface TranscriptChunk {
  chunkIndex: number;
  startOffset: number;
  endOffset: number;
  text: string;
}

function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
  }
  const nonCjk = text.length - cjk;
  return Math.ceil(cjk * 1.2 + nonCjk * 0.25);
}

/** Splits long multi-hour transcripts at CJK/EN sentence boundaries with bounded overlap. */
export function chunkLongTranscript(
  rawText: string,
  options: { maxChunkChars: number; overlapChars: number },
): {
  chunks: TranscriptChunk[];
  estimatedTokens: number;
  requiresMapReduce: boolean;
} {
  const text = rawText.trim();
  if (text.length === 0) {
    return { chunks: [], estimatedTokens: 0, requiresMapReduce: false };
  }

  const maxLen = Math.max(50, options.maxChunkChars);
  const overlap = Math.max(0, Math.min(options.overlapChars, Math.floor(maxLen / 2) - 1));

  if (text.length <= maxLen) {
    return {
      chunks: [{ chunkIndex: 0, startOffset: 0, endOffset: text.length, text }],
      estimatedTokens: estimateTokens(text),
      requiresMapReduce: false,
    };
  }

  const chunks: TranscriptChunk[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    let end = Math.min(text.length, cursor + maxLen);
    if (end < text.length) {
      // Search backward within the last 35% of the window for a sentence boundary
      const minBoundary = cursor + Math.floor(maxLen * 0.65);
      let splitAt = -1;
      for (let i = end - 1; i >= minBoundary; i--) {
        const ch = text[i]!;
        if (ch === "。" || ch === "！" || ch === "？" || ch === "." || ch === "!" || ch === "?" || ch === "\n") {
          splitAt = i + 1;
          break;
        }
      }
      if (splitAt > cursor) {
        end = splitAt;
      }
    }

    const slice = text.slice(cursor, end).trim();
    if (slice.length > 0) {
      chunks.push({
        chunkIndex: chunks.length,
        startOffset: cursor,
        endOffset: end,
        text: slice,
      });
    }

    if (end >= text.length) break;
    const nextCursor = Math.max(cursor + 1, end - overlap);
    cursor = nextCursor;
  }

  return {
    chunks,
    estimatedTokens: estimateTokens(text),
    requiresMapReduce: chunks.length > 1,
  };
}

/** Enforces org tenant isolation and strictly excludes unfinalized interim ASR text from synthesis. */
export function guardTranscriptForSynthesis(params: {
  actorOrgId: string;
  transcriptOrgId: string;
  finalizedText: string;
  interimText?: string;
  streamState: "idle" | "connecting" | "recording" | "stopping" | "completed" | "error";
}): {
  allowed: boolean;
  reason?: "cross_tenant_denied" | "no_finalized_text";
  canonicalText: string;
  isPartialLiveSnapshot: boolean;
} {
  if (!params.actorOrgId || params.actorOrgId !== params.transcriptOrgId) {
    return { allowed: false, reason: "cross_tenant_denied", canonicalText: "", isPartialLiveSnapshot: false };
  }

  const canonicalText = params.finalizedText.trim();
  if (canonicalText.length === 0) {
    return { allowed: false, reason: "no_finalized_text", canonicalText: "", isPartialLiveSnapshot: false };
  }

  const isPartialLiveSnapshot =
    params.streamState === "recording" || params.streamState === "stopping" || params.streamState === "error";

  return {
    allowed: true,
    canonicalText,
    isPartialLiveSnapshot,
  };
}

/** Computes a tenant-scoped deterministic SHA-256 cache digest for transcript synthesis outputs. */
export function computeTranscriptCacheKey(params: {
  orgId: string;
  targetId: string;
  canonicalText: string;
}): string {
  const hash = createHash("sha256")
    .update(`${params.orgId}\u0000${params.targetId}\u0000${params.canonicalText}`)
    .digest("hex")
    .slice(0, 16);
  return `tsyn_${hash}`;
}
