import type { StepState } from './types';

export type TestCard = 7 | 8 | 9;
export type TestGrid = NonNullable<StepState['feedbackGrid']>;
export const quadrantKeys = ['positive', 'negative', 'question', 'newIdea'] as const;

export function quadrantLabels(translate: (zh: string, en: string) => string) {
  return {
    positive: translate('+ 有效亮点', '+ Worked well'),
    negative: translate('△ 操作卡点', '△ Friction'),
    question: translate('? 用户疑问', '? Questions'),
    newIdea: translate('✦ 新点子', '✦ Ideas'),
  };
}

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
