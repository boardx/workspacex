import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type { RootContent, PhrasingContent } from 'mdast';
import type { ReportFileSourceSnapshot } from '../../application/report-files/ports';

export interface ReportBlock { text: string; heading?: number; indent?: number; code?: boolean; tableRow?: string[]; tableStart?: boolean; url?: string }
type MarkdownNode = RootContent | PhrasingContent;
function inline(node: MarkdownNode): string {
  switch (node.type) {
    case 'break': return '\n';
    case 'html': return /^<br\s*\/?>$/i.test(node.value) ? '\n' : node.value;
    case 'image': case 'imageReference': return node.alt ?? '';
    case 'footnoteReference': return '[^' + node.identifier + ']';
    default: return 'value' in node ? node.value : 'children' in node ? node.children.map(inline).join('') : '';
  }
}

/** Preserve the saved document order. Destination URLs are printed after the body so
 * a long link cannot interrupt the canonical text of its containing paragraph. */
export function reportDocument(source: ReportFileSourceSnapshot): ReportBlock[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse([source.markdown, source.appendixMarkdown].filter(Boolean).join('\n\n'));
  const blocks: ReportBlock[] = [];
  const urls = new Set<string>();
  function collect(node: MarkdownNode) {
    if ('url' in node && (node.type === 'definition' || /^https?:\/\//i.test(node.url))) urls.add(node.url);
    if ('children' in node) node.children.forEach(collect);
  }
  let hasTitle = false;
  function visit(node: MarkdownNode, indent = 0) {
    switch (node.type) {
      case 'heading':
        if (node.depth === 1) hasTitle = true;
        blocks.push({ text: inline(node), heading: node.depth, indent }); break;
      case 'list':
        node.children.forEach((item, index) => {
          const start = blocks.length;
          item.children.forEach(child => visit(child, indent + 1));
          const first = blocks[start];
          if (first) {
            const marker = node.ordered ? String((node.start ?? 1) + index) + '.' : '•';
            first.text = marker + ' ' + (typeof item.checked === 'boolean' ? (item.checked ? '[x] ' : '[ ] ') : '') + first.text;
          }
        }); break;
      case 'blockquote': node.children.forEach(child => visit(child, indent + 1)); break;
      case 'footnoteDefinition': {
        const start = blocks.length;
        node.children.forEach(child => visit(child, indent));
        if (blocks[start]) blocks[start]!.text = '[^' + node.identifier + '] ' + blocks[start]!.text;
        break;
      }
      case 'table':
        node.children.forEach((row, index) => {
          const cells = row.children.map(inline);
          blocks.push({ text: cells.join('   |   '), tableRow: cells, tableStart: index === 0, indent });
        }); break;
      case 'code': case 'paragraph': case 'html':
        blocks.push({ text: inline(node), code: node.type === 'code', indent }); break;
    }
  }
  tree.children.forEach(node => { collect(node); visit(node); });
  if (!hasTitle && source.title) blocks.unshift({ text: source.title, heading: 1 });
  const visible = blocks.map(block => block.text).join('\n');
  for (const url of urls) if (!visible.includes(url)) blocks.push({ text: url, url });
  return blocks;
}
