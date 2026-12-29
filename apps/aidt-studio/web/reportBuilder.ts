import { marked } from 'marked';
import { t, isEn } from './i18n';
import {
  formatReportSourceNotice,
  neutralizeUnsafeMarkdownLinks,
  sanitizeReportImageSrc,
  sanitizeReportLinkHref,
} from './reportProvenance';
import { CARD_TITLES, getCardTitle, LOGO_HORIZONTAL, LOGO_WORKSPACEX } from './templates';
import { completedInterviews } from './discoveryCards';
import { reportState } from './reportReview';
import type { ActivityLog, BoardPhoto, Workshop } from './types';

function esc(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeImgSrc(url: unknown): string {
  const clean = sanitizeReportImageSrc(url);
  return clean ? esc(clean) : '';
}

export function renderSafeMarkdown(md: string): string {
  const renderer = new marked.Renderer();
  renderer.html = ({ text }) => esc(text);
  renderer.link = ({ href, title, tokens, text }) => {
    const safeHref = sanitizeReportLinkHref(href);
    const inner = tokens ? renderer.parser.parseInline(tokens) : esc(text);
    const titleAttr = title ? ` title="${esc(title)}"` : '';
    return `<a href="${esc(safeHref)}"${titleAttr} rel="noopener noreferrer">${inner}</a>`;
  };
  renderer.image = ({ href, title, text }) => {
    const safeSrc = sanitizeReportImageSrc(href);
    if (!safeSrc) {
      return text ? `<span class="rep-img-alt">${esc(text)}</span>` : '';
    }
    const titleAttr = title ? ` title="${esc(title)}"` : '';
    return `<img src="${esc(safeSrc)}" alt="${esc(text || '')}"${titleAttr} />`;
  };
  const preparedMd = neutralizeUnsafeMarkdownLinks(String(md ?? ''));
  const rawHtml = String(marked.parse(preparedMd, { renderer }));
  return rawHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

function fieldVal(ws: Workshop, stepIdx: number, key: string): string {
  return (ws.steps[stepIdx]?.fields?.[key] || '').trim();
}

function reportDate(generatedAt?: string | null): string {
  const generated = new Date(generatedAt || NaN);
  const date = Number.isFinite(generated.getTime()) ? generated : new Date();
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function discussionExcerpt(log: ActivityLog): string {
  const transcript = log.transcript?.trim();
  const source = transcript || log.summary?.replace(/^[ \t]*#{1,6}[ \t]+/gm, '').replace(/\*\*/g, '').trim();
  if (!source) return t('未记录', 'Not recorded');
  const label = transcript ? t('转写摘录', 'Transcript excerpt') : t('摘要摘录', 'Summary excerpt');
  const chars = Array.from(source);
  const text = chars.length > 260 ? chars.slice(0, 260).join('') + t('…（已省略）', '… (truncated)') : source;
  return `${label} · ${text}`;
}

export function featuredPrototype(s5: Workshop['steps'][number] | undefined) {
  const gallery = s5?.prototypeGallery || [];
  const forma3dList = s5?.forma3dGallery || [];
  const selectedForma = forma3dList.find((v) => v.id === s5?.selectedForma3dId) || forma3dList.at(-1);
  const is3dPrimary = s5?.prototypeScenario === '3d-forma' && Boolean(selectedForma?.previewDataUrl || s5?.customPrototypeImage);
  const selectedVer = gallery.find((v) => v.id === s5?.selectedPrototypeId) || gallery.at(-1);
  const heroProtoImg = (is3dPrimary ? selectedForma?.previewDataUrl : selectedVer?.dataUrl) || s5?.customPrototypeImage || '';
  return { selectedForma, is3dPrimary, selectedVer, heroProtoImg };
}

function prototypeBoardPhotos(s5: Workshop['steps'][number] | undefined): BoardPhoto[] {
  const photos = s5?.boardPhotos || [];
  const manual = s5?.customPrototypeImage;
  if (!manual || featuredPrototype(s5).heroProtoImg !== manual) return photos;
  return photos.filter((photo) => photo?.dataUrl !== manual);
}

function reportPortraits(step: Workshop['steps'][number] | undefined): BoardPhoto[] {
  const candidates = step?.personaCandidates ?? [];
  const photos = candidates.flatMap(person => person.photoDataUrl
    ? [{ id: person.id, name: person.name, dataUrl: person.photoDataUrl }] : []);
  if (step?.personaPhoto && !photos.some(item => item.dataUrl === step.personaPhoto)) {
    photos.unshift({ id: 'legacy', name: step.personaChosen || t('用户画像', 'Persona'), dataUrl: step.personaPhoto });
  }
  return photos;
}

function renderPhotosGrid(photos: BoardPhoto[], captionPrefix: string): string {
  if (!photos.length) return '';
  return `
    <div class="rep-photo-grid">
      ${photos
        .map(
          (p, i) => `
        <figure class="rep-photo-item">
          <img src="${safeImgSrc(p.dataUrl)}" alt="${esc(p.caption || p.name || `${captionPrefix} ${i + 1}`)}" />
          <figcaption>${esc(p.caption || p.name || `${captionPrefix} #${i + 1}`)}</figcaption>
        </figure>`
        )
        .join('')}
    </div>`;
}

export function computeReportStats(ws: Workshop) {
  const confirmedSteps = ws.steps.filter((s) => s.confirmed).length;
  const discoveries = completedInterviews(ws.steps[1]);
  const missingCards = CARD_TITLES.flatMap((_, i) =>
    ws.artifacts.saved[i] && (i !== 2 || discoveries.length) ? [] : [getCardTitle(i)]);
  const savedCards = CARD_TITLES.length - missingCards.length;
  const gallery = ws.steps[4]?.prototypeGallery || [];
  const sbFrames = Array.isArray((ws.steps[4] as any)?.storyboardFrames)
    ? ((ws.steps[4] as any).storyboardFrames as Array<{ dataUrl?: string }>)
    : [];
  const sbFrameImageCount = sbFrames.filter((f) => Boolean(f?.dataUrl)).length;
  const boardPhotos = ws.steps.flatMap((step, i) => i === 4 ? prototypeBoardPhotos(step) : step.boardPhotos || [])
    .filter((photo) => photo?.dataUrl);
  const imageCount =
    gallery.length +
    sbFrameImageCount +
    (ws.steps[1]?.interviews?.length
      ? discoveries.filter(person => Boolean(person.photoDataUrl)).length
      : Number(Boolean(ws.steps[1]?.discoveryPhoto))) +
    reportPortraits(ws.steps[2]).length +
    (ws.steps[4]?.customPrototypeImage && !gallery.length ? 1 : 0) +
    boardPhotos.length;
  const forma3d = ws.steps[4]?.forma3dGallery || [];
  const sbDecks = ws.steps[4]?.storyboardGallery?.length || (ws.steps[4]?.storyboardFrames?.length ? 1 : 0);
  const pptDecks = ws.steps[4]?.pptGallery?.length || (ws.steps[4]?.pptSlides?.length ? 1 : 0);
  const pptImgCount = (ws.steps[4]?.pptSlides || []).filter((s) => Boolean(s.dataUrl)).length;
  const prototypeCount =
    gallery.length +
    forma3d.length +
    sbDecks +
    pptDecks +
    (gallery.length === 0 && forma3d.length === 0 && sbDecks === 0 && pptDecks === 0 && ws.steps[4]?.customPrototypeImage ? 1 : 0);
  return { confirmedSteps, savedCards, missingCards, prototypeCount, photoCount: boardPhotos.length, imageCount: imageCount + pptImgCount };
}

export const REPORT_PDF_CSS = `
  @page { size: A4 portrait; margin: 18mm 18mm 18mm 18mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px 34px 40px;
    /* WKWebView maps some PingFang glyphs to Unicode radicals when copying PDF text. */
    font-family: "Hiragino Sans GB", "STHeiti", "Noto Sans SC", "PingFang SC", -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    color: #18181b;
    background: #ffffff;
    font-size: 10.5pt;
    line-height: 1.8;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  @media print {
    body { padding: 0; }
    .rep-sec-head { break-after: avoid; }
    .rep-fg-grid, .rep-narrative li { break-inside: avoid; }
    .rep-narrative h3 { break-after: avoid; }
  }
  .rep-doc { max-width: 720px; margin: 0 auto; overflow-wrap: anywhere; }
  .rep-doc img { max-width: 100%; }
  @media screen { .rep-doc .reading-now { outline: 2px solid #0f766e; outline-offset: 4px; } }
  .rep-narrative img { max-height: 860px; object-fit: contain; }
  .rep-narrative pre { white-space: pre-wrap; }
  .rep-narrative table { width: 100%; table-layout: fixed; }

  /* Cover */
  .rep-cover {
    min-height: 820px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 36px 34px 30px;
    border-radius: 16px;
    border: 1.5px solid #e5e2dc;
    background: linear-gradient(155deg, #fffaf8 0%, #ffffff 52%, #f4f1ea 100%);
    page-break-after: always;
    margin-bottom: 36px;
  }
  .rep-brand-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    border-bottom: 1.5px solid #e5e2dc;
    padding-bottom: 16px;
  }
  .rep-brand-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .rep-brand-left img { height: 32px; width: auto; display: block; }
  .rep-brand-left img.wsx { height: 26px; }
  .rep-brand-tag {
    display: inline-block;
    padding: 5px 14px;
    border-radius: 999px;
    background: #fdf2f2;
    color: #b83a3a;
    border: 1px solid rgba(184, 58, 58, 0.25);
    font-size: 8.8pt;
    font-weight: 600;
  }
  .rep-cover-title {
    margin: 28px 0 12px;
    font-size: 25pt;
    line-height: 1.25;
    letter-spacing: -0.025em;
    color: #18181b;
  }
  .rep-cover-sub {
    font-size: 11pt;
    color: #52504b;
    margin: 0 0 22px;
    line-height: 1.7;
  }
  .rep-meta-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 22px;
  }
  .rep-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 13px;
    border-radius: 999px;
    background: #ffffff;
    border: 1px solid #e5e2dc;
    font-size: 9pt;
    color: #3f3d38;
  }
  .rep-chip.tone-ai { background: #ecf8f4; border-color: rgba(10, 122, 97, 0.3); color: #0a7a61; font-weight: 600; }
  .rep-chip.tone-fast { background: #f3f8ff; border-color: rgba(37, 99, 235, 0.28); color: #1d4ed8; font-weight: 600; }
  .rep-chip.tone-warning { background: #fffaf0; border-color: rgba(180, 105, 14, 0.36); color: #9a5206; font-weight: 600; }
  .rep-provenance-alert {
    margin: 0 0 18px;
    padding: 10px 14px;
    border-radius: 10px;
    background: #fffaf0;
    border: 1px solid rgba(180, 105, 14, 0.32);
    color: #7c4005;
    font-size: 8.8pt;
    line-height: 1.6;
  }
  .rep-kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 12px;
    margin: 18px 0 24px;
  }
  .rep-kpi {
    background: #ffffff;
    border: 1px solid #e5e2dc;
    border-radius: 12px;
    padding: 14px 12px;
    text-align: center;
  }
  .rep-kpi strong {
    display: block;
    font-size: 18pt;
    line-height: 1.2;
    color: #b83a3a;
    font-variant-numeric: tabular-nums;
    margin-bottom: 4px;
  }
  .rep-kpi span { font-size: 8.5pt; color: #64615b; }
  .rep-spotlight {
    background: #ffffff;
    border: 1px solid #e5e2dc;
    border-left: 4px solid #b83a3a;
    border-radius: 10px;
    padding: 14px 18px;
    margin: 14px 0;
  }
  .rep-spotlight.ok { border-left-color: #0a7a61; background: #f4fbf8; }
  .rep-spotlight-label {
    font-size: 8.5pt;
    font-weight: 700;
    color: #b83a3a;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-bottom: 6px;
  }
  .rep-spotlight.ok .rep-spotlight-label { color: #0a7a61; }
  .rep-spotlight-text { font-size: 10.8pt; font-weight: 600; color: #18181b; margin: 0; line-height: 1.6; }
  .rep-cover-foot {
    border-top: 1px solid #e5e2dc;
    padding-top: 14px;
    margin-top: 24px;
    display: flex;
    justify-content: space-between;
    font-size: 8.5pt;
    color: #64615b;
  }

  /* Chapters */
  .rep-section {
    margin-bottom: 28px;
    padding-top: 6px;
  }
  .rep-section.break-before { page-break-before: always; break-before: page; }
  .rep-sec-head {
    page-break-after: avoid;
    break-after: avoid;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 2px solid #18181b;
    padding-bottom: 10px;
    margin-bottom: 18px;
  }
  .rep-sec-num {
    display: inline-block;
    font-size: 8.5pt;
    font-weight: 700;
    color: #b83a3a;
    background: #fdf2f2;
    padding: 3px 10px;
    border-radius: 999px;
    margin-right: 10px;
  }
  .rep-sec-head h2 {
    margin: 0;
    font-size: 14.5pt;
    letter-spacing: -0.02em;
    display: flex;
    align-items: center;
  }
  .rep-sec-badge {
    font-size: 8.5pt;
    color: #0a7a61;
    background: #ecf8f4;
    padding: 3px 10px;
    border-radius: 999px;
    font-weight: 600;
  }
  .rep-sec-badge.tone-fast { color: #1d4ed8; background: #f3f8ff; }
  .rep-sec-badge.tone-warning { color: #9a5206; background: #fffaf0; }
  .rep-sec-badge.tone-neutral { color: #52504b; background: #f4f1ea; }

  /* Grids & Cards */
  .rep-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin: 14px 0 18px; }
  .rep-grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin: 14px 0 18px; }
  .rep-card {
    background: #faf9f6;
    border: 1px solid #e5e2dc;
    border-radius: 12px;
    padding: 14px 16px;
    page-break-inside: avoid;
  }
  .rep-card strong {
    display: block;
    font-size: 9pt;
    color: #64615b;
    margin-bottom: 6px;
  }
  .rep-card p { margin: 0; font-size: 9.8pt; color: #18181b; line-height: 1.7; }

  .rep-quote {
    margin: 16px 0 18px;
    padding: 16px 20px;
    background: #fffdfa;
    border: 1px solid #e5e2dc;
    border-left: 4px solid #b83a3a;
    border-radius: 10px;
    font-size: 11pt;
    font-weight: 600;
    color: #18181b;
    line-height: 1.7;
  }

  /* Voting bars */
  .rep-vote-list { display: flex; flex-direction: column; gap: 10px; margin: 14px 0 18px; }
  .rep-vote-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border-radius: 10px;
    background: #faf9f6;
    border: 1px solid #e5e2dc;
    font-size: 9.6pt;
  }
  .rep-vote-item.winner {
    background: #ecf8f4;
    border-color: rgba(10, 122, 97, 0.35);
    font-weight: 600;
  }
  @media print {
    .rep-vote-list { break-inside: avoid; gap: 5px; margin: 8px 0; }
    .rep-vote-item { padding: 5px 14px; }
  }
  .rep-vote-pill {
    background: #fdf2f2;
    color: #b83a3a;
    font-weight: 700;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 8.8pt;
    font-variant-numeric: tabular-nums;
  }

  /* Prototype Showcase */
  .rep-proto-hero {
    margin: 16px 0 20px;
    border: 1px solid #e5e2dc;
    border-radius: 14px;
    overflow: hidden;
    background: #faf9f6;
    page-break-inside: avoid;
  }
  .rep-proto-hero img {
    width: 100%;
    max-height: 360px;
    object-fit: contain;
    display: block;
    background: #ffffff;
    padding: 10px;
  }
  @media print {
    .rep-proto-hero img { max-height: 275px; }
    .rep-proto-hero { margin: 10px 0; }
    .rep-test-results { break-inside: avoid; }
  }
  .rep-proto-cap {
    padding: 10px 16px;
    font-size: 8.8pt;
    color: #52504b;
    border-top: 1px solid #e5e2dc;
    display: flex;
    justify-content: space-between;
    gap: 10px;
  }
  .rep-gallery-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
    margin: 12px 0 18px;
  }
  .rep-gallery-item {
    border: 1px solid #e5e2dc;
    border-radius: 10px;
    overflow: hidden;
    background: #fff;
    page-break-inside: avoid;
  }
  .rep-gallery-item.selected { border: 2px solid #b83a3a; }
  .rep-gallery-item img { width: 100%; height: 112px; object-fit: cover; display: block; }
  .rep-gallery-item figcaption { padding: 7px 9px; font-size: 8.2pt; color: #52504b; line-height: 1.5; }

  /* Sequential Illustrated Storyboard Frames */
  .rep-sb-section { margin: 16px 0 20px; }
  .rep-sb-head {
    break-after: avoid;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 9.4pt;
    font-weight: 700;
    color: #18181b;
    margin: 0 0 10px;
  }
  .rep-sb-head span { font-size: 8.4pt; font-weight: 500; color: #64615b; }
  .rep-sb-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 12px;
  }
  .rep-sb-card {
    margin: 0;
    border: 1px solid #e5e2dc;
    border-radius: 12px;
    overflow: hidden;
    background: #ffffff;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .rep-sb-media {
    position: relative;
    width: 100%;
    aspect-ratio: 3 / 2;
    background: #f4f2ed;
    overflow: hidden;
  }
  .rep-sb-media img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rep-sb-empty {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 8.5pt;
    color: #7a756e;
  }
  .rep-sb-badge {
    position: absolute;
    top: 8px;
    left: 8px;
    background: rgba(24, 24, 27, 0.86);
    color: #ffffff;
    font-size: 8.2pt;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: 999px;
    letter-spacing: 0.04em;
  }
  .rep-sb-body {
    padding: 10px 12px;
    border-top: 1px solid #ebe8e1;
  }
  .rep-sb-body strong {
    display: block;
    font-size: 9.4pt;
    color: #18181b;
    margin-bottom: 4px;
    line-height: 1.4;
  }
  .rep-sb-body p {
    margin: 0;
    font-size: 8.7pt;
    color: #52504b;
    line-height: 1.55;
  }

  /* 4-Quadrant Feedback Grid */
  .rep-fg-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 14px 0 18px; }
  .rep-fg { border-radius: 12px; padding: 14px 16px; border: 1px solid #e5e2dc; page-break-inside: avoid; }
  .rep-fg.pos { background: #f4fbf8; border-color: rgba(10, 122, 97, 0.28); }
  .rep-fg.neg { background: #fff6f6; border-color: rgba(184, 58, 58, 0.24); }
  .rep-fg.q { background: #f3f8ff; border-color: rgba(37, 99, 235, 0.24); }
  .rep-fg.idea { background: #fffaf0; border-color: rgba(180, 105, 14, 0.26); }
  .rep-fg strong { display: block; font-size: 9.8pt; margin-bottom: 6px; }
  .rep-fg p { margin: 0; font-size: 9.5pt; line-height: 1.7; }

  /* Whiteboard Photos */
  .rep-photo-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
    margin: 14px 0 18px;
  }
  .rep-photo-item {
    margin: 0;
    border: 1px solid #e5e2dc;
    border-radius: 10px;
    overflow: hidden;
    background: #fff;
    page-break-inside: avoid;
  }
  .rep-photo-item img { width: 100%; height: 118px; object-fit: cover; display: block; }
  .rep-photo-item figcaption { padding: 6px 8px; font-size: 8.2pt; color: #64615b; text-align: center; }

  /* AI Narrative Markdown */
  .rep-narrative {
    background: #ffffff;
    border: 1px solid #e5e2dc;
    border-radius: 14px;
    padding: 22px 26px;
    margin-top: 14px;
  }
  .rep-narrative h1 { font-size: 15pt; margin: 10px 0 10px; }
  .rep-narrative h2 { font-size: 12.5pt; margin: 20px 0 10px; color: #b83a3a; border-bottom: 1px solid #ebe8e1; padding-bottom: 6px; }
  .rep-narrative h3 { font-size: 10.8pt; margin: 14px 0 6px; }
  .rep-narrative p { margin: 8px 0 10px; line-height: 1.85; }
  .rep-narrative ul, .rep-narrative ol { margin: 6px 0 12px; padding-left: 20px; }
  .rep-narrative li { margin: 5px 0; line-height: 1.8; }

  .rep-footer {
    margin-top: 32px;
    padding-top: 14px;
    border-top: 1px solid #e5e2dc;
    display: flex;
    justify-content: space-between;
    font-size: 8.5pt;
    color: #64615b;
  }
`;

export function buildIllustratedReportBodyHtml(ws: Workshop): string {
  const stats = computeReportStats(ws);
  const teamLabel = ws.teamName?.trim() || ws.title;
  const dateStr = reportDate(ws.report?.generatedAt);
  const s1 = ws.steps[0];
  const s2 = ws.steps[1];
  const s3 = ws.steps[2];
  const s4 = ws.steps[3];
  const s5 = ws.steps[4];
  const s6 = ws.steps[5];

  const discoveries = completedInterviews(s2);
  // Retain standalone field photos from older reports without creating an empty card.
  const legacyPhoto = !s2.interviews?.length && !discoveries.length && safeImgSrc(s2.discoveryPhoto);
  const insight = fieldVal(ws, 1, '发现') || fieldVal(ws, 1, '核心痛点') || fieldVal(ws, 1, '场景描述');
  const chosenTopic = s1?.chosen || fieldVal(ws, 0, '遇到的问题') || ws.title;
  const confirmedHmw = s3?.hmwChoice || fieldVal(ws, 2, 'HMW问题') || s3?.hmwOriginal || '';

  // Step 04 votes
  const votesObj = s4?.ideas?.votes || {};
  const voteEntries = Object.entries(votesObj).sort((a, b) => b[1] - a[1]);
  const winnerIdea = fieldVal(ws, 3, '一句话点子') || s4?.ideas?.seed || voteEntries[0]?.[0] || '';

  // Step 05 featured prototype image & sequential storyboard frames
  const gallery = s5?.prototypeGallery || [];
  const storyboardFrames: Array<{
    index: number;
    title: string;
    desc: string;
    dataUrl?: string;
    englishPrompt?: string;
    elapsedMs?: number;
  }> = Array.isArray((s5 as any)?.storyboardFrames) ? (s5 as any).storyboardFrames : [];
  const { selectedForma, is3dPrimary, selectedVer, heroProtoImg } = featuredPrototype(s5);
  const hasIllustratedStoryboard =
    !is3dPrimary && storyboardFrames.length > 0 && storyboardFrames.some((f) => Boolean(f?.dataUrl));
  const heroProtoLabel = is3dPrimary
    ? `3D V${selectedForma?.version || 1} · ${selectedForma && 'parts' in selectedForma ? 'Three.js' : 'Forma + Sand3D'} (GLB / STL)${selectedForma?.note ? ` · ${selectedForma.note}` : ''}`
    : selectedVer
      ? [`V${selectedVer.version}`, selectedVer.scenario || selectedVer.note, selectedVer.style].filter(Boolean).join(' · ')
      : s5?.customPrototypeImage
        ? t('小组上传手绘原型图', 'Team Uploaded Sketch Prototype')
        : '';

  // Step 06 4-quadrant feedback grid
  const fg = s6?.feedbackGrid;
  const empty = t('未记录', 'Not recorded');
  const fgPos = fg?.positive || empty;
  const fgNeg = fg?.negative || empty;
  const fgQ = fg?.question || empty;
  const fgIdea = fg?.newIdea || empty;
  const improvements = fieldVal(ws, 5, '本轮改进') || fieldVal(ws, 5, '改进要点');
  const observations = fieldVal(ws, 5, '现场反馈') || fieldVal(ws, 5, '测试反馈');

  // Supplemental facts
  const factsEntries = Object.entries(ws.report?.facts || {}).filter(([, v]) =>
    String(v || '').trim() && !(ws.report.source === 'template-fast' && ws.report.markdown?.includes(v))
  );

  // Report provenance notice (truthful source label for cover & synthesis chapter)
  const provenance = formatReportSourceNotice(
    ws.report
      ? {
          ...ws.report,
          model:
            ws.report.model ??
            (ws.report.source === 'local-llm' && ws.engine?.model ? ws.engine.model : null),
        }
      : null,
    isEn() ? 'en' : 'zh'
  );
  const provenanceIcon =
    provenance.tone === 'ai'
      ? '🤖'
      : provenance.tone === 'warning'
        ? '⚠️'
        : provenance.tone === 'fast'
          ? '⚡'
          : '📋';

  // Narrative HTML (sanitized against raw HTML/script/URI injection)
  const aiMarkdownHtml = ws.report?.markdown ? renderSafeMarkdown(ws.report.markdown) : '';

  const allActivityLogs = ws.steps.flatMap((st, i) =>
    (st.activityLogs || []).map((log) => ({ stepNum: i + 1, log }))
  );

  return `
    <div class="rep-doc">
      <!-- COVER PAGE -->
      <section class="rep-cover">
        <div>
          <div class="rep-brand-bar">
            <div class="rep-brand-left">
              <img src="${LOGO_HORIZONTAL}" alt="${t('中国传媒大学 设计思维学院', 'CUC School of Design Thinking')}" />
              <span style="color:#a6a198">×</span>
              <img class="wsx" src="${LOGO_WORKSPACEX}" alt="WorkspaceX" />
              <span style="font-size:8.5pt;color:#64615b">Powered by WorkspaceX</span>
            </div>
            <span class="rep-brand-tag">${t('AIDT 设计思维工作坊 · 项目总结报告', 'AIDT Design Thinking Workshop · Project Summary')}</span>
          </div>

          <h1 class="rep-cover-title">${esc(ws.title)}</h1>
          <p class="rep-cover-sub">${t('设计思维全流程共创成果、标准产物卡片、原型可视化迭代与测试验证综合报告', 'End-to-End Design Thinking Synthesis: Artifacts, Prototypes, User Insights & Validation Report')}</p>

          <div class="rep-meta-chips">
            <span class="rep-chip">👥 <strong>${t('共创小组：', 'Team: ')}</strong>${esc(teamLabel)}</span>
            ${ws.members ? `<span class="rep-chip">🧑‍🤝‍🧑 <strong>${t('成员：', 'Members: ')}</strong>${esc(ws.members)}</span>` : ''}
            <span class="rep-chip">📅 ${dateStr}</span>
            <span class="rep-chip rep-source-chip tone-${esc(provenance.tone)}" data-report-source="${esc(provenance.source)}" data-tone="${esc(provenance.tone)}">${provenanceIcon} ${esc(provenance.badgeText)}</span>
          </div>
          ${
            provenance.isFallback
              ? `<div class="rep-provenance-alert" data-report-source="${esc(provenance.source)}">⚠️ ${esc(provenance.detailText)}</div>`
              : ''
          }

          <div class="rep-kpi-grid">
            <div class="rep-kpi"><strong>${stats.confirmedSteps + Number(reportState(ws.report).confirmed)}/7</strong><span style="white-space:nowrap">${t('完成步骤', 'Steps Done')}</span></div>
            <div class="rep-kpi"><strong>${stats.savedCards}</strong><span style="white-space:nowrap">${t('标准产物', 'Artifacts')}</span></div>
            <div class="rep-kpi"><strong>${stats.prototypeCount || (heroProtoImg ? 1 : 0)}</strong><span style="white-space:nowrap">${t('原型版本', 'Prototypes')}</span></div>
            <div class="rep-kpi"><strong>${stats.photoCount}</strong><span style="white-space:nowrap">${t('白板档案', 'Board Photos')}</span></div>
          </div>

          <div class="rep-spotlight">
            <div class="rep-spotlight-label">${t('🎯 确认研究命题（Step 01）', '🎯 Confirmed Research Proposition (Step 01)')}</div>
            <p class="rep-spotlight-text">${esc(chosenTopic)}</p>
          </div>
          ${
            confirmedHmw
              ? `<div class="rep-spotlight ok">
                  <div class="rep-spotlight-label">${t('💡 核心 HMW 挑战（Step 03）', '💡 Confirmed HMW Challenge (Step 03)')}</div>
                  <p class="rep-spotlight-text">${esc(confirmedHmw)}</p>
                </div>`
              : ''
          }
          ${
            winnerIdea
              ? `<div class="rep-spotlight">
                  <div class="rep-spotlight-label">${t('🏆 胜出创新方案（Step 04）', '🏆 Winning Solution Concept (Step 04)')}</div>
                  <p class="rep-spotlight-text">${esc(winnerIdea)}</p>
                </div>`
              : ''
          }
        </div>

        <div class="rep-cover-foot">
          <span>${t('中国传媒大学 · 设计思维学院 · AIDT 工作坊', 'CUC School of Design Thinking · AIDT Workshop')}</span>
          <span>Powered by WorkspaceX</span>
        </div>
      </section>

      <!-- CHAPTER 01 -->
      <section class="rep-section">
        <div class="rep-sec-head">
          <h2><span class="rep-sec-num">01</span>${t('理解与界定问题 · 问题定义卡 (1-1)', 'Understand & Frame · Problem Definition (1-1)')}</h2>
          <span class="rep-sec-badge">${s1?.confirmed ? t('✓ 已确认', '✓ Confirmed') : t('草稿', 'Draft')}</span>
        </div>
        <div class="rep-grid-3">
          <div class="rep-card"><strong>${t('目标用户', 'Target User')}</strong><p>${esc(fieldVal(ws, 0, '目标用户') || '—')}</p></div>
          <div class="rep-card"><strong>${t('具体场景', 'Specific Context')}</strong><p>${esc(fieldVal(ws, 0, '具体场景') || '—')}</p></div>
          <div class="rep-card"><strong>${t('遇到的问题', 'Core Problem')}</strong><p>${esc(fieldVal(ws, 0, '遇到的问题') || '—')}</p></div>
        </div>
        <div class="rep-spotlight">
          <div class="rep-spotlight-label">${t('最终选定命题', 'Selected Proposition')}</div>
          <p class="rep-spotlight-text">${esc(chosenTopic)}</p>
        </div>
        ${renderPhotosGrid(s1?.boardPhotos || [], t('第01步白板', 'Step 01 Board'))}
      </section>

      <!-- CHAPTER 02 -->
      <section class="rep-section">
        <div class="rep-sec-head">
          <h2><span class="rep-sec-num">02</span>${t('同理心访谈 · 访谈指南与人物发现卡 (2-1 / 2-2)', 'Empathize · Interview Guide & Discovery Card (2-1 / 2-2)')}</h2>
          <span class="rep-sec-badge">${s2?.confirmed ? t('✓ 已确认', '✓ Confirmed') : t('草稿', 'Draft')}</span>
        </div>
        <div class="rep-grid-2">
          <div class="rep-card"><strong>${t('访谈对象', 'Interviewee')}</strong><p>${esc(fieldVal(ws, 1, '访谈对象') || '—')}</p></div>
          <div class="rep-card"><strong>${t('访谈目标', 'Interview Goal')}</strong><p>${esc(fieldVal(ws, 1, '想了解什么') || fieldVal(ws, 1, '访谈目标') || '—')}</p></div>
        </div>
        ${
          s2?.guideDraft
            ? `<div class="rep-grid-2">
                <div class="rep-card"><strong>${t('主要访谈问题', 'Primary Questions')}</strong><p>${esc(s2.guideDraft.主要问题).replaceAll('\n', '<br/>')}</p></div>
                <div class="rep-card"><strong>${t('延伸追问问题', 'Follow-up Questions')}</strong><p>${esc(s2.guideDraft.扩展问题).replaceAll('\n', '<br/>')}</p></div>
              </div>`
            : ''
        }
        ${legacyPhoto ? `<figure class="rep-proto-hero"><img src="${legacyPhoto}" alt="${t('访谈现场照片', 'Interview Field Photo')}" /></figure>` : ''}
        ${discoveries.map((person, index) => {
          const name = esc(person.interviewee || t(`受访者 ${index + 1}`, `Participant ${index + 1}`));
          const quote = person.selectedQuote?.replace(/^[“"「『]+|[”"」』]+$/g, '');
          const observation = [...new Set([person.context, person.behavior].filter(Boolean))].join(' · ');
          const photo = safeImgSrc(person.photoDataUrl);
          return `<div class="rep-card">
            <strong>2-2 · ${name}</strong>
            ${quote ? `<blockquote class="rep-quote">“${esc(quote)}”</blockquote>` : ''}
            <p>${t('当时情境与观察', 'Observed Context & Behavior')} · ${esc(observation || empty)}</p>
            ${photo ? `<figure class="rep-proto-hero"><img src="${photo}" alt="${name}" /></figure>` : ''}
          </div>`;
        }).join('')}
        ${insight ? `<div class="rep-card"><strong>${t('核心痛点洞察', 'Core Pain Insight')}</strong><p>${esc(insight)}</p></div>` : ''}
        ${renderPhotosGrid(s2?.boardPhotos || [], t('第02步白板', 'Step 02 Board'))}
      </section>

      <!-- CHAPTER 03 -->
      <section class="rep-section">
        <div class="rep-sec-head">
          <h2><span class="rep-sec-num">03</span>${t('综合与定义 · 人物画像卡与 HMW (3-1 / 3-2)', 'Synthesize & Define · User Persona & HMW (3-1 / 3-2)')}</h2>
          <span class="rep-sec-badge">${s3?.confirmed ? t('✓ 已确认', '✓ Confirmed') : t('草稿', 'Draft')}</span>
        </div>
        <div class="rep-grid-2">
          <div class="rep-card"><strong>${t('典型人物画像', 'User Persona')}</strong><p>${esc(fieldVal(ws, 2, '画像名称') || fieldVal(ws, 2, '人物姓名与背景') || fieldVal(ws, 2, '目标用户') || '—')}</p></div>
          <div class="rep-card"><strong>${t('画像聚焦方向', 'Persona Focus')}</strong><p>${esc(fieldVal(ws, 2, '期望结果') || s3?.personaChosen || '—')}</p></div>
          <div class="rep-card"><strong>${t('核心需求', 'Core Needs')}</strong><p>${esc(fieldVal(ws, 2, '核心需求') || '—')}</p></div>
          <div class="rep-card"><strong>${t('主要阻碍', 'Key Obstacles')}</strong><p>${esc(fieldVal(ws, 2, '核心阻碍') || fieldVal(ws, 2, '主要障碍') || '—')}</p></div>
        </div>
        ${
          confirmedHmw
            ? `<div class="rep-spotlight ok"><div class="rep-spotlight-label">${t('确认版 HMW 问题卡 (3-2)', 'Confirmed HMW Card (3-2)')}</div><p class="rep-spotlight-text">${esc(confirmedHmw)}</p></div>`
            : ''
        }
        ${renderPhotosGrid(reportPortraits(s3), t('用户画像', 'Persona'))}
        ${renderPhotosGrid(s3?.boardPhotos || [], t('第03步白板', 'Step 03 Board'))}
      </section>

      <!-- CHAPTER 04 -->
      <section class="rep-section">
        <div class="rep-sec-head">
          <h2><span class="rep-sec-num">04</span>${t('构思方案 · Crazy 8s / SCAMPER 与投票决策 (4-1)', 'Ideate · Crazy 8s, SCAMPER & Dot-Voting (4-1)')}</h2>
          <span class="rep-sec-badge">${s4?.confirmed ? t('✓ 已确认', '✓ Confirmed') : t('草稿', 'Draft')}</span>
        </div>
        <div class="rep-spotlight">
          <div class="rep-spotlight-label">${t('🏆 胜出点子方案', '🏆 Winning Solution')}</div>
          <p class="rep-spotlight-text">${esc(winnerIdea || '—')}</p>
        </div>
        <div class="rep-grid-2">
          <div class="rep-card"><strong>${t('核心特点与使用流程', 'Core Features & Flow')}</strong><p>${esc(fieldVal(ws, 3, '使用过程') || fieldVal(ws, 3, '核心特点') || fieldVal(ws, 3, '使用流程') || (s4?.ideas?.variants?.[0]?.detail) || '—').replaceAll('\n', '<br/>')}</p></div>
          <div class="rep-card"><strong>${t('预期测试目标', 'Target Test Goal')}</strong><p>${esc(fieldVal(ws, 3, '怎么测试') || fieldVal(ws, 3, '测试目标') || fieldVal(ws, 5, '测试目标') || '—')}</p></div>
        </div>
        ${
          voteEntries.length
            ? `<div class="rep-vote-list">
                ${voteEntries
                  .slice(0, 6)
                  .map(
                    ([idea, votes], idx) => `
                  <div class="rep-vote-item ${idx === 0 ? 'winner' : ''}">
                    <span>${idx === 0 ? '🏆 ' : '• '}${esc(idea)}</span>
                    <span class="rep-vote-pill">${votes} ${t('票', 'votes')}</span>
                  </div>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        ${!voteEntries.length && s4?.top3Cards?.length
          ? `<div class="rep-vote-list">${s4.top3Cards.map(card =>
              `<div class="rep-vote-item"><span>${card.rank}. ${esc(card.rawInput || card.title)}</span>${
                card.id === s4.selectedTop3Id ? `<strong>${t('已选', 'Selected')}</strong>` : ''}</div>`).join('')}</div>` : ''}
        ${renderPhotosGrid(s4?.boardPhotos || [], t('第04步白板', 'Step 04 Board'))}
      </section>

      <!-- CHAPTER 05 -->
      <section class="rep-section break-before">
        <div class="rep-sec-head">
          <h2><span class="rep-sec-num">05</span>${t('制作原型 · 原型展示板与迭代画廊 (5-1)', 'Prototype · Prototype Board & Iteration Gallery (5-1)')}</h2>
          <span class="rep-sec-badge">${s5?.confirmed ? t('✓ 已确认', '✓ Confirmed') : t('草稿', 'Draft')}</span>
        </div>
        <div class="rep-grid-2">
          <div class="rep-card"><strong>${t('原型用途', 'Prototype Purpose')}</strong><p>${esc(fieldVal(ws, 4, '原型用途') || '—')}</p></div>
          <div class="rep-card"><strong>${t('展示图与交互说明', 'Visual & Interaction Description')}</strong><p>${esc(fieldVal(ws, 4, '展示图说明') || '—')}</p></div>
        </div>
        ${
          safeImgSrc(heroProtoImg)
            ? `<figure class="rep-proto-hero">
                <img src="${safeImgSrc(heroProtoImg)}" alt="${t('最终选定原型图', 'Selected Final Prototype')}" />
                <div class="rep-proto-cap">
                  <span><strong>${t('最终输出原型（卡片 5-1）', 'Final Output Prototype (Card 5-1)')}</strong></span>
                  <span>${esc(heroProtoLabel)}</span>
                </div>
              </figure>`
            : ''
        }
        ${
          gallery.length > 1
            ? `<div style="font-size:9pt;font-weight:600;color:#64615b;margin:8px 0 4px">${t(`原型多轮迭代记录（共 ${gallery.length} 版）`, `Prototype Iteration History (${gallery.length} versions)`)}</div>
              <div class="rep-gallery-grid">
                ${gallery
                  .map((v) => {
                    const isSel = selectedVer && v.id === selectedVer.id;
                    return `<figure class="rep-gallery-item ${isSel ? 'selected' : ''}">
                      <img src="${safeImgSrc(v.dataUrl)}" alt="V${v.version}" />
                      <figcaption><strong>V${v.version}${isSel ? t(' · 最终选用', ' · Final') : ''}</strong><br/>${esc(v.note || `${v.scenario || ''} · ${v.style || ''}`)}</figcaption>
                    </figure>`;
                  })
                  .join('')}
              </div>`
            : ''
        }
        ${
          s5?.forma3dGallery?.length
            ? `<div style="font-size:9pt;font-weight:600;color:#64615b;margin:10px 0 4px">${t(`🧊 3D 实体建模原型记录（共 ${s5.forma3dGallery.length} 版 · 可导出 GLB / STL）`, `🧊 3D Modeling Prototypes (${s5.forma3dGallery.length} versions · GLB / STL export)`)}</div>
              <div class="rep-gallery-grid">
                ${s5.forma3dGallery
                  .map((v) => {
                    const isSel = s5.selectedForma3dId === v.id;
                    return `<figure class="rep-gallery-item ${isSel ? 'selected' : ''}">
                      <img src="${safeImgSrc(v.previewDataUrl)}" alt="3D V${v.version}" />
                      <figcaption><strong>3D V${v.version}${isSel ? t(' · 最终选用', ' · Final') : ''}</strong><br/>${esc(v.note || v.templateId || ('parts' in v ? 'Three.js' : 'Forma + Sand3D'))}</figcaption>
                    </figure>`;
                  })
                  .join('')}
              </div>`
            : ''
        }
        ${
          hasIllustratedStoryboard
            ? `<div class="rep-sb-section">
                <div class="rep-sb-head">
                  <div>${t('分镜故事板逐格原型', 'Sequential Storyboard Frames')}</div>
                  <span>${t(`共 ${storyboardFrames.length} 格独立场景图`, `${storyboardFrames.length} dedicated scene frames`)}</span>
                </div>
                <div class="rep-sb-grid">
                  ${storyboardFrames
                    .map((frame, idx) => {
                      const badge = String((typeof frame.index === 'number' ? frame.index : idx) + 1).padStart(2, '0');
                      const title = frame.title?.trim() || `${t('场景', 'Frame')} ${badge}`;
                      const desc = frame.desc?.trim() || '—';
                      return `<figure class="rep-sb-card">
                        <div class="rep-sb-media">
                          <span class="rep-sb-badge">${badge}</span>
                          ${
                            frame.dataUrl
                              ? `<img src="${safeImgSrc(frame.dataUrl)}" alt="${esc(title)}" />`
                              : `<div class="rep-sb-empty">${t('分镜图待生成', 'Scene pending')}</div>`
                          }
                        </div>
                        <figcaption class="rep-sb-body">
                          <strong>${esc(title)}</strong>
                          <p>${esc(desc)}</p>
                        </figcaption>
                      </figure>`;
                    })
                    .join('')}
                </div>
              </div>`
            : s5?.storyboardPanels?.length
              ? `<div class="rep-grid-3">
                  ${s5.storyboardPanels
                    .slice(0, 9)
                    .map(
                      (p, idx) => `<div class="rep-card"><strong>${idx + 1}. ${esc(p.title)}</strong><p>${esc(p.desc)}</p></div>`
                    )
                    .join('')}
                </div>`
              : ''
        }
        ${(() => {
          const pptSlides =
            (s5?.pptGallery && s5.pptGallery.length
              ? (s5.pptGallery.find((d) => d.id === s5.activePptId) || s5.pptGallery[s5.pptGallery.length - 1])?.slides
              : s5?.pptSlides) || [];
          if (!pptSlides.length) return '';
          return `<div class="rep-sb-section" style="margin-top:10px">
            <div class="rep-sb-head">
              <div>${t('演示方案 PPT 原型（16:9）', 'Pitch Deck Prototype Slides (16:9)')}</div>
              <span>${t(`共 ${pptSlides.length} 页`, `${pptSlides.length} slides`)}</span>
            </div>
            <div class="rep-sb-grid">
              ${pptSlides
                .map((sl, idx) => {
                  const badge = String(idx + 1).padStart(2, '0');
                  const img = safeImgSrc(sl.dataUrl);
                  const bullets = (sl.bullets || []).slice(0, 4).map((b) => `<li>${esc(b)}</li>`).join('');
                  return `<figure class="rep-sb-card">
                    <div class="rep-sb-media">
                      <span class="rep-sb-badge">${badge}</span>
                      ${img ? `<img src="${img}" alt="${esc(sl.title || `Slide ${badge}`)}" />` : `<div class="rep-sb-empty">${t('配图待生成', 'Visual pending')}</div>`}
                    </div>
                    <figcaption class="rep-sb-body">
                      <strong>${esc(sl.title || `${t('幻灯片', 'Slide')} ${badge}`)}</strong>
                      ${bullets ? `<ul style="margin:4px 0 0;padding-left:14px;font-size:8.5pt">${bullets}</ul>` : ''}
                    </figcaption>
                  </figure>`;
                })
                .join('')}
            </div>
          </div>`;
        })()}
        ${renderPhotosGrid(prototypeBoardPhotos(s5), t('第05步白板', 'Step 05 Board'))}
      </section>

      <!-- CHAPTER 06 -->
      <section class="rep-section rep-test-results">
        <div class="rep-sec-head">
          <h2><span class="rep-sec-num">06</span>${t('测试与迭代 · 反馈与改进 (6-1 / 6-2 / 6-3)', 'Test & Iterate · 4-Quadrant Feedback Grid & Roadmap (6-1)')}</h2>
          <span class="rep-sec-badge">${s6?.confirmed ? t('✓ 已确认', '✓ Confirmed') : t('草稿', 'Draft')}</span>
        </div>
        ${
          fieldVal(ws, 5, '测试目标') || fieldVal(ws, 5, '测试目的')
            ? `<div class="rep-card" style="margin-bottom:10px"><strong>${t('本轮测试目标', 'Testing Goal')}</strong><p>${esc(fieldVal(ws, 5, '测试目标') || fieldVal(ws, 5, '测试目的'))}</p></div>`
            : ''
        }
        <div class="rep-fg-grid">
          <div class="rep-fg pos"><strong>＋ ${t('亮点与认可 (Worked Well)', 'Likes / Worked Well')}</strong><p>${esc(fgPos).replaceAll('\n', '<br/>')}</p></div>
          <div class="rep-fg neg"><strong>－ ${t('问题与槽点 (Needs Change)', 'Constructive Criticism')}</strong><p>${esc(fgNeg).replaceAll('\n', '<br/>')}</p></div>
          <div class="rep-fg q"><strong>？ ${t('新疑问 (Questions)', 'Questions Raised')}</strong><p>${esc(fgQ).replaceAll('\n', '<br/>')}</p></div>
          <div class="rep-fg idea"><strong>✦ ${t('新点子与改进 (New Ideas)', 'New Ideas & Improvements')}</strong><p>${esc(fgIdea).replaceAll('\n', '<br/>')}</p></div>
        </div>
        ${observations && !Object.values(fg || {}).some(Boolean) ? `<p>${t('现场反馈', 'Observations')} · ${esc(observations)}</p>` : ''}
        ${improvements ? `<p><strong>${t('优先改进项', 'Improvements')}</strong> · ${esc(improvements)}</p>` : ''}
        ${renderPhotosGrid(s6?.boardPhotos || [], t('第06步白板', 'Step 06 Board'))}
      </section>

      <!-- AI EXECUTIVE SYNTHESIS & SUPPLEMENTAL FACTS -->
      ${
        aiMarkdownHtml || factsEntries.length
          ? `<section class="rep-section">
              <div class="rep-sec-head">
                <h2><span class="rep-sec-num">07</span>${t('综合阐述与完整项目总结正文', 'Executive Synthesis & Full Narrative Report')}</h2>
                <span class="rep-sec-badge tone-${esc(provenance.tone)}" data-report-source="${esc(provenance.source)}">${esc(provenance.badgeText)}</span>
              </div>
              ${
                factsEntries.length
                  ? `<div class="rep-grid-2" style="margin-bottom:12px">
                      ${factsEntries
                        .map(([k, v]) => `<div class="rep-card"><strong>${esc(k)}</strong><p>${esc(v)}</p></div>`)
                        .join('')}
                    </div>`
                  : ''
              }
              ${aiMarkdownHtml ? `<div class="rep-narrative">${aiMarkdownHtml}</div>` : ''}
            </section>`
          : ''
      }

      <!-- APPENDIX: WHITEBOARD & DISCUSSION LOGS -->
      ${
        allActivityLogs.length
          ? `<section class="rep-section">
              <div class="rep-sec-head">
                <h2><span class="rep-sec-num">📎</span>${t('附录 · 线下共创讨论纪要', 'Appendix · Offline Discussion Summaries')}</h2>
                <span class="rep-sec-badge">${allActivityLogs.length} ${t('条纪要', 'logs')}</span>
              </div>
              <div class="rep-grid-2">
                ${allActivityLogs
                  .map(
                    ({ stepNum, log }) => `<div class="rep-card">
                      <strong>${t(`第 0${stepNum} 步 · `, `Step 0${stepNum} · `)}${esc(log.title)}</strong>
                      <p>${esc(discussionExcerpt(log))}</p>
                    </div>`
                  )
                  .join('')}
              </div>
            </section>`
          : ''
      }

      <footer class="rep-footer">
        <span>${t('中国传媒大学 · 设计思维学院 · AIDT 设计思维工作坊', 'CUC School of Design Thinking · AIDT Design Thinking Workshop')} · ${esc(teamLabel)}</span>
        <span>Powered by WorkspaceX · ${dateStr}</span>
      </footer>
    </div>
  `;
}

export function buildIllustratedReportPdfHtml(ws: Workshop): string {
  const title = `${ws.title || 'AIDT'} · ${t('项目图文总结报告', 'Illustrated Project Summary Report')}`;
  return `<!doctype html>
<html lang="${isEn() ? 'en' : 'zh-CN'}">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>${REPORT_PDF_CSS}</style>
</head>
<body>
  ${buildIllustratedReportBodyHtml(ws)}
</body>
</html>`;
}
