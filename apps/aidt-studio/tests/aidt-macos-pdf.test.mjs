import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('A4 portrait keeps narrative headings and short paragraphs together across the page edge', {
  skip: process.platform !== 'darwin',
}, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidt-pagination-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const exporter = path.resolve(import.meta.dirname, '../../../crates/aidt-engine/native/PDFExporter.swift');
  const html = path.join(dir, 'report.html');
  const pdf = path.join(dir, 'report.pdf');
  // The printable page ends at ~1159 CSS pixels. The boundary runs through the paragraph.
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8">
    <style>body { margin: 0 } h3, p { font: 16px/28px sans-serif; margin: 8px 0 }</style>
    <div style="height:1070px">Cover</div>
    <div class="rep-narrative">
      <h3>Team</h3><p>First line<br>第二行<br>Last line</p>
    </div>`);
  execFileSync('swift', [exporter, '--in', html, '--out', pdf, '--format', 'a4-portrait'], { timeout: 60000 });
  const pages = execFileSync('swift', ['-e', `
    import PDFKit
    let pdf = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!
    for index in 0..<pdf.pageCount {
      let page = pdf.page(at: index)!
      let area = page.bounds(for: .mediaBox).insetBy(dx: 33, dy: 36)
      print(page.selection(for: area)?.string ?? "", terminator: "\\u{c}")
    }
  `, pdf], { encoding: 'utf8', timeout: 60000 }).split('\f');
  assert.match(pages[0], /Cover/);
  assert.doesNotMatch(pages[0], /Team|First line/);
  assert.match(pages[1].normalize('NFKC').replace(/\s/g, ''), /TeamFirstline第二行Lastline/);
});
