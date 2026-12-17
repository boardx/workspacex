import { inflateRawSync, inflateSync } from "node:zlib";
import type { OrgId } from "../../domain/org-id";
import type { ObjectStore } from "../artifact/ports";
import type { ClaimedAgentRun, HistoryAttachmentMeta } from "./ports";

const FALLBACK_EXCERPT_MAX_CHARS = 12_000;

interface SimplePdfCMap {
  readonly oneByte: Map<number, string>;
  readonly twoByte: Map<number, string>;
}

function hexToBytes(hexRaw: string): Uint8Array {
  const clean = hexRaw.replace(/[^0-9A-Fa-f]/g, "");
  if (!clean) return new Uint8Array(0);
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function decodeUtf16Be(bytes: Uint8Array): string {
  const units: number[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const u = ((bytes[i]! << 8) | bytes[i + 1]!) >>> 0;
    if (u !== 0) units.push(u);
  }
  return String.fromCharCode(...units);
}

function decodeCMapTarget(hex: string): string {
  const bytes = hexToBytes(hex);
  if (bytes.length === 0) return "";
  if (bytes.length === 1) return bytes[0] === 0 ? "" : String.fromCharCode(bytes[0]!);
  return decodeUtf16Be(bytes);
}

function parseToUnicodeCMap(text: string): SimplePdfCMap | null {
  if (!text.includes("beginbfchar") && !text.includes("beginbfrange")) return null;
  const oneByte = new Map<number, string>();
  const twoByte = new Map<number, string>();
  const put = (codeHex: string, target: string) => {
    if (!target) return;
    const clean = codeHex.replace(/[^0-9A-Fa-f]/g, "");
    if (!clean) return;
    const code = Number.parseInt(clean, 16);
    if (!Number.isFinite(code)) return;
    if (clean.length <= 2) oneByte.set(code, target);
    else twoByte.set(code, target);
  };

  for (const m of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of (m[1] ?? "").matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      put(pair[1]!, decodeCMapTarget(pair[2]!));
    }
  }
  for (const m of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const entryRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g;
    for (const entry of (m[1] ?? "").matchAll(entryRe)) {
      const startHex = entry[1]!;
      const start = Number.parseInt(startHex, 16);
      const end = Number.parseInt(entry[2]!, 16);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
      const span = Math.min(end - start, 4096);
      if (entry[3] !== undefined) {
        const dstBytes = hexToBytes(entry[3]);
        const base =
          dstBytes.length >= 2
            ? ((dstBytes[0]! << 8) | dstBytes[1]!) >>> 0
            : (dstBytes[0] ?? 0);
        for (let off = 0; off <= span; off += 1) {
          const cp = base + off;
          if (cp > 0 && cp <= 0x10ffff) {
            put((start + off).toString(16).padStart(startHex.length, "0"), String.fromCodePoint(cp));
          }
        }
      } else if (entry[4] !== undefined) {
        let off = 0;
        for (const item of entry[4].matchAll(/<([0-9A-Fa-f]+)>/g)) {
          if (off > span) break;
          put((start + off).toString(16).padStart(startHex.length, "0"), decodeCMapTarget(item[1]!));
          off += 1;
        }
      }
    }
  }
  return oneByte.size > 0 || twoByte.size > 0 ? { oneByte, twoByte } : null;
}

function inflatePdfStreamNode(raw: Uint8Array, dict: string): Uint8Array | null {
  if (/\/Subtype\s*\/Image\b|\/Type\s*\/XRef\b/.test(dict)) return null;
  if (!/\/FlateDecode\b|\/Fl\b/.test(dict)) {
    if (/\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode|Crypt)\b/.test(dict)) return null;
    return raw;
  }
  const candidates: Uint8Array[] = [raw];
  if (raw.length > 2 && (raw[raw.length - 1] === 0x0a || raw[raw.length - 1] === 0x0d)) {
    let end = raw.length;
    while (end > 2 && (raw[end - 1] === 0x0a || raw[end - 1] === 0x0d)) end -= 1;
    candidates.push(raw.subarray(0, end));
  }
  for (const cand of candidates) {
    try {
      return new Uint8Array(inflateSync(cand));
    } catch {
      try {
        return new Uint8Array(inflateRawSync(cand));
      } catch {
        /* try trimmed candidate */
      }
    }
  }
  return null;
}

function decodePdfTokenBytes(raw: Uint8Array, cmap: SimplePdfCMap | null, wasHex: boolean): string {
  if (raw.length === 0) return "";
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
    return decodeUtf16Be(raw.subarray(2));
  }
  if (cmap) {
    if (cmap.twoByte.size > 0 && raw.length >= 2 && raw.length % 2 === 0) {
      let out = "";
      let hits = 0;
      for (let i = 0; i + 1 < raw.length; i += 2) {
        const code = ((raw[i]! << 8) | raw[i + 1]!) >>> 0;
        const hit = cmap.twoByte.get(code);
        if (hit !== undefined) {
          out += hit;
          hits += 1;
        } else if (code >= 0x20 && code <= 0x7e) {
          out += String.fromCharCode(code);
        }
      }
      if (hits > 0) return out;
    }
    if (cmap.oneByte.size > 0) {
      let out = "";
      let hits = 0;
      for (const b of raw) {
        const hit = cmap.oneByte.get(b);
        if (hit !== undefined) {
          out += hit;
          hits += 1;
        } else if (b >= 0x20 && b <= 0x7e) {
          out += String.fromCharCode(b);
        }
      }
      if (hits > 0) return out;
    }
  }
  if (wasHex && raw.length >= 2 && raw.length % 2 === 0) {
    return decodeUtf16Be(raw);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return Array.from(raw)
      .filter((b) => b >= 0x20 || b === 0x09 || b === 0x0a)
      .map((b) => String.fromCharCode(b))
      .join("");
  }
}

export function extractFallbackPdfExcerpt(bytes: Uint8Array, filename: string): string {
  const latin1 = Buffer.from(bytes).toString("latin1");
  const pages = (latin1.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length || 1;

  const streams: Array<{ dict: string; data: Uint8Array }> = [];
  let cursor = 0;
  while (cursor < latin1.length) {
    const sIdx = latin1.indexOf("stream", cursor);
    if (sIdx < 0) break;
    if (sIdx >= 3 && latin1.slice(sIdx - 3, sIdx) === "end") {
      cursor = sIdx + 6;
      continue;
    }
    let dataStart = sIdx + 6;
    while (dataStart < bytes.length && (bytes[dataStart] === 0x20 || bytes[dataStart] === 0x09)) {
      dataStart += 1;
    }
    if (bytes[dataStart] === 0x0d) {
      dataStart += 1;
      if (bytes[dataStart] === 0x0a) dataStart += 1;
    } else if (bytes[dataStart] === 0x0a) {
      dataStart += 1;
    } else {
      cursor = sIdx + 6;
      continue;
    }
    const eIdx = latin1.indexOf("endstream", dataStart);
    if (eIdx < 0) break;
    let dataEnd = eIdx;
    while (dataEnd > dataStart && (bytes[dataEnd - 1] === 0x0a || bytes[dataEnd - 1] === 0x0d)) {
      dataEnd -= 1;
    }
    const dict = latin1.slice(Math.max(0, sIdx - 1536), sIdx);
    const inflated = inflatePdfStreamNode(bytes.subarray(dataStart, dataEnd), dict);
    if (inflated && inflated.length > 0) streams.push({ dict, data: inflated });
    cursor = eIdx + 9;
  }

  const mergedOne = new Map<number, string>();
  const mergedTwo = new Map<number, string>();
  for (const s of streams) {
    const text = Buffer.from(s.data).toString("latin1");
    const cm = parseToUnicodeCMap(text);
    if (cm) {
      for (const [k, v] of cm.oneByte) if (!mergedOne.has(k)) mergedOne.set(k, v);
      for (const [k, v] of cm.twoByte) if (!mergedTwo.has(k)) mergedTwo.set(k, v);
    }
  }
  const cmap = mergedOne.size > 0 || mergedTwo.size > 0 ? { oneByte: mergedOne, twoByte: mergedTwo } : null;

  const pieces: string[] = [];
  for (const s of streams) {
    if (/\/Subtype\s*\/XML\b/.test(s.dict)) continue;
    const content = Buffer.from(s.data).toString("latin1");
    if (content.includes("beginbfchar") || content.includes("beginbfrange") || !content.includes("BT")) continue;
    for (const btBlock of content.matchAll(/BT([\s\S]*?)ET/g)) {
      let line = "";
      const block = btBlock[1] ?? "";
      for (const opMatch of block.matchAll(/(?:\[((?:[^\]])*)\]\s*TJ)|(?:<([0-9A-Fa-f]+)>\s*Tj)|(?:\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|"))/g)) {
        if (opMatch[1] !== undefined) {
          for (const sub of opMatch[1].matchAll(/<([0-9A-Fa-f]+)>|\(((?:\\.|[^\\)])*)\)/g)) {
            if (sub[1] !== undefined) line += decodePdfTokenBytes(hexToBytes(sub[1]), cmap, true);
            else if (sub[2] !== undefined) line += decodePdfTokenBytes(Buffer.from(sub[2], "latin1"), cmap, false);
          }
        } else if (opMatch[2] !== undefined) {
          line += decodePdfTokenBytes(hexToBytes(opMatch[2]), cmap, true);
        } else if (opMatch[3] !== undefined) {
          line += decodePdfTokenBytes(Buffer.from(opMatch[3], "latin1"), cmap, false);
        }
      }
      if (line.trim()) pieces.push(line.trim());
    }
  }

  const combined = pieces.join("\n").trim();
  if (!combined) {
    return `[PDF 扫描件/无内嵌文字层: ${filename}, 共 ${pages} 页 — 当前附件未检测到内嵌文字层，请如实告知用户该 PDF 可能为扫描件或纯图片版文档。]`;
  }
  return combined.length > FALLBACK_EXCERPT_MAX_CHARS
    ? `${combined.slice(0, FALLBACK_EXCERPT_MAX_CHARS)}\n…（内容较长，此处为前 ${FALLBACK_EXCERPT_MAX_CHARS} 字摘录）`
    : combined;
}

export async function hydrateRunAttachmentsWithPdfFallback(
  objects: ObjectStore | undefined,
  orgId: OrgId,
  run: ClaimedAgentRun,
): Promise<ClaimedAgentRun> {
  if (!objects || run.inputAttachments.length === 0) return run;
  const needsFallback = run.inputAttachments.some(
    (att) =>
      Boolean(att.attachmentId) &&
      (att.mime === "application/pdf" || att.mime.startsWith("text/")) &&
      (att.extractionStatus !== "extracted" || !att.extractedExcerpt || att.extractedExcerpt.trim() === ""),
  );
  if (!needsFallback) return run;

  let changed = false;
  const hydrated: HistoryAttachmentMeta[] = [];
  for (const att of run.inputAttachments) {
    const alreadyExtracted =
      att.extractionStatus === "extracted" && Boolean(att.extractedExcerpt && att.extractedExcerpt.trim());
    if (alreadyExtracted || !att.attachmentId || (att.mime !== "application/pdf" && !att.mime.startsWith("text/"))) {
      hydrated.push(att);
      continue;
    }
    try {
      const bytes = await objects.get(`chat-attachments/${orgId}/${att.attachmentId}`);
      if (!bytes || bytes.byteLength === 0) {
        hydrated.push(att);
        continue;
      }
      const excerpt =
        att.mime === "application/pdf"
          ? extractFallbackPdfExcerpt(bytes, att.filename)
          : new TextDecoder("utf-8", { fatal: false }).decode(bytes).slice(0, FALLBACK_EXCERPT_MAX_CHARS).trim();
      if (excerpt) {
        hydrated.push({
          ...att,
          extractionStatus: "extracted",
          extractedExcerpt: excerpt,
        });
        changed = true;
      } else {
        hydrated.push(att);
      }
    } catch {
      hydrated.push(att);
    }
  }
  return changed ? { ...run, inputAttachments: hydrated } : run;
}
