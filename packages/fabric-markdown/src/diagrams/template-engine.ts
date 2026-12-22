/**
 * Declarative workshop-canvas template engine.
 *
 * A template (PESTEL, SWOT, BMC, ...) is pure layout DATA — a TemplateSpec.
 * The engine provides the shared behavior for every template:
 *  - text syntax:   `Field: Value` lines, `## Section` headings, `- Sticky` bullets
 *  - canvas:        locked frame (title / header fields / section boxes /
 *                    decorations) + draggable fixed-size sticky notes
 *  - serialization: sticky -> section assignment is GEOMETRIC (the box that
 *                    contains the sticky's center wins; nearest box otherwise)
 *
 * Markdown fences: ```canvas with a leading `template: <key>` (or localized key)
 * line selects the spec; ```persona remains an alias for the persona template.
 */
import { registerDiagram } from './registry';
import { normalizeTemplateSectionHeading } from './template-section-headings';
import type { DiagramModel, DiagramNode } from '../model';
import { LINE, PAPER, STICKY_FILL } from '../theme';

/**
 * Named sticky-note colors selectable from the canvas color menu. 'yellow'
 * is the default (matches STICKY_FILL) and is never written to the text —
 * only a non-default pick gets a trailing `#name` tag, so untouched canvases
 * keep serializing exactly as before (no round-trip fixture churn).
 */
export const STICKY_COLORS: Record<string, string> = {
  yellow: STICKY_FILL,
  blue: '#bfdbfe',
  green: '#bbf7d0',
  pink: '#fbcfe8',
  purple: '#e9d5ff',
  gray: '#e2e8f0',
};

const STICKY_COLOR_BY_HEX = new Map(Object.entries(STICKY_COLORS).map(([name, hex]) => [hex, name]));

/**
 * Rough pixel width of `text` at `fontSize`, no canvas/DOM required (this
 * runs at spec-build time, server-side included). CJK ideographs render
 * roughly square (~1em); Latin/digits/punctuation average narrower, a bit
 * more so in bold. Good enough to size a locked, non-editable title box —
 * not a substitute for real text metrics on user-editable text.
 */
function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  const cjk = /[　-〿぀-ヿ㐀-䶿一-鿿豈-﫿＀-￯]/;
  const latinFactor = bold ? 0.62 : 0.55;
  let width = 0;
  for (const ch of text) width += cjk.test(ch) ? fontSize : fontSize * latinFactor;
  return width;
}

/** Strip a trailing ` #colorname` tag from sticky text, if present. */
function extractStickyColor(text: string): { text: string; color?: string } {
  const m = /^(.*?)\s+#(\w+)$/.exec(text);
  if (m && STICKY_COLORS[m[2]!]) {
    return { text: m[1]!.trim(), color: STICKY_COLORS[m[2]!] };
  }
  return { text };
}

export interface TemplateSection {
  /**
   * Heading used in text (`## name`) and, by default, as the box title.
   * Data lookup (`lookupSectionItems`) always matches on this — it is the
   * one identity a caller's markdown content must key against.
   */
  name: string;
  /**
   * Overrides the *printed* title-bar text without touching `name` — issue
   * #3337 (workspacex). A caller that wants a section's title bar to show
   * nothing (or different text) while its content is still looked up by the
   * real `name` sets this; unset falls back to `name` exactly as before this
   * field existed. Blanking `name` itself instead of using this field was
   * the #3337 bug: `lookupSectionItems` matches by `name`, so an emptied
   * `name` silently drops that section's stickies along with its title.
   *
   * Set to `''` (empty string) and the section gets **no title bar at all** —
   * neither the gray band nor the label node — and its stickies start at the
   * box's plain inset instead of below a band. An empty band is not "no
   * title", it is a title that looks broken (2026-09-10 user report:
   * when a field title is hidden, its header bar must also be omitted).
   */
  titleLabel?: string;
  /** Box center + size in canvas px. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Box fill override (e.g. a shaded header row); defaults to white. */
  fill?: string;
  /**
   * Per-section sticky-grid override — issue #2372 (workspacex). A caller
   * that already knows a per-section note density/columns choice (e.g. an
   * explicit drag-based layout editor) sets whichever of `w`/`h`/`perRow` it
   * has an opinion about; unset fields fall back to `TemplateSpec.sticky`
   * (or the built-in default) exactly as before this field existed —
   * templates that never set it are byte-identical to pre-#2372 output.
   */
  sticky?: Partial<{ w: number; h: number; perRow: number }>;
  /**
   * Per-section default sticky fill (any CSS color, not restricted to
   * `STICKY_COLORS`) — issue #2372. A note's own trailing `#name` text tag
   * still wins per-note (that mechanism is unchanged); this only supplies
   * the fallback when a note has no tag, so a whole section can default to
   * a caller-chosen color without hand-tagging every bullet.
   */
  stickyColor?: string;
}

export interface TemplateSpec {
  /** Identifier used in template key lines. */
  key: string;
  /** Canvas title, e.g. "SWOT Analysis". */
  title: string;
  /**
   * Footer / attribution line drawn under the lowest section box (workspacex
   * issue #2527: the template editor lets a user type a footer attribution, the
   * editor preview paints it, but the spec had no slot for it so the real
   * canvas never showed it). Empty / unset = no footer node, byte-identical
   * to pre-#2527 output.
   */
  footer?: string;
  /** Header fields (rendered inside headerRect when present). */
  fields?: string[];
  /** Header band (center + size); required when fields are present. */
  headerRect?: { x: number; y: number; w: number; h: number };
  /** How many field pairs per header row. */
  fieldsPerRow?: number;
  /**
   * Per-field boxes — workspacex 2026-09-10. When set (and non-empty), each
   * listed field is drawn as its OWN framed box at its own rect instead of
   * being packed into the single `headerRect` band, and `headerRect` /
   * `fieldsPerRow` are ignored. `fields` still lists the keys and still
   * drives serialization order, so round-tripping is unchanged.
   *
   * Why: a caller with a free drag-and-drop layout (the workspacex template
   * editor) can place its short-text fields anywhere on the grid. Merging
   * them all into one band means their bounding box IS the band — fields
   * stacked down the left edge produce one tall narrow mostly-empty box that
   * looks nothing like what the editor drew (user report, 2026-09-10:
   * left-side stacked titles looked awkward). A field the caller placed as its own
   * box should render as its own box.
   *
   * `align` / `valign` / `fontSize` are optional per-box presentation; unset
   * means left / top / the same 13px the band uses.
   */
  fieldCells?: {
    key: string;
    x: number;
    y: number;
    w: number;
    h: number;
    align?: 'left' | 'center' | 'right';
    valign?: 'top' | 'middle' | 'bottom';
    fontSize?: number;
    /** Bold the label and value (workspacex 2026-09-10). Unset = regular weight. */
    bold?: boolean;
    /**
     * Draw no label line for this field — the value gets the whole box
     * (workspacex 2026-09-10: text fields also need optional hidden titles). The key still
     * identifies the field for data lookup and serialization; only the printed
     * label is dropped. Unset = label drawn, as before this field existed.
     */
    hideLabel?: boolean;
  }[];
  sections: TemplateSection[];
  /**
   * Palette indices for the per-section title bars (PALETTE_SOFT).
   * Defaults to the section order (0, 1, 2, ...) when omitted.
   */
  sectionColors?: number[];
  /** Extra locked nodes (circles, guide lines, imagery) drawn behind boxes. */
  decorations?: DiagramNode[];
  /** Sticky grid inside each box (defaults below). */
  sticky?: { w: number; h: number; perRow: number };
  /**
   * Show an editable name right after the title, seeded from this field
   * (persona uses title with role fallback).
   */
  titleNameFields?: string[];
  /**
   * Draw the gray title bar + name inside each section box (default true).
   * Row/lane layouts (e.g. journey map) disable this and label rows via
   * decorations instead.
   */
  titleBars?: boolean;
  /**
   * Page number of this template in the printed A0 workshop PDF. When a
   * background provider is registered (see setTemplateBackgroundProvider),
   * the rendered PDF page becomes the canvas background — pixel-identical to
   * the attachment — and the engine skips drawing its own frame; sections
   * stay as invisible hit-areas for sticky assignment.
   */
  pdfPage?: number;
}

/** Supplies a pre-rendered background bitmap for a template (demo wires pdf.js here). */
export type TemplateBackgroundProvider = (
  spec: TemplateSpec,
) => { src: string; width: number; height: number } | undefined;

let backgroundProvider: TemplateBackgroundProvider | undefined;

export function setTemplateBackgroundProvider(p?: TemplateBackgroundProvider): void {
  backgroundProvider = p;
}

const DEFAULT_STICKY = { w: 136, h: 92, perRow: 3 };
const STICKY_GAP = { x: 12, y: 14 };
const EMPTY_FIELD = '——';
const INK = '#1f2937';
const INK_SOFT = '#4b5563';
/** Footer line geometry (issue #2527): width / height / gap below the lowest box. */
const FOOTER_W = 900;
const FOOTER_H = 20;
const FOOTER_GAP = 16;

const templates = new Map<string, TemplateSpec>();

export function registerTemplate(spec: TemplateSpec): void {
  templates.set(spec.key, spec);
}

export function getTemplate(key: string): TemplateSpec | undefined {
  return templates.get(key);
}

export function listTemplates(): TemplateSpec[] {
  return [...templates.values()];
}

// ---------------------------------------------------------------------------
// Text parsing (shared with the original persona syntax)
// ---------------------------------------------------------------------------

export interface ParsedTemplateText {
  templateKey?: string;
  fields: Map<string, string>;
  sections: Map<string, string[]>;
}

export function parseTemplateText(code: string, impliedKey?: string, resolveTemplate = getTemplate): ParsedTemplateText {
  const fields = new Map<string, string>();
  const sections = new Map<string, string[]>();
  let templateKey: string | undefined;
  let current: string | null = null;
  let paragraph: string[] = [];
  let repeatedSection = false;
  // Header field lines (`Key: Value`) normally appear before the first `## Section`,
  // but models occasionally emit an empty heading early. Using `sawBullet` instead of
  // `sawHeading` as the one-way switch ensures an early empty heading does not lock out
  // subsequent header fields; once the first bullet item is seen, header parsing ends
  // and later `key: value` lines belong to the active section.
  let sawBullet = false;

  const flush = (): void => {
    if (current && paragraph.length > 0) {
      const text = paragraph.join(' ');
      const items = sections.get(current)!;
      if (!repeatedSection || !items.includes(text)) items.push(text);
    }
    paragraph = [];
  };

  const lines = code.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const spec = resolveTemplate(templateKey ?? impliedKey ?? '');
    if (spec && lines[i]!.trim()) {
      const resolve = (name: string, names: string[]): string | null => {
        const matches = names.filter(candidate => normalizeSectionKey(candidate) === normalizeSectionKey(name));
        return matches.length === 1 ? matches[0]! : null;
      };
      // A public snapshot can contain long fences. Avoid copying the remaining
      // document for each line when looking ahead to the next bullet.
      let next = i + 1;
      while (next < lines.length && !lines[next]!.trim()) next++;
      const normalized = normalizeTemplateSectionHeading(
        lines[i]!, lines[next],
        name => resolve(name, spec.sections.map(section => section.name)),
        name => resolve(name, spec.fields ?? []) !== null,
      );
      if (normalized) lines.splice(i, 1, ...normalized.text.split('\n'));
    }
    const line = lines[i]!.trim();
    const heading = /^##\s*(.+)$/.exec(line);
    if (heading) {
      flush();
      current = heading[1]!.trim();
      repeatedSection = sections.has(current);
      if (!sections.has(current)) sections.set(current, []);
      continue;
    }
    if (line === '') {
      flush();
      continue;
    }
    // issue #2653: bullet lines whose text contains a colon (e.g. `- Topic: details`)
    // used to be matched by the `kv` regex first and silently swallowed into `fields`
    // instead of `sections` whenever they appeared before any colon-free bullet.
    // Checking bullets before `key: value` while inside a section fixes this cleanly.
    if (current !== null) {
      const bullet = /^[-*]\s+(.*)$/.exec(line);
      if (bullet) {
        flush();
        sawBullet = true;
        const text = bullet[1]!.trim();
        const items = sections.get(current)!;
        if (!repeatedSection || !items.includes(text)) items.push(text);
        continue;
      }
    }
    if (!sawBullet) {
      const kv = /^([^:：]+)[:：]\s*(.*)$/.exec(line);
      if (kv) {
        const key = kv[1]!.trim();
        if ((key === '模板' || key.toLowerCase() === 'template') && !templateKey) {
          templateKey = kv[2]!.trim();
        } else {
          fields.set(key, kv[2]!.trim());
        }
        continue;
      }
      if (current === null) continue;
    }
    if (current === null) continue;
    paragraph.push(line);
  }
  flush();
  // Normalize common HMW alias field names to canonical keys without affecting other templates.
  if (templateKey === 'hmw') {
    for (const [alias, canonical] of [['我们可以', '我们可以如何'], ['为谁', '为给']] as const) {
      if (!fields.has(canonical) && fields.has(alias)) fields.set(canonical, fields.get(alias)!);
    }
  }
  return { templateKey, fields, sections };
}

/**
 * Fault-tolerant section name normalization (issue #2549).
 *
 * Strips whitespace and trailing punctuation, normalizes equivalent conjunctions,
 * and converts CJK numerals so minor model wording variations do not silently drop
 * a section's items. Only used as a fallback when exact lookup misses.
 */
function normalizeSectionKey(name: string): string {
  return arabicizeCjkNumerals(
    name
      .trim()
      .replace(/[\s　]+/g, '')
      .replace(/[，,。.！!？?：:；;]+$/g, '')
      .replace(/[与及]/g, '和'),
  );
}

const CJK_DIGITS: Record<string, number> = {
  '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4,
  '五': 5, '六': 6, '七': 7, '八': 8, '九': 9,
};

/**
 * Converts CJK numerals (0..99) to Arabic digits on both sides of a comparison so
 * headings like "Phase One" vs "Phase 1" match. Deliberately limited to 0..99;
 * ambiguous multi-digit runs without a tens marker are returned verbatim.
 */
function arabicizeCjkNumerals(name: string): string {
  return name.replace(/[〇零一二三四五六七八九十]+/g, (run) => {
    const idx = run.indexOf('十');
    if (idx === -1) {
      // Without a tens character: only convert single-digit numerals; leave multi-character runs intact.
      return run.length === 1 ? String(CJK_DIGITS[run]!) : run;
    }
    const head = run.slice(0, idx);
    const tail = run.slice(idx + 1);
    if (head.length > 1 || tail.length > 1) return run;
    const tens = head === '' ? 1 : CJK_DIGITS[head];
    const ones = tail === '' ? 0 : CJK_DIGITS[tail];
    if (tens === undefined || ones === undefined) return run;
    return String(tens * 10 + ones);
  });
}

/** Part separator characters inside section names (excludes `-` so hyphenated words stay intact). */
const SECTION_PART_SEPARATOR = /[·・•∙／/｜|]/;
/** Upper bound on segment count (`4! = 24` permutations, safe from combinatorial explosion). */
const MAX_SECTION_PARTS = 4;

/** Generates concatenated permutations of section name segments (e.g. `['A','B']` -> `['AB','BA']`). */
function concatPermutations(parts: readonly string[]): string[] {
  if (parts.length === 1) return [parts[0]!];
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const rest = [...parts.slice(0, i), ...parts.slice(i + 1)];
    for (const tail of concatPermutations(rest)) out.push(parts[i]! + tail);
  }
  return out;
}

/**
 * Strips trailing pure-ASCII words from bilingual section names (issue #2576).
 *
 * When a canonical section name is bilingual (localized + English suffix) and the
 * model outputs only the localized prefix, exact and normalized lookups miss. This
 * helper strips trailing ASCII tokens while preserving pure-English names (such as
 * `WHY`/`HOW`/`WHAT`) by returning the original name if stripping would empty it.
 */
function stripBilingualSuffix(name: string): string {
  const tokens = name.trim().split(/\s+/).filter(Boolean);
  let end = tokens.length;
  while (end > 0 && /^[A-Za-z][A-Za-z-]*$/.test(tokens[end - 1]!)) end--;
  if (end === 0 || end === tokens.length) return name;
  return tokens.slice(0, end).join('');
}

/**
 * Strips a single trailing parenthetical note from a section heading (2026-09-10).
 *
 * Handles both full-width and half-width parentheses and only strips the trailing
 * group, returning the original string unchanged if stripping would yield empty text.
 */
function stripTrailingParenthetical(name: string): string {
  const stripped = name.trim().replace(/[（(][^（()）]*[）)]\s*$/, '').trim();
  return stripped === '' ? name : stripped;
}

/**
 * Resolves a canonical name in a `Map<string, T>` with exact-first lookup and
 * five progressively relaxed fallback stages:
 *   1. Exact match
 *   2. {@link normalizeSectionKey} (whitespace/punctuation/CJK numerals, #2549)
 *   3. {@link stripBilingualSuffix} (trailing English suffix, #2576)
 *   4. {@link stripTrailingParenthetical} (trailing parenthetical note, 2026-09-10)
 *   5. Reordered delimited segments (e.g. `Lane · Phase1` vs `Phase1Lane`, 2026-09-10)
 *
 * Shared by both section lookup (`lookupSectionItems`) and header field lookup
 * (`lookupFieldValue`, issue #3542). Returns `undefined` when no stage matches.
 */
function resolveTolerant<T>(entries: Map<string, T>, name: string): T | undefined {
  const exact = entries.get(name);
  if (exact !== undefined) return exact;
  const target = normalizeSectionKey(name);
  for (const [key, value] of entries) {
    if (normalizeSectionKey(key) === target) return value;
  }
  const targetCore = normalizeSectionKey(stripBilingualSuffix(name));
  if (targetCore && targetCore !== target) {
    for (const [key, value] of entries) {
      const keyCore = normalizeSectionKey(stripBilingualSuffix(key));
      if (keyCore && keyCore === targetCore) return value;
    }
  }
  // Stage 4: strip trailing parentheticals from both sides before comparing.
  const targetBare = normalizeSectionKey(stripTrailingParenthetical(name));
  for (const [key, value] of entries) {
    const keyBare = normalizeSectionKey(stripTrailingParenthetical(key));
    if (keyBare && (keyBare === target || keyBare === targetBare)) return value;
  }
  // Stage 5: segment permutation fallback (e.g. journey-map `Lane · Phase 1` written
  // as `Phase 1 Lane`). Enabled only when the canonical name contains a segment
  // separator and all segments appear with no extra or missing characters.
  const parts = name.split(SECTION_PART_SEPARATOR).map((p) => normalizeSectionKey(p)).filter(Boolean);
  if (parts.length >= 2 && parts.length <= MAX_SECTION_PARTS) {
    const arrangements = new Set(concatPermutations(parts));
    for (const [key, value] of entries) {
      if (arrangements.has(normalizeSectionKey(key))) return value;
    }
  }
  return undefined;
}

/**
 * Looks up items by canonical section name via {@link resolveTolerant},
 * falling back to an empty array when not found.
 */
export function lookupSectionItems(sections: Map<string, string[]>, name: string): string[] {
  return resolveTolerant(sections, name) ?? [];
}

/**
 * Looks up a header field value by canonical key (`spec.fields`, issue #3542),
 * reusing {@link resolveTolerant} so minor key variations do not silently fall back
 * to `EMPTY_FIELD`.
 */
export function lookupFieldValue(fields: Map<string, string>, key: string): string | undefined {
  return resolveTolerant(fields, key);
}

/** Missing editable header values, derived from the registered template's fields. */
export function missingTemplateFields(code: string, impliedKey?: string): string[] {
  const parsed = parseTemplateText(code, impliedKey);
  const spec = templates.get(impliedKey ?? parsed.templateKey ?? '');
  return (spec?.fields ?? []).filter(key => {
    const value = lookupFieldValue(parsed.fields, key)?.trim();
    return !value || value === EMPTY_FIELD;
  });
}

// ---------------------------------------------------------------------------
// Model building
// ---------------------------------------------------------------------------

/**
 * Build the canvas model for a template. `fenceKey` forces a spec (used by
 * the ```persona alias); otherwise the text's template key line decides.
 */
export function templateToModel(code: string, fenceKey?: string, explicitSpec?: TemplateSpec): DiagramModel {
  // An explicit layout must also govern heading normalization during parsing.
  const parsed = parseTemplateText(code, fenceKey, explicitSpec ? () => explicitSpec : getTemplate);
  const key = fenceKey ?? parsed.templateKey ?? '';
  const spec = explicitSpec?.key === key ? explicitSpec : templates.get(key);
  if (!spec) {
    const known = [...templates.keys()].join(', ');
    throw new Error(`未知画布模板 "${key}"（可用: ${known}）`);
  }
  return buildTemplateModel(spec, parsed);
}

function buildTemplateModel(spec: TemplateSpec, parsed: ParsedTemplateText): DiagramModel {
  const { fields, sections } = parsed;
  const nodes: DiagramNode[] = [];
  const sticky = spec.sticky ?? DEFAULT_STICKY;

  // Background mode: the printed PDF page IS the canvas — pixel-identical to
  // the attachment. The engine then draws no frame of its own; sections stay
  // as invisible hit-areas so sticky assignment keeps working.
  const bg = spec.pdfPage != null ? backgroundProvider?.(spec) : undefined;
  if (bg) {
    nodes.push({
      id: 'tpl-bg',
      label: '',
      shape: 'image',
      x: 40 + bg.width / 2,
      y: 10 + bg.height / 2,
      width: bg.width,
      height: bg.height,
      data: { role: 'background', locked: true, src: bg.src },
    });
  }

  // Decorations render first (behind boxes and stickies); skipped in
  // background mode — the printed page already contains the art.
  if (!bg) {
    for (const d of spec.decorations ?? []) {
      nodes.push({ ...d, data: { locked: true, ...(d.data ?? {}) } });
    }
  }

  // Title (+ optional editable name seeded from titleNameFields). The
  // printed background already carries the title, so skip it in bg mode.
  //
  // Width used to be a flat 380px, sized for short titles like "SWOT Analysis".
  // Longer bilingual titles (e.g. Burger Communication Model) overflow that box,
  // Textbox it wraps onto a second line instead of overflowing (issue #2605,
  // reported with a screenshot of exactly that two-line wrap). Grow the box
  // to fit the actual title instead, keeping the left edge pinned at x=60
  // (same anchor every other frame element lines up against, see the
  // "left edge lines up with the title" comment further down) and never
  // shrinking below the old 380px so short titles render unchanged.
  if (!bg) {
    const titleLabel = spec.titleNameFields ? `${spec.title} —` : spec.title;
    const titleWidth = Math.max(380, estimateTextWidth(titleLabel, 20, /* bold */ true) + 8);
    nodes.push({
      id: 'tpl-title',
      label: titleLabel,
      shape: 'text',
      x: 60 + titleWidth / 2,
      y: 24,
      width: titleWidth,
      height: 26,
      data: { role: 'title', locked: true, fontSize: 20, bold: true, color: INK, align: 'left' },
    });
  }
  if (spec.titleNameFields) {
    let name = '';
    for (const f of spec.titleNameFields) {
      name = (fields.get(f) ?? '').trim();
      if (name) break;
    }
    nodes.push({
      id: 'tpl-name',
      label: name || EMPTY_FIELD,
      shape: 'text',
      x: 60 + 380 + 120,
      y: 24,
      width: 220,
      height: 26,
      data: { role: 'templateName', fontSize: 18, bold: true, color: name ? INK_SOFT : LINE, align: 'left' },
    });
  }

  // Header fields — either as their own boxes (fieldCells) or packed into the
  // single header band (headerRect). The per-box form is checked first: a spec
  // that sets it means "these were placed individually, don't merge them".
  const fieldCells = spec.fieldCells ?? [];
  if (spec.fields && spec.fields.length > 0 && fieldCells.length > 0) {
    const cellByKey = new Map(fieldCells.map((c) => [c.key, c] as const));
    spec.fields.forEach((key, i) => {
      const cell = cellByKey.get(key);
      if (!cell) return;
      const fontSize = cell.fontSize ?? 13;
      const align = cell.align ?? 'left';
      const bold = cell.bold === true;
      const hideLabel = cell.hideLabel === true;
      // Label sits on the first line, value under it — the same stacking the
      // editor preview draws, and the only layout that survives a box narrow
      // enough to hold one short-text field (the band's side-by-side
      // `Label: Value` needs ~250px of width that a single grid cell may not have).
      const labelH = Math.min(20, Math.max(12, fontSize + 5));
      const inset = 10;
      const innerW = Math.max(20, cell.w - 2 * inset);
      const top = cell.y - cell.h / 2;
      if (!bg) nodes.push({
        id: `tpl-fbox-${i}`,
        label: '',
        shape: 'rect',
        x: cell.x,
        y: cell.y,
        width: cell.w,
        height: cell.h,
        data: { role: 'headerBox', locked: true, color: '#ffffff', stroke: INK },
      });
      if (!bg && !hideLabel) nodes.push({
        id: `tpl-flabel-${i}`,
        label: key,
        shape: 'text',
        x: cell.x,
        y: top + inset + labelH / 2,
        width: innerW,
        height: labelH,
        data: { role: 'fieldLabel', locked: true, fontSize, bold: true, color: INK, align },
      });
      // The value gets whatever is left under the label; `valign` decides
      // where inside that leftover space it sits. With the label hidden the
      // value owns the whole box instead of starting below a line that is
      // not drawn — an empty gap where a label would be is the same "looks
      // broken" shape the blank title bar had (#3337 follow-up).
      const valueTop = hideLabel ? top + inset : top + inset + labelH + 4;
      const valueH = Math.max(16, cell.h - (valueTop - top) - inset);
      const value = lookupFieldValue(fields, key) || EMPTY_FIELD;
      const valign = cell.valign ?? 'top';
      const lineH = Math.max(16, fontSize + 5);
      const cy = valign === 'middle' ? valueTop + valueH / 2
        : valign === 'bottom' ? valueTop + valueH - lineH / 2
          : valueTop + lineH / 2;
      nodes.push({
        id: `tpl-field-${i}`,
        label: value,
        shape: 'text',
        x: cell.x,
        y: cy,
        width: innerW,
        height: valign === 'top' ? lineH : valueH,
        data: {
          role: 'field',
          key,
          fontSize,
          bold,
          color: value === EMPTY_FIELD ? LINE : INK_SOFT,
          align,
          wrap: 'grapheme',
          fitHeight: valign === 'top' ? lineH : valueH,
        },
      });
    });
  } else if (spec.fields && spec.fields.length > 0 && spec.headerRect) {
    const hr = spec.headerRect;
    if (!bg) nodes.push({
      id: 'tpl-header',
      label: '',
      shape: 'rect',
      x: hr.x,
      y: hr.y,
      width: hr.w,
      height: hr.h,
      data: { role: 'headerBox', locked: true, color: '#ffffff', stroke: INK },
    });
    const perRow = spec.fieldsPerRow ?? Math.min(5, spec.fields.length);
    const rows = Math.ceil(spec.fields.length / perRow);
    const cellW = hr.w / perRow;
    const rowPitch = hr.h / (rows + 1);
    // Every header cell is `cellW` wide; the label box and the value box
    // must both fit INSIDE it. The classic proportions (label 96 + gap 6 +
    // value 150, 24px left inset) are kept whenever the cell is wide enough
    // (the hand-tuned built-in specs: persona 1440/5 = 288 → value 150
    // exactly as before). Narrower cells (org templates whose header wraps
    // into 6 fields per row, ~253px each) shrink the VALUE box so it ends
    // before the next cell's label starts instead of running underneath it —
    // the symptom where one field's value overlaps the adjacent field's label.
    const CELL_INSET_L = 24;
    const CELL_INSET_R = 12;
    const LABEL_GAP = 6;
    const LABEL_W = Math.min(96, Math.max(48, Math.floor(cellW * 0.4)));
    const VALUE_W = Math.max(40, Math.min(150, cellW - CELL_INSET_L - LABEL_W - LABEL_GAP - CELL_INSET_R));
    // A value wraps per grapheme (CJK has no spaces to break on) into its
    // box; the renderer then shrinks the font until the wrapped lines fit
    // the row pitch, so a long value can never spill over the row below.
    const VALUE_FIT_H = Math.max(16, rowPitch - 6);
    spec.fields.forEach((key, i) => {
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const cellLeft = hr.x - hr.w / 2 + CELL_INSET_L + col * cellW;
      const cy = hr.y - hr.h / 2 + rowPitch * (row + 1);
      // #2550: labels were left-aligned inside a fixed-width box, so a short
      // label (short field names) left a big ragged gap before the value —
      // the box was hand-tuned for the longest label. Right-aligning hugs every
      // label against the same LABEL_GAP, so
      // the label→value gap is visually constant and tight regardless of
      // label length, and every value column still lines up (geometry is
      // otherwise unchanged: box width/position, VALUE_W, all identical).
      if (!bg) nodes.push({
        id: `tpl-flabel-${i}`,
        label: `${key}:`,
        shape: 'text',
        x: cellLeft + LABEL_W / 2,
        y: cy,
        width: LABEL_W,
        height: 20,
        data: { role: 'fieldLabel', locked: true, fontSize: 13, bold: true, color: INK, align: 'right' },
      });
      const value = lookupFieldValue(fields, key) || EMPTY_FIELD;
      nodes.push({
        id: `tpl-field-${i}`,
        label: value,
        shape: 'text',
        x: cellLeft + LABEL_W + LABEL_GAP + VALUE_W / 2,
        y: cy,
        width: VALUE_W,
        height: VALUE_FIT_H,
        data: {
          role: 'field',
          key,
          fontSize: 13,
          color: value === EMPTY_FIELD ? LINE : INK_SOFT,
          align: 'left',
          wrap: 'grapheme',
          fitHeight: VALUE_FIT_H,
        },
      });
    });
  }

  // Section boxes + stickies.
  const titleBars = spec.titleBars !== false;
  spec.sections.forEach((sec, i) => {
    // Paint order matters: box → title bar → title TEXT → stickies. The name
    // must be its own node ON TOP of the bar — as the box's built-in label it
    // would be covered by the separately-drawn bar rect.
    nodes.push({
      id: `tpl-section-${i}`,
      label: '',
      shape: 'rect',
      x: sec.x,
      y: sec.y,
      width: sec.w,
      height: sec.h,
      data: {
        role: 'section',
        name: sec.name,
        locked: true,
        // Background mode: invisible hit-area (the printed page draws the box).
        color: bg ? 'transparent' : (sec.fill ?? PAPER),
        stroke: bg ? 'transparent' : INK,
      },
    });
    // An explicitly blank `titleLabel` means "this section shows no title at
    // all" — issue #3337 follow-up (2026-09-10 user report: hidden field titles
    // must not render an empty header band). Drawing the gray band
    // with empty text left a header-shaped strip on every hidden-title box,
    // which reads as a title that failed to render rather than as no title.
    // Unset `titleLabel` still falls back to `name` and draws the bar as before.
    const showTitleBar = titleBars && !bg && (sec.titleLabel ?? sec.name) !== '';
    if (showTitleBar) {
      // Section title bar: printed workshop templates are black/white/gray,
      // so the band is a uniform light gray regardless of spec.sectionColors
      // (kept in the interface for compatibility, deliberately unused).
      nodes.push({
        id: `tpl-secbar-${i}`,
        label: '',
        shape: 'rect',
        x: sec.x,
        y: sec.y - sec.h / 2 + 16,
        width: sec.w - 3,
        height: 30,
        data: {
          role: 'sectionBar',
          locked: true,
          color: '#e2e8f0',
          stroke: 'transparent',
        },
      });
      nodes.push({
        id: `tpl-seclabel-${i}`,
        label: sec.titleLabel ?? sec.name,
        shape: 'text',
        x: sec.x,
        y: sec.y - sec.h / 2 + 16,
        width: sec.w - 24,
        height: 20,
        data: { role: 'sectionLabel', locked: true, fontSize: 14, bold: true, color: INK },
      });
    }
    const items = lookupSectionItems(sections, sec.name);
    // #2372: a section's own `sticky` (if set) overrides the spec-wide
    // default field-by-field — unset fields still fall back to `sticky`.
    const sectionSticky = { ...sticky, ...sec.sticky };
    const perRow = Math.max(1, Math.min(sectionSticky.perRow, Math.floor((sec.w - 28) / (sectionSticky.w + STICKY_GAP.x))));
    // No bar drawn ⇒ no band to clear: the stickies start at the box's own
    // inset, so a hidden-title section is not left with a blank strip on top.
    const stickyTop = sec.y - sec.h / 2 + (showTitleBar ? 44 : 14);
    items.forEach((rawText, j) => {
      const col = j % perRow;
      const row = Math.floor(j / perRow);
      // Default uniform yellow (the B/W/G look), or the section's own
      // `stickyColor` when set (#2372); a user can still override per-note
      // via the canvas color menu, encoded as a trailing `#name` text tag —
      // that per-note tag wins over both defaults.
      const { text, color } = extractStickyColor(rawText);
      nodes.push({
        id: `tpl-sticky-${i}-${j}`,
        label: text,
        shape: 'sticky',
        x: sec.x - sec.w / 2 + 14 + sectionSticky.w / 2 + col * (sectionSticky.w + STICKY_GAP.x),
        y: stickyTop + sectionSticky.h / 2 + row * (sectionSticky.h + STICKY_GAP.y),
        width: sectionSticky.w,
        height: sectionSticky.h,
        data: { role: 'sticky', ...((color ?? sec.stickyColor) ? { color: color ?? sec.stickyColor } : {}) },
      });
    });
  });

  // Footer / attribution line (issue #2527). Anchored under the lowest box
  // (or the header band when there are no sections) so it never overlaps
  // content whatever the layout; left edge lines up with the title (x=60).
  // Skipped in bg mode like the title: the printed page carries its own.
  const footer = (spec.footer ?? '').trim();
  if (footer && !bg) {
    const bottoms = spec.sections.map((s) => s.y + s.h / 2);
    if (spec.headerRect) bottoms.push(spec.headerRect.y + spec.headerRect.h / 2);
    for (const c of fieldCells) bottoms.push(c.y + c.h / 2);
    const contentBottom = bottoms.length > 0 ? Math.max(...bottoms) : 60;
    nodes.push({
      id: 'tpl-footer',
      label: footer,
      shape: 'text',
      x: 60 + FOOTER_W / 2,
      y: contentBottom + FOOTER_GAP + FOOTER_H / 2,
      width: FOOTER_W,
      height: FOOTER_H,
      data: { role: 'footer', locked: true, fontSize: 12, color: INK_SOFT, align: 'left' },
    });
  }

  return {
    kind: 'template',
    direction: 'TB',
    nodes,
    edges: [],
    meta: { templateKey: spec.key, title: spec.title },
  };
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

export function serializeTemplate(model: DiagramModel, explicitSpec?: TemplateSpec): string {
  const key = String(model.meta?.templateKey ?? '');
  const spec = explicitSpec?.key === key ? explicitSpec : templates.get(key);
  const lines: string[] = [];
  // ```persona fences imply their template; ```canvas blocks carry the key.
  if (key && key !== 'persona') lines.push(`模板: ${key}`);

  const fieldNodes = model.nodes.filter((n) => n.data?.role === 'field');
  // Editable title name → dedicated field (skip when it still equals its
  // fallback source so untouched canvases round-trip cleanly).
  if (spec?.titleNameFields && spec.titleNameFields.length > 0) {
    const nameNode = model.nodes.find((n) => n.data?.role === 'templateName');
    const name = (nameNode?.label ?? '').trim();
    const fallbacks = spec.titleNameFields
      .slice(1)
      .map((f) => (fieldNodes.find((n) => n.data?.key === f)?.label ?? '').trim());
    if (name && name !== EMPTY_FIELD && !fallbacks.includes(name)) {
      lines.push(`${spec.titleNameFields[0]}: ${name}`);
    }
  }

  const fieldOrder = spec?.fields ?? fieldNodes.map((n) => String(n.data?.key ?? ''));
  for (const key2 of fieldOrder) {
    const node = fieldNodes.find((n) => n.data?.key === key2);
    const value = (node?.label ?? '').trim();
    if (value && value !== EMPTY_FIELD) lines.push(`${key2}: ${value}`);
  }

  const boxes = model.nodes.filter((n) => n.data?.role === 'section');
  const stickies = model.nodes.filter((n) => n.data?.role === 'sticky');
  const grouped = new Map<string, DiagramNode[]>();
  for (const b of boxes) grouped.set(String(b.data?.name ?? b.label), []);
  for (const s of stickies) {
    let target = boxes.find(
      (b) => Math.abs(s.x - b.x) <= b.width / 2 && Math.abs(s.y - b.y) <= b.height / 2,
    );
    if (!target) {
      let best = Infinity;
      for (const b of boxes) {
        const d = (s.x - b.x) ** 2 + (s.y - b.y) ** 2;
        if (d < best) {
          best = d;
          target = b;
        }
      }
    }
    if (target) grouped.get(String(target.data?.name ?? target.label))!.push(s);
  }

  const order = spec ? spec.sections.map((s) => s.name) : [...grouped.keys()];
  for (const b of boxes) {
    const name = String(b.data?.name ?? b.label);
    if (!order.includes(name)) order.push(name);
  }
  for (const name of order) {
    const items = grouped.get(name);
    if (!items || items.length === 0) continue;
    items.sort((a, b) => (Math.abs(a.y - b.y) > 24 ? a.y - b.y : a.x - b.x));
    lines.push('');
    lines.push(`## ${name}`);
    // A sticky with no per-note `#name` tag renders at its SECTION's default
    // color (`sec.stickyColor ?? STICKY_FILL` — see the `color ?? sec.stickyColor`
    // assignment above). Only tag it back out when it differs from that
    // section's own default, not just from the global yellow — otherwise a
    // section whose default is e.g. pink (#2575) would round-trip every
    // untouched note with a spurious ` #pink` tag.
    const sec = spec?.sections.find((sc) => sc.name === name);
    const sectionDefaultHex = sec?.stickyColor ?? STICKY_FILL;
    for (const s of items) {
      const text = s.label.replace(/\s*\n\s*/g, ' ').trim();
      const colorHex = String(s.data?.color ?? '');
      const colorName = STICKY_COLOR_BY_HEX.get(colorHex);
      const tag = colorName && colorHex !== sectionDefaultHex ? ` #${colorName}` : '';
      lines.push(`- ${text}${tag}`);
    }
  }
  return lines.join('\n').replace(/^\n/, '');
}

registerDiagram({
  kind: 'template',
  detects: [],
  parse: () => {
    throw new Error('canvas templates are parsed from text, not mermaid');
  },
  serialize: serializeTemplate,
});
