import { unzipSync } from "fflate";

const WORD = "word/document.xml";
const PRESENTATION = "ppt/presentation.xml";
const RELATIONSHIPS = "ppt/_rels/presentation.xml.rels";
const SLIDE = /^ppt\/slides\/slide([1-9]\d*)\.xml$/;
const MAX_XML_BYTES = 512 * 1024;
const MAX_SLIDES = 12;
const MAX_ZIP_ENTRIES = 2_048;
const MAX_TEXT = 24_000;
const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const DRAWING_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const PRESENTATION_NS = "http://schemas.openxmlformats.org/presentationml/2006/main";
const RELATIONSHIP_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_NS = "http://schemas.openxmlformats.org/package/2006/relationships";

function isBoundedOfficeArchive(bytes: Uint8Array) {
  // Ordinary, single-volume Office packages have a bounded central directory.
  const zip = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22 || zip.getUint32(0, true) !== 0x04034b50) return false;
  let directory = bytes.length - 22;
  const minimum = Math.max(0, directory - 65_535);
  while (directory >= minimum && zip.getUint32(directory, true) !== 0x06054b50) directory--;
  if (directory < minimum) return false;
  return directory + 22 + zip.getUint16(directory + 20, true) === bytes.length
    && zip.getUint16(directory + 4, true) === 0 && zip.getUint16(directory + 6, true) === 0
    && zip.getUint16(directory + 8, true) === zip.getUint16(directory + 10, true)
    && zip.getUint16(directory + 10, true) <= MAX_ZIP_ENTRIES
    && (directory < 20 || zip.getUint32(directory - 20, true) !== 0x07064b50);
}

function extract(entries: Uint8Array, wanted: (name: string) => boolean) {
  const seen = new Set<string>();
  return unzipSync(entries, {
    filter: ({ name, size, originalSize }) => {
      if (size > MAX_XML_BYTES || originalSize > MAX_XML_BYTES || seen.has(name) || !wanted(name)) return false;
      seen.add(name);
      return true;
    },
  });
}

function parseXml(bytes: Uint8Array | undefined) {
  if (!bytes) return null;
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/<!DOCTYPE/i.test(xml)) return null;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  return doc.getElementsByTagName("parsererror").length ? null : doc;
}

function slideOrder(presentation: Document, relationships: Document) {
  const targets = new Map<string, string>();
  for (const entry of Array.from(relationships.getElementsByTagNameNS(PACKAGE_NS, "Relationship"))) {
    const target = entry.getAttribute("Target");
    const id = entry.getAttribute("Id");
    if (!id || !target || entry.getAttribute("TargetMode") === "External") continue;
    if (entry.getAttribute("Type") !== RELATIONSHIP_NS + "/slide") continue;
    const name = target.startsWith("/") ? target.slice(1) : "ppt/" + target;
    if (SLIDE.test(name)) targets.set(id, name);
  }
  return Array.from(presentation.getElementsByTagNameNS(PRESENTATION_NS, "sldId")).slice(0, MAX_SLIDES)
    .map((slide, index) => ({ name: targets.get(slide.getAttributeNS(RELATIONSHIP_NS, "id") ?? ""), number: index + 1 }));
}

function paragraphText(paragraph: Element, ns: string) {
  const parts: string[] = [];
  const walk = (element: Element) => {
    if (element.namespaceURI === ns) {
      if (element.localName === "p") return;
      if (element.localName === "t") { parts.push(element.textContent ?? ""); return; }
      if (element.localName === "tab") { parts.push("\t"); return; }
      if (element.localName === "br" || element.localName === "cr") { parts.push("\n"); return; }
    }
    for (const child of Array.from(element.children)) walk(child);
  };
  for (const child of Array.from(paragraph.children)) walk(child);
  return parts.join("");
}

export function boardOfficeTextPreview(bytes: Uint8Array, kind: "word" | "slides") {
  if (!isBoundedOfficeArchive(bytes)) return [];
  if (kind === "word") {
    const doc = parseXml(extract(bytes, name => name === WORD)[WORD]);
    if (!doc) return [];
    const text = Array.from(doc.getElementsByTagNameNS(WORD_NS, "p"), paragraph => paragraphText(paragraph, WORD_NS)).join("\n").trim().slice(0, MAX_TEXT);
    return text ? [{ title: null, text }] : [];
  }
  const index = extract(bytes, name => name === PRESENTATION || name === RELATIONSHIPS);
  const presentation = parseXml(index[PRESENTATION]);
  const relationships = parseXml(index[RELATIONSHIPS]);
  const order = presentation && relationships ? slideOrder(presentation, relationships) : null;
  const requested = new Set(order?.flatMap(slide => slide.name ? [slide.name] : []));
  const entries = extract(bytes, name => order ? requested.has(name) : Number(SLIDE.exec(name)?.[1]) <= MAX_SLIDES);
  const slides = order ?? Object.keys(entries).map(name => ({ name, number: Number(SLIDE.exec(name)?.[1]) })).sort((a, b) => a.number - b.number);
  return slides.flatMap(({ name, number }) => {
    const doc = name && parseXml(entries[name]);
    if (!doc) return [];
    const text = Array.from(doc.getElementsByTagNameNS(DRAWING_NS, "p"), paragraph => paragraphText(paragraph, DRAWING_NS)).filter(Boolean).join("\n").slice(0, MAX_TEXT);
    return text ? [{ title: `幻灯片 ${number}`, text }] : [];
  });
}
