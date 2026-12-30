import { expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { ReportGeneratedFileValidator } from '../../src/infrastructure/report-files/file-validator';
import { docxParagraphText } from '../../src/infrastructure/report-files/docx-paragraph-text';
import { renderReportFile } from '../../src/infrastructure/report-files/render-report-file';
import { AnydocAttachmentToMarkdown } from '../../src/infrastructure/chat/anydoc-attachment-to-markdown';

const snapshot = {
  kind: 'research' as const, id: 'saved', reportVersion: 4, projectId: null,
  reportHash: 'd'.repeat(64), bindingKey: 'binding', notices: ['Private system notice'],
  title: '工作台标题',
  markdown: [
    '# 中日韩研究 “反馈”—用例1️⃣⚽️🚀', '## 核心观察',
    '原始反馈保留汉字赣、日语かな和韩语한글。此处引用[预算](https://example.org/proof?a=1&b=2)用于核对。[^a]',
    '- 初次采购', '- 复购', '| 指标 | 对比 |', '| --- | --- |', '| 客户 | 新增 |',
    '```txt\na < b && b > c\n```', '[^a]: 访谈附件与持久化的授权记录。',
  ].join('\n\n').replace('| 对比 |\n\n| --- | --- |\n\n| 客户', '| 对比 |\n| --- | --- |\n| 客户'),
  appendixMarkdown: '## 已授权来源\n\n第 4 版的引用和全部出处记录必须保留。',
};

it.each(['pdf', 'docx'] as const)('exports deterministic %s with extractable CJK, literal code and authorized references', async format => {
  const bytes = await renderReportFile(format, snapshot);
  expect(Buffer.from(await renderReportFile(format, snapshot)).equals(Buffer.from(bytes))).toBe(true);
  let extracted: string;
  if (format === 'pdf') {
    const result = await new AnydocAttachmentToMarkdown().convert(bytes, 'pdf');
    expect(result.ok).toBe(true);
    extracted = result.ok ? result.markdown : '';
    expect(extracted.replace(/\s/g, '')).toContain('1\u20E3⚽🚀');
  } else {
    const document = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string');
    expect(document).toContain('<w:tbl>');
    expect(document).toContain('<w:hyperlink');
    extracted = docxParagraphText(document);
  }
  expect(extracted.replace(/\s/g, '')).toContain('汉字赣、日语かな和韩语한글');
  expect(extracted.replace(/\s/g, '')).toContain('a<b&&b>c');
  expect(extracted).not.toContain(snapshot.title);
  expect(extracted).not.toContain(snapshot.notices[0]);
  await new ReportGeneratedFileValidator().validate(format, bytes, snapshot);
}, 30_000);

it('paginates an unbroken title and prints the stored title for heading-less sources', async () => {
  const source = { ...snapshot, title: '保存标题'.repeat(200), markdown: '完整保留正文段落，不丢失最后一行。' };
  const bytes = await renderReportFile('pdf', source);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  await new ReportGeneratedFileValidator().validate('pdf', bytes, source);
}, 30_000);

it('prints real numeric research citations as raised, intact labels without rewriting code', async () => {
  const source = { ...snapshot, markdown: [
    '# 研究报告', '研'.repeat(44) + '据[^1][^10]。', '执行摘要应保留原文及引用编号[^1][^10]。研究范围与方法不变。',
    '- **加粗引用[^1]** 和代码 `[^10]` 应区分，pass^k 保持不变。',
    '| 方法 | 证据 |\n| --- | --- |\n| 复核 | 数据[^10] |',
    '~~~txt\n原始标记 [^1]\n~~~',
    '[^1]: [来源甲](<https://example.org/one>)', '[^10]: [来源乙](<https://example.org/ten>)',
  ].join('\n\n') };
  // Inspect the actual drawing operations as well as the extracted page text.
  // At this width, the last CJK glyph fits alone but its citations do not.
  const draw = vi.spyOn(PDFPage.prototype, 'drawText');
  let bytes: Uint8Array;
  try {
    bytes = await renderReportFile('pdf', source);
    const index = draw.mock.calls.findIndex(([text]) => text === '据');
    expect(index).toBeGreaterThan(0);
    const calls = draw.mock.calls.slice(index, index + 3);
    expect(calls.map(([text]) => text)).toEqual(['据', '[1]', '[10]']);
    const body = calls[0]![1]!, first = calls[1]![1]!, second = calls[2]![1]!;
    expect(first.size).toBeLessThan(body.size!);
    expect(first.y).toBeGreaterThan(body.y!);
    expect(second.y).toBe(first.y);
    expect(second.x).toBeGreaterThan(first.x!);
  } finally { draw.mockRestore(); }
  const extracted = await new AnydocAttachmentToMarkdown().convert(bytes, 'pdf');
  const text = extracted.ok ? extracted.markdown.replace(/\s/g, '') : '';
  expect(text).toContain('引用编号[1][10]。研究范围');
  expect(text).toContain('加粗引用[1]和代码[^10]');
  expect(text).toContain('pass^k');
  expect(text).toContain('数据[10]');
  expect(text).toContain('原始标记[^1]');
  expect(text).toContain('[1]来源甲');
  expect(text).toContain('[10]来源乙');
  await new ReportGeneratedFileValidator().validate('pdf', bytes, source);
}, 30_000);
