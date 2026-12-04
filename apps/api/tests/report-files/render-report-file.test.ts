import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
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
