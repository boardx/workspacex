import type { InterviewRecord, PersonaCandidate, StepState, Workshop } from './types';
import { t } from './i18n';

export function personaPhoto(step: StepState, candidate: PersonaCandidate): string {
  if (candidate.photoDataUrl) return candidate.photoDataUrl;
  // Older local engines copy the last generated portrait into personaPhoto
  // even if it belongs to a different candidate. Preserve legacy single photos.
  const legacy = step.personaPhoto;
  return candidate.id === step.activePersonaId && legacy &&
    !step.personaCandidates?.some((other) => other.photoDataUrl === legacy) ? legacy : '';
}

function sameCandidates(source: Workshop, result: Workshop, exceptPhotoId?: string) {
  const personas = source.steps[2].personaCandidates ?? [];
  const next = result?.steps?.[2]?.personaCandidates;
  return result?.id === source.id && Array.isArray(next) && next.length === personas.length &&
    Array.isArray(result.artifacts?.drafts) && Array.isArray(result.artifacts.saved) &&
    personas.every((p, i) => p.id === next[i]?.id &&
      (p.id === exceptPhotoId || personaPhoto(source.steps[2], p) === personaPhoto(result.steps[2], next[i])));
}

export function validatePortrait(source: Workshop, result: Workshop, id: string) {
  const photo = result?.steps?.[2]?.personaCandidates?.find?.((p) => p?.id === id)?.photoDataUrl;
  if (!sameCandidates(source, result, id) || typeof photo !== 'string' ||
      !/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/]+={0,2}$/i.test(photo)) {
    throw new Error(t('未收到对应的肖像图片，请重试。', 'No matching portrait image was returned. Please retry.'));
  }
}

function sameCard(expected: string, saved: string, count: number): boolean {
  if (saved === expected) return true;
  // Group saves sanitize HTML (including inline styles and data-empty).
  // Compare the actual per-person fields and photos in inert templates.
  function articles(html: string) {
    const template = document.createElement('template');
    template.innerHTML = html;
    return template.content.querySelectorAll('article');
  }
  const before = articles(expected);
  const after = articles(saved);
  return before.length === count && after.length === count && Array.from(before).every((article, i) => {
    const other = after[i];
    const fields = article.querySelectorAll('[data-field]');
    const savedFields = other.querySelectorAll('[data-field]');
    const photo = '.persona-portrait-box img';
    return article.id === other.id && article.textContent === other.textContent &&
      article.querySelector(photo)?.getAttribute('src') === other.querySelector(photo)?.getAttribute('src') &&
      fields.length > 0 && fields.length === savedFields.length && Array.from(fields).every((field, j) =>
        field.getAttribute('data-field') === savedFields[j].getAttribute('data-field') &&
        field.textContent === savedFields[j].textContent);
  });
}

export function validatePersonaSync(source: Workshop, result: Workshop) {
  const saved = result?.artifacts?.saved?.[3];
  const expected = source.artifacts.saved[3];
  if (!sameCandidates(source, result) || typeof saved !== 'string' || !saved.trim() || !expected ||
      !sameCard(expected, saved, source.steps[2].personaCandidates?.length ?? 0)) {
    throw new Error(t('未收到最新的用户画像卡。', 'The latest persona card was not returned.'));
  }
}

// Apply only to the read-only frame. Editing and export always use the complete card.
export function collapsePersonaBlanks(doc: Document, resize: () => void) {
  doc.querySelectorAll('.identity-grid').forEach(grid => {
    const blanks = Array.from(grid.querySelectorAll<HTMLElement>('.field')).filter(field => {
      const value = field.querySelector('[data-field]')?.textContent?.trim();
      return value !== undefined && /^(?:未填|未设定|待补充…?|—|N\/A|Not set|To be filled…?)?$/i.test(value);
    });
    if (!blanks.length) return;
    const toggle = doc.createElement('button');
    toggle.type = 'button';
    toggle.style.cssText = 'min-height:36px;font:inherit;margin-block:6px;padding:6px 10px;cursor:pointer';
    function expand(show: boolean) {
      blanks.forEach(field => { field.style.display = show ? '' : 'none'; });
      toggle.setAttribute('aria-expanded', String(show));
      toggle.textContent = show ? t('收起未填项', 'Hide empty fields')
        : t(`查看 ${blanks.length} 个未填项`, `Show ${blanks.length} empty fields`);
    }
    toggle.onclick = () => {
      expand(toggle.getAttribute('aria-expanded') !== 'true');
      resize();
    };
    expand(false);
    grid.after(toggle);
  });
}

export function sharedPersonaContext(root: HTMLElement, people: PersonaCandidate[]) {
  const common = (key: 'scene' | 'barrier') => people.length > 1 &&
    people.every(p => p[key]?.trim() && p[key].trim() === people[0][key]?.trim()) ? people[0][key] : '';
  const scene = common('scene');
  const barrier = common('barrier');
  if (scene || barrier) {
    const line = document.createElement('p');
    line.textContent = [scene && t('共同场景 · ', 'Shared context · ') + scene,
      barrier && t('共同阻碍 · ', 'Shared barrier · ') + barrier].filter(Boolean).join(' / ');
    root.append(line);
  }
  return { scene, barrier };
}

export function appendQuestionPreview(panel: HTMLElement, html: string, indexes: number[]) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const item = template.content.querySelector('[data-artifact="4"]');
  if (item) {
    panel.append(item);
    indexes.push(4);
  }
}

// A generic role or a matching scene alone does not identify a source.
export function personaSource(person: PersonaCandidate, records: InterviewRecord[]) {
  const matches = records.filter(record => {
    const quote = record.selectedQuote?.trim();
    const observation = record.behavior?.trim() || record.context?.trim();
    if (!quote || !observation) return false;
    if (person.sourceQuote || person.sourceObservation) {
      return (!person.sourceQuote || person.sourceQuote.trim() === quote) &&
        (!person.sourceObservation || person.sourceObservation.trim() === observation);
    }
    return person.summary?.includes(`「${quote}」`) || person.summary?.includes(`“${quote}”`);
  });
  if (matches.length !== 1) return;
  const source = matches[0];
  const details = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = t('查看发现卡原文 · ', 'View discovery notes · ') + source.interviewee;
  const quote = document.createElement('blockquote');
  quote.textContent = source.selectedQuote;
  const observation = document.createElement('p');
  observation.textContent = t('观察 · ', 'Observation · ') + (source.behavior || source.context);
  details.append(heading, quote, observation);
  return details;
}
