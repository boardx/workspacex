import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type { RootContent, PhrasingContent } from 'mdast';
import type { ReportFileSourceSnapshot } from '../../application/report-files/ports';

export interface ReportBlock { text: string; citations?: { start: number; end: number }[]; heading?: number; indent?: number; code?: boolean; tableRow?: string[]; tableStart?: boolean; url?: string }
type MarkdownNode = RootContent | PhrasingContent;

function prepend(block: ReportBlock, prefix: string) {
  block.text = prefix + block.text;
  for (const span of block.citations ?? []) { span.start += prefix.length; span.end += prefix.length; }
}

/** Preserve the saved document order. Destination URLs are printed after the body so
 * a long link cannot interrupt the canonical text of its containing paragraph. */
export function reportDocument(source: ReportFileSourceSnapshot, format: 'pdf' | 'docx'): ReportBlock[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse([source.markdown, source.appendixMarkdown].filter(Boolean).join('\n\n'));
  const blocks: ReportBlock[] = [];
  const urls = new Set<string>();
  const numericLabel = (id: string) => format === 'pdf' && source.kind === 'research' && /^\d+$/.test(id);
  // Only the Markdown parser can distinguish a real reference from literal
  // code or escaped text. Record spans before the PDF applies glyph substitutions.
  function append(block: ReportBlock, node: MarkdownNode) {
    switch (node.type) {
      case 'break': block.text += '\n'; break;
      case 'html': block.text += /^<br\s*\/?>$/i.test(node.value) ? '\n' : node.value; break;
      case 'image': case 'imageReference': block.text += node.alt ?? ''; break;
      case 'footnoteReference': {
        if (!numericLabel(node.identifier)) { block.text += '[^' + node.identifier + ']'; break; }
        const start = block.text.length;
        block.text += '[' + node.identifier + ']';
        (block.citations ??= []).push({ start, end: block.text.length });
        break;
      }
      default:
        if ('value' in node) block.text += node.value;
        else if ('children' in node) node.children.forEach(child => append(block, child));
    }
  }
  function collect(node: MarkdownNode) {
    if ('url' in node && (node.type === 'definition' || /^https?:\/\//i.test(node.url))) urls.add(node.url);
    if ('children' in node) node.children.forEach(collect);
  }
  let hasTitle = false;
  function visit(node: MarkdownNode, indent = 0) {
    switch (node.type) {
      case 'heading': case 'code': case 'paragraph': case 'html': {
        const block: ReportBlock = { text: '', indent };
        if (node.type === 'heading') { block.heading = node.depth; if (node.depth === 1) hasTitle = true; }
        if (node.type === 'code') block.code = true;
        append(block, node);
        blocks.push(block); break;
      }
      case 'list':
        node.children.forEach((item, index) => {
          const start = blocks.length;
          item.children.forEach(child => visit(child, indent + 1));
          const first = blocks[start];
          if (first) {
            const marker = node.ordered ? String((node.start ?? 1) + index) + '.' : '•';
            prepend(first, marker + ' ' + (typeof item.checked === 'boolean' ? (item.checked ? '[x] ' : '[ ] ') : ''));
          }
        }); break;
      case 'blockquote': node.children.forEach(child => visit(child, indent + 1)); break;
      case 'footnoteDefinition': {
        const start = blocks.length;
        node.children.forEach(child => visit(child, indent));
        if (blocks[start]) prepend(blocks[start], (numericLabel(node.identifier) ? '[' : '[^') + node.identifier + '] ');
        break;
      }
      case 'table':
        node.children.forEach((row, index) => {
          const block: ReportBlock = { text: '', tableStart: index === 0, indent };
          block.tableRow = row.children.map((cell, column) => {
            if (column) block.text += '   |   ';
            const start = block.text.length;
            append(block, cell);
            return block.text.slice(start);
          });
          blocks.push(block);
        }); break;
    }
  }
  tree.children.forEach(node => { collect(node); visit(node); });
  if (!hasTitle && source.title) blocks.unshift({ text: source.title, heading: 1 });
  const visible = blocks.map(block => block.text).join('\n');
  for (const url of urls) if (!visible.includes(url)) blocks.push({ text: url, url });
  return blocks;
}
