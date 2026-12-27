import { t } from './i18n';
import { showToast } from './ui';

const exporting = new Set<string>();
export const exportingReport = (id: string) => exporting.has(id);

/** Auto-download runs after the generation UI has already been replaced. */
export async function withReportExport(id: string, app: HTMLElement, run: () => Promise<void>) {
  if (exporting.has(id)) return;
  exporting.add(id);
  const controls = app.querySelectorAll<HTMLButtonElement>(
    '#rep-pdf:enabled, #rep-md:enabled, #btn-gen-ai:enabled, #btn-gen-fast:enabled'
  );
  controls.forEach(el => { el.disabled = true; });
  try {
    await run();
  } finally {
    exporting.delete(id);
    controls.forEach(el => { el.disabled = false; });
  }
}

export async function downloadMarkdown(res: Response, title: string) {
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
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title || 'AIDT'}-${t('项目报告', 'Project-Report')}.md`;
  a.style.display = 'none';
  document.body.appendChild(a);
  try {
    a.click();
    showToast(t('已导出 Markdown 项目报告 (.md)', 'Exported Markdown project report (.md)'));
  } finally {
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
