export type ReportSourceKind =
  | 'local-llm'
  | 'cloud-llm'
  | 'template-fast'
  | 'template-fallback'
  | 'unknown';

export type ReportNoticeTone = 'ai' | 'fast' | 'warning' | 'neutral';

export interface ReportProvenanceInput {
  source?: unknown;
  model?: string | null;
  fallbackReason?: string | null;
  userEdited?: boolean;
}

export interface ReportSourceNotice {
  source: ReportSourceKind;
  badgeText: string;
  detailText: string;
  tone: ReportNoticeTone;
  isFallback: boolean;
}

export function normalizeReportSource(raw: unknown): ReportSourceKind {
  if (typeof raw !== 'string') return 'unknown';
  const normalized = raw.trim().toLowerCase().replace(/_/g, '-');
  if (
    normalized === 'local-llm' ||
    normalized === 'cloud-llm' ||
    normalized === 'template-fast' ||
    normalized === 'template-fallback'
  ) {
    return normalized;
  }
  return 'unknown';
}

export function formatReportSourceNotice(
  report: ReportProvenanceInput | null | undefined,
  lang: 'zh' | 'en' = 'zh'
): ReportSourceNotice {
  const source = normalizeReportSource(report?.source);
  const en = lang === 'en';
  const modelName = typeof report?.model === 'string' ? report.model.trim() : '';
  const modelSuffix = modelName ? ` · ${modelName}` : '';
  const edited = Boolean(report?.userEdited);
  const editedSuffix = edited ? (en ? ' · Edited' : ' · 已人工修订') : '';
  const editedNote = edited ? (en ? ' Includes manual revisions.' : '（已包含人工修订）') : '';

  switch (source) {
    case 'local-llm':
      return {
        source,
        tone: 'ai',
        isFallback: false,
        badgeText: en
          ? `Local Model${modelSuffix}${editedSuffix}`
          : `本地模型生成${modelSuffix}${editedSuffix}`,
        detailText: en
          ? `Synthesized locally${modelName ? ` with ${modelName}` : ''} from your Steps 01–06 artifacts.${editedNote}`
          : `由本地模型${modelName ? `（${modelName}）` : ''}基于第 01–06 步真实产物综合撰写。${editedNote}`,
      };

    case 'cloud-llm':
      return {
        source,
        tone: 'ai',
        isFallback: false,
        badgeText: en
          ? `Authorized Cloud Model${modelSuffix}${editedSuffix}`
          : `授权云模型生成${modelSuffix}${editedSuffix}`,
        detailText: en
          ? `Synthesized by authorized cloud model${modelName ? ` (${modelName})` : ''} from your Steps 01–06 artifacts.${editedNote}`
          : `由授权云模型${modelName ? `（${modelName}）` : ''}基于第 01–06 步真实产物综合撰写。${editedNote}`,
      };

    case 'template-fast':
      return {
        source,
        tone: 'fast',
        isFallback: false,
        badgeText: en
          ? `Fast Structured Template${editedSuffix}`
          : `快速结构化模板${editedSuffix}`,
        detailText: en
          ? `Directly assembled from your Steps 01–06 artifacts using the structured template (not written by an AI model).${editedNote}`
          : `由快速结构化模板根据第 01–06 步已录入产物直接汇编，未经大模型改写。${editedNote}`,
      };

    case 'template-fallback': {
      const reasonRaw =
        typeof report?.fallbackReason === 'string' ? report.fallbackReason.trim().toLowerCase() : '';
      const timedOut = reasonRaw.includes('timeout') || reasonRaw.includes('超时');
      const leadZh = timedOut
        ? '所选模型响应超时，未能返回有效报告正文'
        : '所选模型当前不可用或未返回有效报告正文';
      const leadEn = timedOut
        ? 'The selected model timed out before returning a valid report'
        : 'The selected model did not return a valid report';
      return {
        source,
        tone: 'warning',
        isFallback: true,
        badgeText: en
          ? `Model Unavailable · Structured Template Fallback${editedSuffix}`
          : `模型不可用 · 已回退结构化模板${editedSuffix}`,
        detailText: en
          ? `${leadEn}, so a structured template draft was generated from your Steps 01–06 artifacts. You can edit it directly or regenerate when the model is ready.${editedNote}`
          : `${leadZh}，系统已根据前 6 步真实产物生成结构化模板草稿。您可以直接在线编辑修订，或在模型就绪后重新生成。${editedNote}`,
      };
    }

    default:
      return {
        source: 'unknown',
        tone: 'neutral',
        isFallback: false,
        badgeText: en
          ? `Report Draft (Unmarked Source)${editedSuffix}`
          : `报告草稿（未标记来源）${editedSuffix}`,
        detailText: en
          ? `This report draft does not have a recorded generation source. You can review, edit, or regenerate it.${editedNote}`
          : `当前报告草稿未记录生成来源，可核对编辑或重新生成。${editedNote}`,
      };
  }
}

export function sanitizeReportLinkHref(href: unknown): string {
  if (typeof href !== 'string') return '#';
  const cleaned = href.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
  if (!cleaned) return '#';
  if (
    /^https?:\/\/[^\s<>"']+$/i.test(cleaned) ||
    /^mailto:[^\s<>"']+$/i.test(cleaned) ||
    cleaned.startsWith('#') ||
    (cleaned.startsWith('/') && !cleaned.startsWith('//')) ||
    cleaned.startsWith('./')
  ) {
    return cleaned;
  }
  return '#';
}

export function sanitizeReportImageSrc(src: unknown): string {
  if (typeof src !== 'string') return '';
  const cleaned = src.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
  if (!cleaned) return '';
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=%_-]+$/i.test(cleaned)) {
    return cleaned;
  }
  if (
    (cleaned.startsWith('/assets/') ||
      cleaned.startsWith('./assets/') ||
      cleaned.startsWith('/_aidt/assets/') ||
      cleaned.startsWith('/api/') ||
      cleaned.startsWith('/_aidt/api/')) &&
    !cleaned.includes('..') &&
    !/[\s<>"']/.test(cleaned)
  ) {
    return cleaned;
  }
  if (/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/[^\s<>"']*$/i.test(cleaned)) {
    return cleaned;
  }
  return '';
}

export function neutralizeUnsafeMarkdownLinks(markdown: string): string {
  const src = String(markdown ?? '');
  let out = '';
  let i = 0;
  while (i < src.length) {
    const isImg = src[i] === '!' && src[i + 1] === '[';
    if (isImg || src[i] === '[') {
      const closeBracket = src.indexOf(']', isImg ? i + 2 : i + 1);
      if (closeBracket !== -1 && src[closeBracket + 1] === '(') {
        let depth = 1;
        let j = closeBracket + 2;
        while (j < src.length && src[j] !== '\n' && depth > 0) {
          if (src[j] === '(') depth++;
          else if (src[j] === ')') depth--;
          j++;
        }
        if (depth === 0) {
          const rawDest = src.slice(closeBracket + 2, j - 1);
          const cleanDest = rawDest.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
          const isUnsafeScheme =
            /^(?:javascript|vbscript|file)\s*:/i.test(cleanDest) ||
            /^data\s*:\s*(?!image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=%_-]+(?:\s|$))/i.test(cleanDest);
          if (isUnsafeScheme) {
            out += `${src.slice(i, closeBracket + 1)}(#)`;
            i = j;
            continue;
          }
        }
      }
    }
    out += src[i];
    i++;
  }
  return out;
}

export function formatReportApiError(err: unknown, lang: 'zh' | 'en' = 'zh'): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const trimmed = raw.trim();
  const en = lang === 'en';
  if (/workshop_save_failed/i.test(trimmed)) {
    return en
      ? 'Could not save report changes to local storage. Your unsaved edits are still intact — please check disk space or permissions and try again.'
      : '报告保存失败（本地存储写入未完成），您当前编辑的内容已完整保留，请检查磁盘空间或权限后重试。';
  }
  if (!trimmed || /^request failed|^请求失败/i.test(trimmed)) {
    return en
      ? 'Report operation could not be saved. Your edits remain intact — please try again.'
      : '报告保存或生成未完成，当前编辑内容已保留，请稍后重试。';
  }
  return trimmed;
}
