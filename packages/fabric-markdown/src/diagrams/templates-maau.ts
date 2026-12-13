/**
 * MAAU Canvas — the 20th built-in workshop template added by this repository
 * (not upstream content; see VENDOR.md for local modifications).
 *
 * ## Why a separate file instead of adding to `templates-strategy.ts`
 *
 * The three `templates-*.ts` files are vendored verbatim from upstream. Keeping MAAU
 * in its own file limits the upstream diff to a single `import './templates-maau'`
 * line in `diagrams/index.ts`, making future upstream syncs easy to diff.
 *
 * ## Why the six section names omit circled numbers
 *
 * In `lookupSectionItems`'s three-level fallback, `stripBilingualSuffix` strips only
 * trailing pure-ASCII tokens. If a section name had a leading circled number, a model
 * omitting the prefix would miss all three fallback levels and leave the section blank
 * (issue #2576). Section order is therefore expressed via spatial layout (left->right,
 * top->bottom) rather than numeric prefixes.
 *
 * ## Why the Workflow cell holds a checklist rather than a nested diagram
 *
 * The sequence diagram lives in a second fenced block (`mermaid sequenceDiagram`) in the
 * same markdown document and is rendered separately by `ChatDiagramFabric`. Because
 * `markdownToCanvas` renders one fence at a time (`blockIndex`), this cell holds sticky
 * items for automated/manual checkpoints that pair with the sequence diagram.
 */
import { registerTemplate } from './template-engine';

registerTemplate({
  key: 'maau',
  title: 'MAAU 画布 Minimum Actionable Agentic Unit',
  fields: ['MAAU 名称', '一句话总结'],
  fieldsPerRow: 2,
  // Matches the exact outer bounds of the 3x2 grid below (73..1565) — same fix as
  // issue #2575 for storyboard (using x:820 w:1520 overhung the grid by 13px on each side).
  headerRect: { x: 819, y: 105, w: 1492, h: 110 },
  // Why/Who: indigo · Execution: sky · Context/Validation: amber (PALETTE_SOFT indices).
  sectionColors: [0, 0, 4, 4, 3, 3],
  sections: [
    { name: '意图 Intent', x: 313, y: 320, w: 480, h: 300 },
    { name: '用户 User', x: 819, y: 320, w: 480, h: 300 },
    { name: '人与 Agent 分工', x: 1325, y: 320, w: 480, h: 300 },
    { name: '工作流 Workflow', x: 313, y: 680, w: 480, h: 300 },
    { name: '上下文 Context', x: 819, y: 680, w: 480, h: 300 },
    { name: '闭环验证 Validation', x: 1325, y: 680, w: 480, h: 300 },
  ],
});
