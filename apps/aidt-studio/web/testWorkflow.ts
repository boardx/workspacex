import { t } from './i18n';
import { assignmentRows } from './testRecords';
import type { StepState, Workshop } from './types';

export type TestCard = 7 | 8 | 9;
export type TestGrid = NonNullable<StepState['feedbackGrid']>;
export const quadrantKeys = ['positive', 'negative', 'question', 'newIdea'] as const;
type Drafts = Record<string, string>;

type TestStep = Pick<StepState, 'fields'> & Partial<Pick<StepState, 'feedbackGrid' | 'confirmed' | 'ready'>>;
export function testProgress(st: TestStep, checklistSaved = false) {
  const goal = st.fields['测试目标']?.trim() || '';
  const improvements = st.fields['本轮改进']?.trim() || st.fields['优先改进项']?.trim() || '';
  const feedback = quadrantKeys.some(k => st.feedbackGrid?.[k]?.trim());
  // The desktop engine can prefill a suggestion from the selected idea before testing starts.
  const goalSaved = Boolean(goal && (st.ready !== false || checklistSaved || feedback));
  const latest: TestCard = st.confirmed ? 9 : !goalSaved ? 7 : feedback ? 9 : 8;
  return { goal, feedback, improvements, latest, complete: Boolean(goal && feedback && improvements) };
}

export function testTasks(st: StepState, checklistSaved: boolean) {
  const { latest, improvements } = testProgress(st, checklistSaved);
  return [
    {
      id: 's6-goal', label: t('测试问题清单', 'Test Checklist'), done: latest >= 8,
      action: t('写下这轮测试最想验证的一个问题，核对右侧清单。', 'Set one testing goal and review the checklist.'),
    },
    {
      id: 's6-feedback', label: t('四格反馈表', 'Feedback Grid'), done: latest >= 9,
      action: t('邀请用户试用原型，记录真实的操作和原话。只填写有观察依据的格子。', 'Observe a participant using the prototype. Fill only the quadrants supported by evidence.'),
      showTimer: true, timerLabel: t('🎙 10 分钟录音 · 与任务计时分开', '🎙 10-min recording · separate from task timer'),
    },
    {
      id: 's6-confirm', label: t('迭代记录卡', 'Iteration Record'), done: Boolean(st.confirmed),
      action: st.confirmed ? t('测试与迭代已确认。', 'Testing and iteration confirmed.')
        : improvements ? t('核对本轮改进项，确认本步成果后进入第 07 步。', 'Review the improvements and confirm this step to continue to the report.')
          : t('根据测试发现，写下优先改进的具体动作。', 'Choose specific improvements based on the test evidence.'),
    },
  ];
}

export function testView(ws: Workshop, drafts: Drafts) {
  const st = ws.steps[5];
  const ideas = ws.steps[3];
  const prototype = ideas?.top3Cards?.find(item => item.id === ideas.selectedTop3Id)?.title?.trim();
  const purpose = ws.steps[4]?.fields?.['原型用途']?.trim();
  const progress = testProgress(st, Boolean(ws.artifacts.saved[7]));
  const prefix = `s6-${ws.id}-`;
  const keys = { 7: ['goal'], 8: [...quadrantKeys, 'timing', 'startedAt'], 9: ['improvements', 'plan'] } as const;
  type Key = typeof keys[TestCard][number];
  const dirty = (card: TestCard) => keys[card].some(key => drafts[prefix + key] !== undefined);
  // A chat reply can advance the workflow while a form is still being edited.
  // Keep that form reachable until the user saves or reverts its own fields.
  const editing = !st.confirmed && ([7, 8, 9] as const).find(card => card <= progress.latest && dirty(card));
  const requested = Number(drafts[prefix + 'card']);
  const card: TestCard = editing || ((requested === 7 || requested === 8) && requested <= progress.latest ? requested : progress.latest);
  const original = (key: Key) => {
    if (key === 'timing') return st.fields['测试计时'] || '';
    if (key === 'startedAt') return '';
    if (key === 'plan') return st.fields['迭代分工'] || '';
    return key === 'goal' || key === 'improvements' ? progress[key] : st.feedbackGrid?.[key] || '';
  };
  return {
    ...progress, card, original, prototype, purpose,
    value: (key: Key) => drafts[prefix + key] ?? original(key),
    update(key: Key, value: string) {
      if (value.trim() === original(key).trim()) delete drafts[prefix + key];
      else drafts[prefix + key] = value;
    },
    get startedAt() { return Number(drafts[prefix + 'startedAt']) || 0; },
    set startedAt(timestamp: number) {
      if (timestamp) drafts[prefix + 'startedAt'] = String(timestamp);
      else delete drafts[prefix + 'startedAt'];
    },
    extraFields() {
      const key = card === 8 ? 'timing' : 'plan';
      const value = drafts[prefix + key];
      return value === undefined ? {} : { fields: { [key === 'timing' ? '测试计时' : '迭代分工']: value } };
    },
    dirty: () => dirty(card),
    select(next: TestCard) { drafts[prefix + 'card'] = String(next); },
    saved() {
      for (const key of keys[card]) delete drafts[prefix + key];
      delete drafts[prefix + 'card'];
    },
  };
}

export type TestSave =
  | { action: 'update_field'; key: '测试目标'; value: string }
  | ({ action: 'save_feedback_grid'; testGoal: string; improvements?: string; fields?: Partial<Record<'测试计时' | '迭代分工', string>> } & TestGrid)
  | { action: 'confirm_step'; artifacts: Array<{ index: number; html: string }> };

// Card 6-3 already exists before the first improvement is entered. A nonempty
// HTML string alone cannot tell us whether a later sync actually replaced it.
export function iterationMatches(st: StepState, html?: string | null) {
  if (!html?.trim()) return false;
  const card = new DOMParser().parseFromString(html, 'text/html');
  const expected = st.fields['本轮改进']?.trim() ||
    (st.fields['优先改进项'] ?? st.fields['结论与下一步'] ?? '').trim();
  if (card.querySelector('.now [data-field]')?.textContent?.trim() !== expected) return false;
  const plan = st.fields['迭代分工'];
  const rows = card.querySelectorAll('.test-plan-table tbody tr');
  if (!rows.length) return !plan; // Existing cards predate assignment rows.
  return assignmentRows(plan).every((row, i) => row.every((value, j) => {
    const text = rows[i]?.querySelectorAll('td')[j]?.textContent;
    return value ? text === value : text === '待安排' || text === 'Unassigned';
  }));
}

export function verifyIteration(st: StepState, html?: string | null) {
  if (!iterationMatches(st, html)) {
    throw new Error(t('卡片内容与本次测试不一致，请检查后重试。', 'The cards do not match this test. Check the result and retry.'));
  }
}

function cardsMatch(ws: Workshop, change: TestSave, cards: number[]) {
  if (!cards.every(i => ws.artifacts?.saved?.[i]?.trim())) return false;
  if (change.action === 'confirm_step') return iterationMatches(ws.steps[5], ws.artifacts?.saved?.[9]);
  if (!cards.length) return true;
  const card = (index: TestCard) => new DOMParser().parseFromString(ws.artifacts.saved[index]!, 'text/html');
  if (change.action === 'update_field') return card(7).querySelector('.context [data-field]')?.textContent === change.value;
  if (cards.includes(9) && !iterationMatches(ws.steps[5], ws.artifacts.saved[9])) return false;
  if (!cards.includes(8)) return true;
  const feedback = card(8);
  const timing = change.fields?.['测试计时'];
  if (timing !== undefined && (feedback.querySelector('.test-task-time')?.textContent ?? '') !== timing) return false;
  const grid = feedback.querySelectorAll('.feedback [data-field]');
  return quadrantKeys.every((k, i) => grid[i]?.textContent === change[k]);
}

/** Ignore successful HTTP responses that did not apply the requested operation. */
export function verifyTestSave(id: string, ws: Workshop, change: TestSave, cards: number[] = []) {
  const st = ws?.steps?.[5];
  if (ws?.id === id && st && cardsMatch(ws, change, cards)) {
    const progress = testProgress(st);
    if (change.action === 'confirm_step' && st.confirmed && progress.complete) {
      verifyIteration(st, change.artifacts.find(card => card.index === 9)?.html);
      return;
    }
    if (change.action === 'update_field' && progress.goal === change.value) return;
    if (change.action === 'save_feedback_grid' && progress.goal === change.testGoal &&
        quadrantKeys.every(k => st.feedbackGrid?.[k] === change[k]) &&
        Object.entries(change.fields ?? {}).every(([key, value]) => (st.fields[key] ?? '') === value) &&
        (change.improvements === undefined || progress.improvements === change.improvements)) return;
  }
  throw new Error(t('未能核实本次保存，请检查后重试。', 'Could not verify the save. Check the result and retry.'));
}
