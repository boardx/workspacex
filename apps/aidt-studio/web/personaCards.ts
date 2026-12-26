import type { PersonaCandidate, StepState, Workshop } from './types';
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
