import { t } from './i18n';
import type { WorkshopReport } from './types';

export type ReportOperation = 'save' | 'confirm' | 'archive';

export function reportState(report: WorkshopReport | null | undefined, dirty = false) {
  const generated = Boolean(report?.markdown?.trim());
  const confirmed = generated && Boolean(report?.confirmed) && !dirty;
  // Older versions only offered one "confirm and archive" action.
  return { generated, confirmed, archived: confirmed && report?.archived !== false };
}

export function reportChange(report: WorkshopReport, markdown: string, operation: ReportOperation) {
  if (!markdown.trim()) throw new Error(t('请先填写报告正文。', 'Enter the report text first.'));
  const changed = report.markdown !== markdown;
  if (operation === 'save' && !changed) return null;
  if (operation === 'archive' && !reportState(report, changed).confirmed) {
    throw new Error(t('请先确认当前报告。', 'Confirm the current report first.'));
  }
  return {
    markdown,
    userEdited: changed || Boolean(report.userEdited),
    confirmed: operation !== 'save',
    archived: operation === 'archive',
  };
}

export function reportSubtasks(report: WorkshopReport, dirty: boolean, factsComplete: boolean) {
  const { generated, confirmed } = reportState(report, dirty);
  return [
    {
      id: 's7-facts',
      label: t('补充报告资料', 'Add Details'),
      done: factsComplete || generated,
      action: t(
        '回顾前 6 步成果，补充团队分工、实施进展或成效证据（暂无可点「标为待补」）。',
        'Review Steps 01–06 and add team roles, pilot progress, or evidence (or mark TBD).'
      ),
    },
    {
      id: 's7-gen',
      label: t('生成六章图文报告', 'Generate Report'),
      done: generated,
      action: t('点击下方「快速整合全部产物」，汇总全流程成果。', 'Use Fast Assemble to bring the six chapters together.'),
    },
    {
      id: 's7-confirm',
      label: t('确认报告', 'Confirm Report'),
      done: confirmed,
      action: t(
        '审阅右侧报告，点击「确认报告」完成本步。可按需归档或下载 PDF。',
        'Review the report and select Confirm Report to finish this step. Archiving and downloading are optional.'
      ),
    },
  ];
}

export function reportButtons(report: WorkshopReport, editing: boolean, dirty: boolean, packageAvailable = false) {
  const { generated, confirmed, archived } = reportState(report, dirty);
  const action = (id: string, label: string, style = '', disabled = false) =>
    `<button id="rep-${id}" type="button" class="${style}" style="padding:6px 11px;font-size:12.5px" ${disabled ? 'disabled' : ''}>${label}</button>`;
  return [
    generated && action('confirm', confirmed ? t('✓ 已确认', '✓ Confirmed') : t('确认报告', 'Confirm Report'), 'primary', confirmed),
    confirmed && action('archive', archived ? t('✓ 已归档', '✓ Archived') : t('归档报告', 'Archive Report'), '', archived),
    action('pdf', generated ? t('导出完整报告 PDF', 'Export report PDF') : t('导出当前卡片 PDF', 'Export current cards PDF'), 'accent'),
    generated && action('toggle', editing ? t('切换 PDF 预览', 'PDF Preview') : t('编辑 Markdown', 'Edit MD')),
    editing && action('save', t('保存修改', 'Save changes'), '', !dirty),
    editing && action('revert', t('撤销修改', 'Revert changes'), 'ghost', !dirty),
    generated && action('md', t('导出 .md', 'Export .md')),
    generated && packageAvailable && action('package', t('正文和原型图 .zip', 'Markdown + prototype .zip')),
    confirmed && action('home', t('返回总览', 'Overview')),
  ].filter(Boolean).join('');
}

export function confirmationTime(report: WorkshopReport) {
  const date = Date.parse(report.confirmedAt ?? '');
  return report.confirmed && Number.isFinite(date) ? t('确认于 ', 'Confirmed on ') + new Date(date).toLocaleString() : '';
}

export function reportStatus(report: WorkshopReport, dirty: boolean) {
  const { generated, confirmed, archived } = reportState(report, dirty);
  if (dirty) return t('正文已修改，请重新确认报告。', 'The report has changed. Confirm this version when ready.');
  if (archived) return t('✓ 报告已确认并归档。', '✓ Report confirmed and archived. ') + confirmationTime(report);
  if (confirmed) return t('✓ 报告已确认，文件导出状态单独显示。', '✓ Report confirmed. File exports are tracked separately. ') + confirmationTime(report);
  if (generated && report.needsReview) return t(
    '创意、原型或测试资料已变化，原报告正文已保留。请核对或重新生成后确认报告。',
    'Workshop details changed. Your report text was kept. Review or regenerate the report before confirming.'
  );
  if (generated) return t('请审阅报告并点击「确认报告」完成本步。', 'Review the report and select Confirm Report to finish.');
  return t('已汇总第 01–06 步图文产物。请核对并补充资料，再选择左侧「快速整合全部产物」。',
    'Review the illustrated outputs from Steps 01–06, add details, then select Fast Assemble.');
}

/** Keep the editor mounted during typing, including IME composition. */
export function updateReviewProgress(app: HTMLElement, report: WorkshopReport, dirty: boolean) {
  const tasks = reportSubtasks(report, dirty, true);
  const done = tasks.filter(task => task.done).length;
  const confirmed = tasks.at(-1)!.done;
  const badge = app.querySelector('#report-task-dock .task-strip-badge');
  if (badge) {
    badge.classList.toggle('is-all-done', done === tasks.length);
    badge.textContent = `${t('本步任务', 'Tasks')} ${done}/${tasks.length}`;
  }
  const pill = app.querySelector('[data-rep-subtask-id="s7-confirm"]');
  if (pill) {
    pill.classList.toggle('done', confirmed);
    pill.classList.toggle('current', !confirmed);
    const dot = pill.querySelector('.fp-dot');
    if (dot) dot.textContent = confirmed ? '✓' : '●';
  }
}
