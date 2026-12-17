import { inflateSync, unzlibSync } from "fflate";

export const MAX_EXTRACTED_ATTACHMENT_CHARS = 24_000;

export interface ExtractedAttachmentPayload {
  readonly id: string;
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly pageCount?: number;
  readonly charCount: number;
  readonly truncated: boolean;
  readonly isScannedPdf: boolean;
  readonly extractedText: string;
}

export interface AttachmentExtractionResult {
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly kind: "pdf" | "text" | "binary";
  readonly pageCount?: number;
  readonly charCount: number;
  readonly truncated: boolean;
  readonly isScannedPdf: boolean;
  readonly extractedText: string;
}

const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".html",
  ".htm",
  ".xml",
  ".svg",
  ".yaml",
  ".yml",
  ".log",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".py",
  ".rs",
  ".go",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".cc",
  ".cpp",
  ".h",
  ".hpp",
  ".cs",
  ".rb",
  ".php",
  ".sql",
  ".sh",
  ".bash",
  ".zsh",
  ".toml",
  ".ini",
  ".cfg",
  ".conf",
  ".css",
  ".scss",
]);

const TEXT_MIME_EXACT = new Set([
  "application/json",
  "application/ld+json",
  "application/xml",
  "application/xhtml+xml",
  "application/yaml",
  "application/x-yaml",
  "application/javascript",
  "application/typescript",
  "application/sql",
  "application/toml",
]);

export const EXTRA_EXTRACTABLE_ACCEPT_EXTENSIONS = [
  ".pdf",
  ".txt",
  ".md",
  ".csv",
  ".tsv",
  ".json",
  ".html",
  ".xml",
  ".yaml",
  ".yml",
  ".log",
] as const;

function getLowerExtension(filename: string): string {
  const trimmed = filename.trim();
  const dot = trimmed.lastIndexOf(".");
  if (dot <= 0 || dot === trimmed.length - 1) return "";
  return trimmed.slice(dot).toLowerCase();
}

export function inferCanonicalAttachmentMime(filename: string, rawMime: string): string {
  const cleanMime = rawMime.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const ext = getLowerExtension(filename);
  if (cleanMime === "application/pdf" || ext === ".pdf") return "application/pdf";
  if (ext === ".md" || ext === ".markdown" || cleanMime === "text/markdown" || cleanMime === "text/x-markdown") {
    return "text/markdown";
  }
  if (ext === ".csv" || cleanMime === "text/csv") return "text/csv";
  if (ext === ".json" || ext === ".jsonl" || cleanMime === "application/json") return "application/json";
  if (ext === ".tsv" || cleanMime === "text/tab-separated-values") return "text/tab-separated-values";
  if (ext === ".html" || ext === ".htm" || cleanMime === "text/html") return "text/html";
  if (ext === ".xml" || cleanMime === "application/xml" || cleanMime === "text/xml") return "application/xml";
  if (ext === ".yaml" || ext === ".yml" || cleanMime === "application/x-yaml" || cleanMime === "text/yaml") {
    return "text/yaml";
  }
  if (TEXT_EXTENSIONS.has(ext)) {
    return cleanMime.startsWith("text/") ? cleanMime : "text/plain";
  }
  return cleanMime || "application/octet-stream";
}

export function isSupportedDocumentOrTextFile(filename: string, rawMime: string): boolean {
  const cleanMime = rawMime.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const ext = getLowerExtension(filename);
  if (cleanMime === "application/pdf" || ext === ".pdf") return true;
  if (cleanMime.startsWith("text/") || TEXT_MIME_EXACT.has(cleanMime)) return true;
  if (!cleanMime || cleanMime === "application/octet-stream") {
    return TEXT_EXTENSIONS.has(ext);
  }
  return TEXT_EXTENSIONS.has(ext);
}

function formatByteSizeBrief(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${(Math.round(kb * 10) / 10).toString()} KB`;
  const mb = kb / 1024;
  return `${(Math.round(mb * 10) / 10).toString()} MB`;
}

export function decodeTextBytesWithFallback(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return "";
  // UTF-16BE / UTF-16LE BOM check
  if (bytes.byteLength >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16BeBytes(bytes.subarray(2));
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    try {
      return new TextDecoder("utf-16le").decode(bytes.subarray(2));
    } catch {
      /* continue */
    }
  }
  try {
    const utf8 = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return normalizeExtractedWhitespace(utf8);
  } catch {
    try {
      const gb = new TextDecoder("gb18030", { fatal: false }).decode(bytes);
      return normalizeExtractedWhitespace(gb);
    } catch {
      return normalizeExtractedWhitespace(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
    }
  }
}

function normalizeExtractedWhitespace(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function boundExtractedText(
  text: string,
  maxChars: number = MAX_EXTRACTED_ATTACHMENT_CHARS,
): { text: string; totalChars: number; truncated: boolean } {
  const totalChars = text.length;
  if (totalChars <= maxChars) {
    return { text, totalChars, truncated: false };
  }
  return {
    text: `${text.slice(0, maxChars)}\n…（已截取前 ${maxChars.toLocaleString("en-US")} 字，全文共 ${totalChars.toLocaleString("en-US")} 字）`,
    totalChars,
    truncated: true,
  };
}

/* ── Pure TypeScript PDF FlateDecode + ToUnicode CMap + BT/ET Text Extractor ── */

interface PdfCMap {
  readonly oneByte: Map<number, string>;
  readonly twoByte: Map<number, string>;
  readonly prefersTwoByte: boolean;
}

function createEmptyCMap(): { oneByte: Map<number, string>; twoByte: Map<number, string> } {
  return { oneByte: new Map(), twoByte: new Map() };
}

function finalizeCMap(raw: { oneByte: Map<number, string>; twoByte: Map<number, string> }): PdfCMap {
  return {
    oneByte: raw.oneByte,
    twoByte: raw.twoByte,
    prefersTwoByte: raw.twoByte.size > 0,
  };
}

function decodeUtf16BeBytes(bytes: Uint8Array): string {
  const units: number[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = ((bytes[i]! << 8) | bytes[i + 1]!) >>> 0;
    if (code !== 0) units.push(code);
  }
  let out = "";
  const CHUNK = 4096;
  for (let i = 0; i < units.length; i += CHUNK) {
    out += String.fromCharCode(...units.slice(i, i + CHUNK));
  }
  return out;
}

function hexToBytes(hexRaw: string): Uint8Array {
  const clean = hexRaw.replace(/[^0-9A-Fa-f]/g, "");
  if (clean.length === 0) return new Uint8Array(0);
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function decodeCMapTargetHex(hexRaw: string): string {
  const bytes = hexToBytes(hexRaw);
  if (bytes.length === 0) return "";
  if (bytes.length === 1) {
    return bytes[0]! === 0 ? "" : String.fromCharCode(bytes[0]!);
  }
  return decodeUtf16BeBytes(bytes);
}

function parseToUnicodeCMap(cmapText: string): PdfCMap | null {
  if (!cmapText.includes("beginbfchar") && !cmapText.includes("beginbfrange")) {
    return null;
  }
  const store = createEmptyCMap();
  const hasTwoByteCodeSpace =
    /begincodespacerange[\s\S]*?<[0-9A-Fa-f]{3,4}>\s*<[0-9A-Fa-f]{3,4}>[\s\S]*?endcodespacerange/.test(
      cmapText,
    );

  const putMapping = (codeHex: string, target: string) => {
    if (!target) return;
    const cleanHex = codeHex.replace(/[^0-9A-Fa-f]/g, "");
    if (cleanHex.length === 0 || cleanHex.length > 8) return;
    const code = Number.parseInt(cleanHex, 16);
    if (!Number.isFinite(code)) return;
    if (cleanHex.length <= 2 && !hasTwoByteCodeSpace) {
      store.oneByte.set(code, target);
    } else if (cleanHex.length <= 2 && hasTwoByteCodeSpace) {
      store.oneByte.set(code, target);
    } else {
      store.twoByte.set(code, target);
    }
  };

  // 1. beginbfchar ... endbfchar
  const bfcharRegex = /beginbfchar([\s\S]*?)endbfchar/g;
  let match: RegExpExecArray | null;
  while ((match = bfcharRegex.exec(cmapText)) !== null) {
    const block = match[1] ?? "";
    const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let pair: RegExpExecArray | null;
    while ((pair = pairRegex.exec(block)) !== null) {
      const srcHex = pair[1]!;
      const dstHex = pair[2]!;
      putMapping(srcHex, decodeCMapTargetHex(dstHex));
    }
  }

  // 2. beginbfrange ... endbfrange
  const bfrangeRegex = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((match = bfrangeRegex.exec(cmapText)) !== null) {
    const block = match[1] ?? "";
    const entryRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g;
    let entry: RegExpExecArray | null;
    while ((entry = entryRegex.exec(block)) !== null) {
      const startHex = entry[1]!;
      const endHex = entry[2]!;
      const startCode = Number.parseInt(startHex, 16);
      const endCode = Number.parseInt(endHex, 16);
      if (!Number.isFinite(startCode) || !Number.isFinite(endCode) || endCode < startCode) continue;
      const span = Math.min(endCode - startCode, 4096);

      if (entry[3] !== undefined) {
        const dstStartHex = entry[3]!;
        const dstBytes = hexToBytes(dstStartHex);
        if (dstBytes.length <= 2) {
          const baseCodePoint =
            dstBytes.length === 2
              ? ((dstBytes[0]! << 8) | dstBytes[1]!) >>> 0
              : (dstBytes[0] ?? 0);
          for (let offset = 0; offset <= span; offset += 1) {
            const cp = baseCodePoint + offset;
            if (cp > 0 && cp <= 0x10ffff) {
              const codeHex = (startCode + offset)
                .toString(16)
                .padStart(startHex.length, "0");
              putMapping(codeHex, String.fromCodePoint(cp));
            }
          }
        } else {
          // Multi-char UTF-16BE prefix + incrementing last UTF-16 code unit
          const basePrefix = decodeUtf16BeBytes(dstBytes.subarray(0, dstBytes.length - 2));
          const lastUnit =
            ((dstBytes[dstBytes.length - 2]! << 8) | dstBytes[dstBytes.length - 1]!) >>> 0;
          for (let offset = 0; offset <= span; offset += 1) {
            const codeHex = (startCode + offset)
              .toString(16)
              .padStart(startHex.length, "0");
            putMapping(codeHex, basePrefix + String.fromCharCode(lastUnit + offset));
          }
        }
      } else if (entry[4] !== undefined) {
        const listBlock = entry[4]!;
        const itemRegex = /<([0-9A-Fa-f]+)>/g;
        let item: RegExpExecArray | null;
        let offset = 0;
        while ((item = itemRegex.exec(listBlock)) !== null && offset <= span) {
          const codeHex = (startCode + offset)
            .toString(16)
            .padStart(startHex.length, "0");
          putMapping(codeHex, decodeCMapTargetHex(item[1]!));
          offset += 1;
        }
      }
    }
  }

  if (store.oneByte.size === 0 && store.twoByte.size === 0) return null;
  return finalizeCMap(store);
}

function inflatePdfStream(rawStream: Uint8Array, dictText: string): Uint8Array | null {
  if (/\/Subtype\s*\/Image\b/.test(dictText) || /\/Type\s*\/XRef\b/.test(dictText)) {
    return null;
  }
  const hasFlate = /\/FlateDecode\b|\/Fl\b/.test(dictText);
  const hasAsciiHex = /\/ASCIIHexDecode\b|\/AHx\b/.test(dictText);
  let data = rawStream;
  if (hasAsciiHex) {
    const ascii = new TextDecoder("latin1").decode(data);
    const gt = ascii.indexOf(">");
    data = hexToBytes(gt >= 0 ? ascii.slice(0, gt) : ascii);
  }
  if (!hasFlate) {
    // Skip encrypted or unsupported filters like DCTDecode / JPXDecode / JBIG2Decode / CCITTFaxDecode
    if (/\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode|Crypt)\b/.test(dictText)) {
      return null;
    }
    return data;
  }

  const candidates: Uint8Array[] = [data];
  // PDF streams frequently carry 1-2 trailing CR/LF bytes right before `endstream`
  if (data.length > 2 && (data[data.length - 1] === 0x0a || data[data.length - 1] === 0x0d)) {
    let end = data.length;
    while (end > 2 && (data[end - 1] === 0x0a || data[end - 1] === 0x0d)) end -= 1;
    candidates.push(data.subarray(0, end));
  }

  for (const candidate of candidates) {
    try {
      return unzlibSync(candidate);
    } catch {
      try {
        return inflateSync(candidate);
      } catch {
        /* try next candidate */
      }
    }
  }
  return null;
}

function findBytes(haystack: Uint8Array, needle: Uint8Array, fromIndex: number): number {
  const limit = haystack.length - needle.length;
  if (limit < fromIndex) return -1;
  const first = needle[0]!;
  outer: for (let i = fromIndex; i <= limit; i += 1) {
    if (haystack[i] !== first) continue;
    for (let j = 1; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

interface ParsedPdfStreamObj {
  readonly objId: number | null;
  readonly dict: string;
  readonly decoded: Uint8Array;
}

function decodePdfStringBytes(
  rawBytes: Uint8Array,
  activeCMap: PdfCMap | null,
  globalCMap: PdfCMap | null,
  wasHex: boolean,
): string {
  if (rawBytes.length === 0) return "";

  // Explicit UTF-16BE BOM always wins
  if (rawBytes.length >= 2 && rawBytes[0] === 0xfe && rawBytes[1] === 0xff) {
    return decodeUtf16BeBytes(rawBytes.subarray(2));
  }

  const cmap = activeCMap ?? globalCMap;
  if (cmap) {
    if (cmap.prefersTwoByte && rawBytes.length >= 2 && rawBytes.length % 2 === 0) {
      let mappedCount = 0;
      let out = "";
      for (let i = 0; i + 1 < rawBytes.length; i += 2) {
        const code = ((rawBytes[i]! << 8) | rawBytes[i + 1]!) >>> 0;
        const hit = cmap.twoByte.get(code);
        if (hit !== undefined) {
          out += hit;
          mappedCount += 1;
        } else if (!activeCMap && globalCMap && globalCMap.oneByte.has(rawBytes[i]!)) {
          // Fallback handled below if 0 two-byte hits
        } else if (code >= 0x20 && code <= 0x7e) {
          out += String.fromCharCode(code);
        } else if (code >= 0x4e00 && code <= 0x9fff) {
          out += String.fromCharCode(code);
        }
      }
      if (mappedCount > 0) return out;
    }
    if (cmap.oneByte.size > 0) {
      let mappedCount = 0;
      let out = "";
      for (let i = 0; i < rawBytes.length; i += 1) {
        const b = rawBytes[i]!;
        const hit = cmap.oneByte.get(b);
        if (hit !== undefined) {
          out += hit;
          mappedCount += 1;
        } else if (b >= 0x20 && b <= 0x7e) {
          out += String.fromCharCode(b);
        }
      }
      if (mappedCount > 0) return out;
    }
  }

  // Hex string without CMap: check if UTF-16BE (even length, CJK range or 0x00 high bytes for ASCII)
  if (wasHex && rawBytes.length >= 2 && rawBytes.length % 2 === 0) {
    let looksUtf16 = false;
    for (let i = 0; i + 1 < rawBytes.length; i += 2) {
      const hi = rawBytes[i]!;
      const lo = rawBytes[i + 1]!;
      if ((hi === 0x00 && lo >= 0x20 && lo <= 0x7e) || (hi >= 0x30 && hi <= 0x9f)) {
        looksUtf16 = true;
        break;
      }
    }
    if (looksUtf16) {
      return decodeUtf16BeBytes(rawBytes);
    }
  }

  // Try strict UTF-8 (covers modern UTF-8 literal PDF strings), fallback to PDFDocEncoding / Latin-1
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
  } catch {
    let out = "";
    for (let i = 0; i < rawBytes.length; i += 1) {
      const b = rawBytes[i]!;
      if (b >= 0x20 || b === 0x09 || b === 0x0a) {
        out += String.fromCharCode(b);
      }
    }
    return out;
  }
}

function readPdfLiteralString(src: string, startIdx: number): { bytes: Uint8Array; nextIdx: number } {
  const out: number[] = [];
  let depth = 1;
  let i = startIdx + 1; // skip opening '('
  while (i < src.length && depth > 0) {
    const ch = src.charCodeAt(i);
    if (ch === 0x5c /* '\\' */) {
      i += 1;
      if (i >= src.length) break;
      const esc = src.charCodeAt(i);
      if (esc === 0x6e /* n */) {
        out.push(0x0a);
        i += 1;
      } else if (esc === 0x72 /* r */) {
        out.push(0x0d);
        i += 1;
      } else if (esc === 0x74 /* t */) {
        out.push(0x09);
        i += 1;
      } else if (esc === 0x62 /* b */) {
        out.push(0x08);
        i += 1;
      } else if (esc === 0x66 /* f */) {
        out.push(0x0c);
        i += 1;
      } else if (esc === 0x0d /* CR */) {
        i += 1;
        if (i < src.length && src.charCodeAt(i) === 0x0a) i += 1;
      } else if (esc === 0x0a /* LF */) {
        i += 1;
      } else if (esc >= 0x30 && esc <= 0x37) {
        // Octal \ddd (1-3 octal digits)
        let oct = src[i]!;
        i += 1;
        if (i < src.length && src.charCodeAt(i) >= 0x30 && src.charCodeAt(i) <= 0x37) {
          oct += src[i]!;
          i += 1;
          if (i < src.length && src.charCodeAt(i) >= 0x30 && src.charCodeAt(i) <= 0x37) {
            oct += src[i]!;
            i += 1;
          }
        }
        out.push(Number.parseInt(oct, 8) & 0xff);
      } else {
        out.push(esc & 0xff);
        i += 1;
      }
    } else if (ch === 0x28 /* '(' */) {
      depth += 1;
      out.push(ch);
      i += 1;
    } else if (ch === 0x29 /* ')' */) {
      depth -= 1;
      if (depth > 0) out.push(ch);
      i += 1;
    } else {
      out.push(ch & 0xff);
      i += 1;
    }
  }
  return { bytes: new Uint8Array(out), nextIdx: i };
}

type PdfToken =
  | { readonly kind: "str"; readonly bytes: Uint8Array; readonly wasHex: boolean }
  | { readonly kind: "num"; readonly value: number }
  | { readonly kind: "name"; readonly value: string }
  | { readonly kind: "array"; readonly items: readonly PdfToken[] }
  | { readonly kind: "op"; readonly value: string };

function tokenizePdfContentBlock(block: string): PdfToken[] {
  const tokens: PdfToken[] = [];
  let arrayStack: PdfToken[][] | null = null;
  const emit = (tok: PdfToken) => {
    if (arrayStack && arrayStack.length > 0) {
      arrayStack[arrayStack.length - 1]!.push(tok);
    } else {
      tokens.push(tok);
    }
  };

  let i = 0;
  const len = block.length;
  while (i < len) {
    const ch = block.charCodeAt(i);
    // Whitespace
    if (ch <= 0x20) {
      i += 1;
      continue;
    }
    // Comment %...
    if (ch === 0x25 /* '%' */) {
      while (i < len && block.charCodeAt(i) !== 0x0a && block.charCodeAt(i) !== 0x0d) i += 1;
      continue;
    }
    // Literal string (...)
    if (ch === 0x28 /* '(' */) {
      const parsed = readPdfLiteralString(block, i);
      emit({ kind: "str", bytes: parsed.bytes, wasHex: false });
      i = parsed.nextIdx;
      continue;
    }
    // Dict << ... >> or Hex string <...>
    if (ch === 0x3c /* '<' */) {
      if (i + 1 < len && block.charCodeAt(i + 1) === 0x3c) {
        // Skip inline dictionary << ... >>
        let depth = 1;
        i += 2;
        while (i < len && depth > 0) {
          if (block.charCodeAt(i) === 0x3c && i + 1 < len && block.charCodeAt(i + 1) === 0x3c) {
            depth += 1;
            i += 2;
          } else if (block.charCodeAt(i) === 0x3e && i + 1 < len && block.charCodeAt(i + 1) === 0x3e) {
            depth -= 1;
            i += 2;
          } else if (block.charCodeAt(i) === 0x28) {
            i = readPdfLiteralString(block, i).nextIdx;
          } else {
            i += 1;
          }
        }
        continue;
      }
      const close = block.indexOf(">", i + 1);
      const hexContent = close >= 0 ? block.slice(i + 1, close) : block.slice(i + 1);
      emit({ kind: "str", bytes: hexToBytes(hexContent), wasHex: true });
      i = close >= 0 ? close + 1 : len;
      continue;
    }
    if (ch === 0x3e /* '>' */) {
      i += 1;
      continue;
    }
    // Array [ ... ]
    if (ch === 0x5b /* '[' */) {
      if (!arrayStack) arrayStack = [];
      arrayStack.push([]);
      i += 1;
      continue;
    }
    if (ch === 0x5d /* ']' */) {
      if (arrayStack && arrayStack.length > 0) {
        const finished = arrayStack.pop()!;
        emit({ kind: "array", items: finished });
      }
      i += 1;
      continue;
    }
    // Name /Foo
    if (ch === 0x2f /* '/' */) {
      let end = i + 1;
      while (
        end < len &&
        block.charCodeAt(end) > 0x20 &&
        !"()<>[]{}/%".includes(block[end]!)
      ) {
        end += 1;
      }
      emit({ kind: "name", value: block.slice(i + 1, end) });
      i = end;
      continue;
    }
    // Number or operator
    let end = i;
    while (
      end < len &&
      block.charCodeAt(end) > 0x20 &&
      !"()<>[]{}/%".includes(block[end]!)
    ) {
      end += 1;
    }
    const word = block.slice(i, end);
    i = end;
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      emit({ kind: "num", value: Number.parseFloat(word) });
    } else {
      emit({ kind: "op", value: word });
    }
  }
  return tokens;
}

function shouldInsertSpaceBetween(prev: string, next: string): boolean {
  if (!prev || !next) return false;
  const lastCode = prev.charCodeAt(prev.length - 1);
  const firstCode = next.charCodeAt(0);
  // Do not insert extra spaces between CJK characters
  const isCjk = (c: number) =>
    (c >= 0x2e80 && c <= 0x9fff) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xff00 && c <= 0xffef);
  if (isCjk(lastCode) || isCjk(firstCode)) return false;
  if (/\s$/.test(prev) || /^\s/.test(next)) return false;
  return true;
}

function extractTextFromContentStream(
  contentLatin1: string,
  fontCMapByName: ReadonlyMap<string, PdfCMap>,
  globalCMap: PdfCMap | null,
): string {
  if (!contentLatin1.includes("BT") || (!contentLatin1.includes("Tj") && !contentLatin1.includes("TJ") && !contentLatin1.includes("'"))) {
    return "";
  }
  const chunks: string[] = [];
  let activeFontCMap: PdfCMap | null = null;
  let lastTmY: number | null = null;

  // Process each BT ... ET text object (keep activeFontCMap across BT..ET in same stream because PDF graphics state Tf can precede BT!)
  const tokens = tokenizePdfContentBlock(contentLatin1);
  const args: PdfToken[] = [];
  let inTextObject = false;

  const pushText = (piece: string) => {
    if (!piece) return;
    chunks.push(piece);
  };

  const pushNewline = () => {
    if (chunks.length === 0) return;
    const last = chunks[chunks.length - 1]!;
    if (!last.endsWith("\n")) chunks.push("\n");
  };

  for (const tok of tokens) {
    if (tok.kind !== "op") {
      args.push(tok);
      continue;
    }
    const op = tok.value;
    if (op === "BT") {
      if (inTextObject) pushNewline();
      inTextObject = true;
      lastTmY = null;
      args.length = 0;
      continue;
    }
    if (op === "ET") {
      pushNewline();
      inTextObject = false;
      args.length = 0;
      continue;
    }
    if (op === "Tf") {
      const nameTok = args.length >= 2 ? args[args.length - 2] : args[0];
      if (nameTok?.kind === "name") {
        activeFontCMap = fontCMapByName.get(nameTok.value) ?? null;
      }
      args.length = 0;
      continue;
    }
    if (op === "Td" || op === "TD") {
      if (args.length >= 2) {
        const tx = args[args.length - 2];
        const ty = args[args.length - 1];
        if (ty?.kind === "num" && Math.abs(ty.value) > 0.5) {
          pushNewline();
        } else if (tx?.kind === "num" && tx.value > 3 && chunks.length > 0) {
          const prev = chunks[chunks.length - 1]!;
          if (shouldInsertSpaceBetween(prev, "A")) chunks.push(" ");
        }
      }
      args.length = 0;
      continue;
    }
    if (op === "Tm") {
      if (args.length >= 6) {
        const yTok = args[args.length - 1];
        if (yTok?.kind === "num") {
          if (lastTmY !== null && Math.abs(yTok.value - lastTmY) > 1.5) {
            pushNewline();
          }
          lastTmY = yTok.value;
        }
      }
      args.length = 0;
      continue;
    }
    if (op === "T*") {
      pushNewline();
      args.length = 0;
      continue;
    }
    if (op === "Tj") {
      const strTok = args[args.length - 1];
      if (strTok?.kind === "str") {
        pushText(decodePdfStringBytes(strTok.bytes, activeFontCMap, globalCMap, strTok.wasHex));
      }
      args.length = 0;
      continue;
    }
    if (op === "'" || op === '"') {
      pushNewline();
      const strTok = args[args.length - 1];
      if (strTok?.kind === "str") {
        pushText(decodePdfStringBytes(strTok.bytes, activeFontCMap, globalCMap, strTok.wasHex));
      }
      args.length = 0;
      continue;
    }
    if (op === "TJ") {
      const arrTok = args[args.length - 1];
      if (arrTok?.kind === "array") {
        let lineBuf = "";
        for (const item of arrTok.items) {
          if (item.kind === "str") {
            const piece = decodePdfStringBytes(item.bytes, activeFontCMap, globalCMap, item.wasHex);
            lineBuf += piece;
          } else if (item.kind === "num" && item.value < -120) {
            if (lineBuf.length > 0 && !/\s$/.test(lineBuf)) {
              lineBuf += " ";
            }
          }
        }
        pushText(lineBuf);
      }
      args.length = 0;
      continue;
    }
    args.length = 0;
  }

  return chunks.join("");
}

export function extractPdfTextFromBytes(
  bytes: Uint8Array,
  filename: string,
): { text: string; pageCount: number; isScannedPdf: boolean } {
  const latin1 = new TextDecoder("latin1").decode(bytes);

  // 1. Count PDF pages reliably
  const pageMatches = latin1.match(/\/Type\s*\/Page\b(?!s)/g);
  let pageCount = pageMatches ? pageMatches.length : 0;
  if (pageCount === 0) {
    const countMatches = [...latin1.matchAll(/\/Count\s+(\d+)/g)]
      .map((m) => Number.parseInt(m[1]!, 10))
      .filter((n) => Number.isFinite(n) && n > 0 && n < 50_000);
    pageCount = countMatches.length > 0 ? Math.max(...countMatches) : 1;
  }

  // 2. Collect all indirect object dictionaries (including compressed PDF 1.5+ /Type /ObjStm)
  const objectBodies = new Map<number, string>();
  const objHeaderRegex = /(?:^|[\r\n\s])(\d+)\s+\d+\s+obj\b/g;
  const objPositions: Array<{ objId: number; headerStart: number; bodyStart: number }> = [];
  let objMatch: RegExpExecArray | null;
  while ((objMatch = objHeaderRegex.exec(latin1)) !== null) {
    const objId = Number.parseInt(objMatch[1]!, 10);
    objPositions.push({
      objId,
      headerStart: objMatch.index,
      bodyStart: objMatch.index + objMatch[0].length,
    });
  }

  for (let idx = 0; idx < objPositions.length; idx += 1) {
    const cur = objPositions[idx]!;
    const nextStart = idx + 1 < objPositions.length ? objPositions[idx + 1]!.headerStart : latin1.length;
    const slice = latin1.slice(cur.bodyStart, Math.min(cur.bodyStart + 8192, nextStart));
    const streamPos = slice.indexOf("stream");
    const endobjPos = slice.indexOf("endobj");
    const cut =
      streamPos >= 0 && (endobjPos < 0 || streamPos < endobjPos)
        ? streamPos
        : endobjPos >= 0
          ? endobjPos
          : slice.length;
    objectBodies.set(cur.objId, slice.slice(0, cut));
  }

  // 3. Locate & inflate all PDF streams
  const streamNeedle = new TextEncoder().encode("stream");
  const endstreamNeedle = new TextEncoder().encode("endstream");
  const decodedStreams: ParsedPdfStreamObj[] = [];

  let cursor = 0;
  while (cursor < bytes.length) {
    const sIdx = findBytes(bytes, streamNeedle, cursor);
    if (sIdx < 0) break;
    // Must not be `endstream`!
    if (sIdx >= 3 && bytes[sIdx - 3] === 0x65 && bytes[sIdx - 2] === 0x6e && bytes[sIdx - 1] === 0x64) {
      cursor = sIdx + 6;
      continue;
    }
    let dataStart = sIdx + 6;
    // Skip optional spaces before EOL after `stream`
    while (dataStart < bytes.length && (bytes[dataStart] === 0x20 || bytes[dataStart] === 0x09)) {
      dataStart += 1;
    }
    if (dataStart < bytes.length && bytes[dataStart] === 0x0d) {
      dataStart += 1;
      if (dataStart < bytes.length && bytes[dataStart] === 0x0a) dataStart += 1;
    } else if (dataStart < bytes.length && bytes[dataStart] === 0x0a) {
      dataStart += 1;
    } else {
      cursor = sIdx + 6;
      continue;
    }

    const eIdx = findBytes(bytes, endstreamNeedle, dataStart);
    if (eIdx < 0) break;

    let dataEnd = eIdx;
    if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0a) {
      dataEnd -= 1;
      if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0d) dataEnd -= 1;
    } else if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0d) {
      dataEnd -= 1;
    }

    // Read preceding dictionary << ... >> and enclosing object ID
    const lookbackStart = Math.max(0, sIdx - 2048);
    const headerChunk = latin1.slice(lookbackStart, sIdx);
    const dictStartRel = headerChunk.lastIndexOf("<<");
    const dictText = dictStartRel >= 0 ? headerChunk.slice(dictStartRel) : headerChunk;

    let ownerObjId: number | null = null;
    const objIdMatches = [...headerChunk.matchAll(/(\d+)\s+\d+\s+obj\b/g)];
    if (objIdMatches.length > 0) {
      ownerObjId = Number.parseInt(objIdMatches[objIdMatches.length - 1]![1]!, 10);
    }

    const inflated = inflatePdfStream(bytes.subarray(dataStart, dataEnd), dictText);
    if (inflated && inflated.length > 0) {
      decodedStreams.push({ objId: ownerObjId, dict: dictText, decoded: inflated });

      // Unpack PDF 1.5+ /Type /ObjStm compressed objects so font -> ToUnicode refs resolve!
      if (/\/Type\s*\/ObjStm\b/.test(dictText)) {
        const firstMatch = /\/First\s+(\d+)/.exec(dictText);
        const nMatch = /\/N\s+(\d+)/.exec(dictText);
        if (firstMatch && nMatch) {
          const firstOffset = Number.parseInt(firstMatch[1]!, 10);
          const count = Number.parseInt(nMatch[1]!, 10);
          const stmText = new TextDecoder("latin1").decode(inflated);
          const headerTokens = stmText
            .slice(0, firstOffset)
            .trim()
            .split(/\s+/)
            .map((t) => Number.parseInt(t, 10));
          const entries: Array<{ id: number; offset: number }> = [];
          for (let k = 0; k + 1 < headerTokens.length && entries.length < count; k += 2) {
            if (Number.isFinite(headerTokens[k]) && Number.isFinite(headerTokens[k + 1])) {
              entries.push({ id: headerTokens[k]!, offset: firstOffset + headerTokens[k + 1]! });
            }
          }
          for (let k = 0; k < entries.length; k += 1) {
            const startOff = entries[k]!.offset;
            const endOff = k + 1 < entries.length ? entries[k + 1]!.offset : stmText.length;
            if (startOff >= 0 && startOff < endOff && startOff < stmText.length) {
              objectBodies.set(entries[k]!.id, stmText.slice(startOff, endOff));
            }
          }
        }
      }
    }

    cursor = eIdx + 9;
  }

  // Re-count pages if /Type /ObjStm unpacked compressed /Type /Page objects!
  let unpackedPages = 0;
  for (const body of objectBodies.values()) {
    if (/\/Type\s*\/Page\b(?!s)/.test(body)) unpackedPages += 1;
  }
  if (unpackedPages > pageCount) pageCount = unpackedPages;

  // 4. Parse all ToUnicode CMap streams & wire Font Resource Name -> CMap
  const cmapByObjId = new Map<number, PdfCMap>();
  const mergedStore = createEmptyCMap();

  for (const streamObj of decodedStreams) {
    const text = new TextDecoder("latin1").decode(streamObj.decoded);
    const cmap = parseToUnicodeCMap(text);
    if (cmap) {
      if (streamObj.objId !== null) {
        cmapByObjId.set(streamObj.objId, cmap);
      }
      for (const [k, v] of cmap.oneByte.entries()) {
        if (!mergedStore.oneByte.has(k)) mergedStore.oneByte.set(k, v);
      }
      for (const [k, v] of cmap.twoByte.entries()) {
        if (!mergedStore.twoByte.has(k)) mergedStore.twoByte.set(k, v);
      }
    }
  }

  const globalCMap =
    mergedStore.oneByte.size > 0 || mergedStore.twoByte.size > 0
      ? finalizeCMap(mergedStore)
      : null;

  // Map font object ID -> ToUnicode CMap
  const fontObjToCMap = new Map<number, PdfCMap>();
  for (const [objId, body] of objectBodies.entries()) {
    const toUni = /\/ToUnicode\s+(\d+)\s+\d+\s+R\b/.exec(body);
    if (toUni) {
      const cmapObjId = Number.parseInt(toUni[1]!, 10);
      const cmap = cmapByObjId.get(cmapObjId);
      if (cmap) fontObjToCMap.set(objId, cmap);
    }
  }

  // Map font resource names (/F1, /TT0, /C2_0, etc.) -> CMap across resource dicts
  const fontCMapByName = new Map<string, PdfCMap>();
  for (const body of objectBodies.values()) {
    const fontRefRegex = /\/([A-Za-z0-9_.+-]+)\s+(\d+)\s+\d+\s+R\b/g;
    let refMatch: RegExpExecArray | null;
    while ((refMatch = fontRefRegex.exec(body)) !== null) {
      const resName = refMatch[1]!;
      const targetObj = Number.parseInt(refMatch[2]!, 10);
      const cmap = fontObjToCMap.get(targetObj);
      if (cmap && !fontCMapByName.has(resName)) {
        fontCMapByName.set(resName, cmap);
      }
    }
  }

  // 5. Extract text from all content streams in document order
  const extractedSections: string[] = [];
  for (const streamObj of decodedStreams) {
    const contentText = new TextDecoder("latin1").decode(streamObj.decoded);
    if (contentText.includes("beginbfchar") || contentText.includes("beginbfrange")) {
      continue; // CMap stream, not page content
    }
    if (/\/Subtype\s*\/XML\b/.test(streamObj.dict)) {
      continue; // XMP metadata packet
    }
    const piece = extractTextFromContentStream(contentText, fontCMapByName, globalCMap);
    const normalized = normalizeExtractedWhitespace(piece);
    if (normalized.length > 0) {
      extractedSections.push(normalized);
    }
  }

  const combined = normalizeExtractedWhitespace(extractedSections.join("\n\n"));
  if (combined.length === 0) {
    return {
      text: `[PDF 扫描件/无内嵌文字层: ${filename}, 共 ${pageCount} 页, ${formatByteSizeBrief(bytes.byteLength)}]`,
      pageCount,
      isScannedPdf: true,
    };
  }
  return {
    text: combined,
    pageCount,
    isScannedPdf: false,
  };
}

export function extractAttachmentTextFromBytes(
  bytes: Uint8Array,
  filename: string,
  rawMime: string = "",
  maxChars: number = MAX_EXTRACTED_ATTACHMENT_CHARS,
): AttachmentExtractionResult {
  const mime = inferCanonicalAttachmentMime(filename, rawMime);
  const isPdfHeader =
    bytes.byteLength >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d;   // -

  if (mime === "application/pdf" || isPdfHeader) {
    const pdfRes = extractPdfTextFromBytes(bytes, filename);
    if (pdfRes.isScannedPdf) {
      return {
        filename,
        mime: "application/pdf",
        bytes: bytes.byteLength,
        kind: "pdf",
        pageCount: pdfRes.pageCount,
        charCount: 0,
        truncated: false,
        isScannedPdf: true,
        extractedText: pdfRes.text,
      };
    }
    const bounded = boundExtractedText(pdfRes.text, maxChars);
    return {
      filename,
      mime: "application/pdf",
      bytes: bytes.byteLength,
      kind: "pdf",
      pageCount: pdfRes.pageCount,
      charCount: bounded.totalChars,
      truncated: bounded.truncated,
      isScannedPdf: false,
      extractedText: bounded.text,
    };
  }

  if (isSupportedDocumentOrTextFile(filename, mime)) {
    const rawText = decodeTextBytesWithFallback(bytes);
    const bounded = boundExtractedText(rawText, maxChars);
    return {
      filename,
      mime,
      bytes: bytes.byteLength,
      kind: "text",
      charCount: bounded.totalChars,
      truncated: bounded.truncated,
      isScannedPdf: false,
      extractedText: bounded.text,
    };
  }

  return {
    filename,
    mime,
    bytes: bytes.byteLength,
    kind: "binary",
    charCount: 0,
    truncated: false,
    isScannedPdf: false,
    extractedText: "",
  };
}

export async function extractAttachmentText(
  file: Blob & { readonly name?: string; readonly type?: string },
  maxChars: number = MAX_EXTRACTED_ATTACHMENT_CHARS,
): Promise<AttachmentExtractionResult> {
  const filename = typeof file.name === "string" && file.name.trim() ? file.name.trim() : "attachment";
  const mime = typeof file.type === "string" ? file.type : "";
  let bytes: Uint8Array;
  if (typeof file.arrayBuffer === "function") {
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    bytes = new Uint8Array(await new Response(file).arrayBuffer());
  }
  return extractAttachmentTextFromBytes(bytes, filename, mime, maxChars);
}

export function formatAttachmentGroundingBlock(
  attachments: readonly ExtractedAttachmentPayload[],
): string {
  if (attachments.length === 0) return "";
  const blocks: string[] = [];
  for (const att of attachments) {
    const metaParts: string[] = [att.mime];
    if (typeof att.pageCount === "number" && att.pageCount > 0) {
      metaParts.push(`${att.pageCount} 页`);
    }
    metaParts.push(formatByteSizeBrief(att.bytes));
    const header = `【附件内容：${att.filename}（${metaParts.join(" · ")}）】`;
    if (att.isScannedPdf) {
      blocks.push(
        `${header}\n${att.extractedText}\n（提示：该 PDF 无可直接提取的内嵌文字层，请如实告知用户当前附件为扫描件或图片版 PDF，建议提供文字版 PDF 或清晰截图以便分析。）`,
      );
    } else if (att.extractedText.trim().length > 0) {
      blocks.push(`${header}\n${att.extractedText.trim()}`);
    } else {
      blocks.push(`${header}\n[附件已上传，但未提取到可读文本内容]`);
    }
  }
  return blocks.join("\n\n");
}
