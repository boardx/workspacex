/**
 * Pure Node entrypoint: registers the 19 Workshop Template A0 specs plus the repository's
 * `maau` template (20 `TemplateSpec` entries total) without touching `fabric` or `mermaid`.
 *
 * Why a separate entrypoint instead of importing `../index`:
 *   `src/index.ts` imports `./diagrams` (pulling in all diagram plugins) and transitively
 *   reaches `canvas-io` -> `fabric`, while mermaid parsing relies on browser `getBBox`.
 *   Backend template-registry contract tests (F100) run in Node and only need the set of
 *   registered keys; using this entrypoint avoids jsdom and fabric loading.
 *
 * Note: No key literals are declared here. The single source of truth for keys is the
 * `registerTemplate({ key: ... })` calls in the modules imported below. `displayName` is
 * also defined at the presentation layer in `BUILTIN_CANVAS_TEMPLATES`
 * (`packages/contracts/src/canvas.ts`, O-09 / ADR-100).
 */
import './diagrams/persona';
import './diagrams/templates-strategy';
import './diagrams/templates-user';
import './diagrams/templates-story';
import './diagrams/templates-maau';
import { listTemplates, type TemplateSpec } from './diagrams/template-engine';

// Capture the bundled layouts before any editor registers organization overrides.
const builtins = new Map(listTemplates().map(spec => [spec.key, spec]));
export function getBuiltinTemplate(key: string): TemplateSpec | undefined {
  return builtins.get(key);
}

export {
  getTemplate,
  listTemplates,
  registerTemplate,
  /** Converts a template fence (`<key>`) into a DiagramModel. Pure function, no browser required (R10). */
  templateToModel,
  parseTemplateText,
  missingTemplateFields,
  serializeTemplate,
  /** Fault-tolerant section heading lookup (issue #2549); see template-engine.ts for details. */
  lookupSectionItems,
} from './diagrams/template-engine';
export type { TemplateSpec, TemplateSection, ParsedTemplateText } from './diagrams/template-engine';

export { normalizeTemplateSectionHeading } from './diagrams/template-section-headings';
