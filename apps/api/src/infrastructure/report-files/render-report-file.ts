import { readFile } from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import JSZip from 'jszip';
import { PDFDocument, type PDFFont } from 'pdf-lib';
import type { FileRequest } from '../../application/report-files/job-ports';
import type { ReportFileSourceSnapshot } from '../../application/report-files/ports';
import { pdfPresentationText } from './pdf-presentation-text';
import { reportDocument, type ReportBlock } from './report-document';

const faces = [
  '../../../../skill-sandbox/analysis/AnalysisSans.ttf',
  '../../../assets/report-fonts/NotoSans-Regular.ttf',
  '../../../assets/report-fonts/NotoSansSymbols2-Regular.ttf',
  '../../../assets/report-fonts/ReportCjkSupplement.ttf',
  '../../../assets/report-fonts/ReportEmoji.ttf',
];
const fontData = new Map<string, Promise<{ bytes: Buffer; supported: Set<number> }>>();
async function loadFace(path: string) {
  if (!fontData.has(path)) {
    const pending = readFile(new URL(path, import.meta.url)).then(bytes => ({
      bytes, supported: new Set(fontkit.create(bytes).characterSet),
    }));
    fontData.set(path, pending);
    pending.catch(() => fontData.delete(path));
  }
  return fontData.get(path)!;
}

async function renderPdf(blocks: ReportBlock[]) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.registerFontkit(fontkit);
  const layout = blocks.map(block => ({
    ...block,
    text: pdfPresentationText(block.text).replace(/\r\n?/g, '\n').replaceAll('\t', '    '),
  }));
  const characters = new Set<number>();
  for (const block of layout) {
    for (const char of block.text) if (char !== '\n') characters.add(char.codePointAt(0)!);
  }
  const fonts = new Map<number, PDFFont>();
  for (const [index, path] of faces.entries()) {
    if (!characters.size) break;
    const { supported, bytes } = await loadFace(path);
    const selected = Array.from(characters).filter(char => supported.has(char));
    if (!selected.length) continue;
    // fontkit's TrueType subsetter loses visible CJK outlines on Quartz even
    // when the subset's ToUnicode map still passes text extraction.
    const font = await pdf.embedFont(bytes, { subset: false, customName: 'ReportFace' + index });
    for (const char of selected) { fonts.set(char, font); characters.delete(char); }
  }
  let page = pdf.addPage([595, 842]);
  let y = 786;
  for (const block of layout) {
    const size = block.heading === 1 ? 23 : block.heading ? 16 : 11;
    const left = 48 + Math.min(block.indent ?? 0, 6) * 14;
    let x = left;
    const lineHeight = size * 1.48;
    let run = '', font: PDFFont | undefined, runStart = x;
    function flush() {
      if (run && font) page.drawText(run, { font, size, x: runStart, y });
      run = '';
    }
    function nextLine() {
      flush();
      y -= lineHeight;
      x = left;
      runStart = left;
    }
    for (const char of block.text) {
      if (char === '\n') { nextLine(); continue; }
      const next = fonts.get(char.codePointAt(0)!);
      if (!next) throw new Error('Unsupported report glyph U+' + char.codePointAt(0)!.toString(16));
      const width = next.widthOfTextAtSize(char, size);
      if (x + width > 547 && x > left) nextLine();
      if (y - size < 42) { page = pdf.addPage([595, 842]); y = 786; }
      if (next !== font || !run) { flush(); runStart = x; font = next; }
      run += char;
      x += width;
    }
    nextLine();
    y -= block.heading ? 8 : 5;
  }
  return pdf.save();
}

const xml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
async function renderDocx(blocks: ReportBlock[]) {
  const zip = new JSZip();
  // ZIP's DOS timestamp carries no time-zone. JSZip writes it from UTC fields.
  const options = { date: new Date('2000-01-01T00:00:00Z'), createFolders: false };
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const rels = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const types = 'http://schemas.openxmlformats.org/package/2006/content-types';
  zip.file('[Content_Types].xml', declaration + '<Types xmlns="' + types + '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>', options);
  zip.file('_rels/.rels', declaration + '<Relationships xmlns="' + rels + '"><Relationship Id="doc" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>', options);
  const externalUrls: string[] = [];
  const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  function paragraph(block: ReportBlock) {
    const outline = block.heading ? '<w:outlineLvl w:val="' + (block.heading - 1) + '"/>' : '';
    const indent = '<w:ind w:left="' + Math.min(block.indent ?? 0, 6) * 230 + '"/>';
    const style = block.heading ? '<w:b/><w:sz w:val="' + (block.heading === 1 ? '44' : '32') + '"/>' : '';
    const fonts = block.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>' : '';
    const text = block.text.split(/(\r\n?|\n|\t)/).map(part => {
      if (part === '\t') return '<w:tab/>';
      if (/^[\r\n]/.test(part)) return '<w:br/>';
      return '<w:t xml:space="preserve">' + xml(part) + '</w:t>';
    }).join('');
    let run = '<w:r><w:rPr>' + fonts + style + '</w:rPr>' + text + '</w:r>';
    if (block.url && /^https?:\/\//i.test(block.url)) {
      const id = externalUrls.push(block.url);
      run = '<w:hyperlink r:id="link' + id + '">' + run + '</w:hyperlink>';
    }
    return '<w:p><w:pPr><w:spacing w:after="120"/>' + indent + outline + '</w:pPr>' + run + '</w:p>';
  }
  const paragraphs: string[] = [];
  for (const [index, block] of blocks.entries()) {
    if (!block.tableRow) { paragraphs.push(paragraph(block)); continue; }
    if (block.tableStart) {
      const columns = block.tableRow.map(() => '<w:gridCol/>').join('');
      paragraphs.push('<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>' + columns + '</w:tblGrid>');
    }
    const cells = block.tableRow.map(text => '<w:tc>' + paragraph({ text }) + '</w:tc>');
    paragraphs.push('<w:tr>' + cells.join('') + '</w:tr>');
    if (!blocks[index + 1]?.tableRow || blocks[index + 1]?.tableStart) paragraphs.push('</w:tbl>');
  }
  if (externalUrls.length) {
    const links = externalUrls.map((url, index) => '<Relationship Id="link' + (index + 1) + '" Type="' + relationships + '/hyperlink" TargetMode="External" Target="' + xml(url).replaceAll('"', '&quot;') + '"/>');
    zip.file('word/_rels/document.xml.rels', declaration + '<Relationships xmlns="' + rels + '">' + links.join('') + '</Relationships>', options);
  }
  zip.file('word/document.xml', declaration + '<w:document xmlns:w="' + word + '" xmlns:r="' + relationships + '"><w:body>' + paragraphs.join('') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000"/></w:sectPr></w:body></w:document>', options);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function renderReportFile(format: FileRequest['format'], snapshot: ReportFileSourceSnapshot): Promise<Uint8Array> {
  const blocks = reportDocument(snapshot);
  return format === 'pdf' ? renderPdf(blocks) : renderDocx(blocks);
}
