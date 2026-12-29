import type { featuredPrototype } from './reportBuilder';
import { t } from './i18n';
import { showToast } from './ui';

const exporting = new Set<string>();
export const exportingReport = (id: string) => exporting.has(id);

/** Auto-download runs after the generation UI has already been replaced. */
export async function withReportExport(id: string, app: HTMLElement, run: () => Promise<void>) {
  if (exporting.has(id)) return;
  exporting.add(id);
  const controls = app.querySelectorAll<HTMLButtonElement>(
    '#rep-pdf:enabled, #rep-md:enabled, #rep-package:enabled, #btn-gen-ai:enabled, #btn-gen-fast:enabled'
  );
  controls.forEach(el => { el.disabled = true; });
  try {
    await run();
  } finally {
    exporting.delete(id);
    controls.forEach(el => { el.disabled = false; });
  }
}

type Featured = ReturnType<typeof featuredPrototype>;

export async function markdownPackage(text: string, image: Featured) {
  const match = /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/i.exec(image.heroProtoImg);
  if (!match) throw new Error(t('未找到可导出的原型图片。', 'No exportable prototype image.'));
  const { strToU8, zipSync } = await import('fflate');
  const path = 'images/prototype.' + match[1].toLowerCase();
  const version = image.selectedVer?.version;
  const alt = t('原型展示图', 'Prototype') + (version ? ' V' + version : '');
  const archive = zipSync({
    'report.md': strToU8(text.trimEnd() + '\n\n![' + alt + '](' + path + ')\n'),
    [path]: Uint8Array.from(atob(match[2]), c => c.charCodeAt(0)),
  }, { level: 0 });
  return new Blob([new Uint8Array(archive)], { type: 'application/zip' });
}

export async function downloadMarkdown(res: Response, title: string, image?: Featured) {
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || t(`导出 Markdown 失败 (${res.status})`, `Markdown export failed (${res.status})`));
  }
  const blob = await res.blob();
  const text = (await blob.text()).trimStart();
  if (!text || /^(text\/html|application\/(json|xhtml\+xml))\b/i.test(blob.type) ||
      /^<(?:!doctype\s+html|html|head|body)\b/i.test(text)) {
    throw new Error(t('没有收到有效的 Markdown 正文，请重新导出。', 'No valid Markdown was returned. Export the report again.'));
  }
  const url = URL.createObjectURL(image ? await markdownPackage(text, image) : blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title || 'AIDT'}-${t('项目报告', 'Project-Report')}.${image ? 'zip' : 'md'}`;
  a.style.display = 'none';
  document.body.appendChild(a);
  try {
    a.click();
    showToast(image ? t('已导出正文和原型图 (.zip)', 'Exported report and prototype (.zip)') : t('已导出 Markdown 项目报告 (.md)', 'Exported Markdown project report (.md)'));
  } finally {
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
