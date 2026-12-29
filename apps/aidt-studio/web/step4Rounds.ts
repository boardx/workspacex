import { t } from './i18n';
import type { StepState } from './types';

export type Step4Stage = 'crazy8' | 'brainstorm' | 'scamper' | 'converge';

// Saved activities carry a localized title. Rounds may be repeated or run out of order.
export function activityRound(title: string): number | undefined {
  const numbered = /第\s*([123])\s*轮|\bRound\s*([123])\b/i.exec(title);
  if (numbered) return Number(numbered[1] || numbered[2]);
  if (/Crazy\s*8/i.test(title)) return 1;
  if (/SCAMPER/i.test(title)) return 3;
  if (/30\s*分钟|便利贴|IDEO|sticky[ -]note/i.test(title)) return 2;
}

export function step4Progress(step: Pick<StepState, 'activityLogs' | 'crazy8Sheets' | 'selectedTop3Id'>) {
  const rounds = new Set(step.activityLogs?.map(log => activityRound(log.title)));
  return {
    r1Done: rounds.has(1) || Boolean(step.crazy8Sheets?.length),
    r2Done: rounds.has(2),
    r3Done: rounds.has(3),
    convDone: Boolean(step.selectedTop3Id),
  };
}

export function step4Subtasks(st: StepState) {
  const { r1Done, r2Done, r3Done, convDone: hasSelected } = step4Progress(st);
  const tasks = [
    {
      stage: 'crazy8',
      label: t('Crazy 8s · 18 分钟', 'Crazy 8s · 18 min'),
      done: r1Done,
      action: t(
        '8 分钟每人静默画出 8 个点子草图，再轮流讲解并上传本轮草图照片。',
        '8 minutes silent sketching (8 ideas each), then share and upload your sketch photo.'
      ),
      showTimer: true,
      timerLabel: t('⏱ 开启第 1 轮（8 分钟静默 + 10 分钟分享）', '⏱ Start Round 1 (8m Sketch + 10m Share)'),
    },
    {
      stage: 'brainstorm',
      label: t('集体风暴 · 30 分钟', 'Brainstorm · 30 min'),
      done: r2Done,
      action: t(
        '30 分钟白板便利贴风暴（延迟评判、鼓励狂野、延伸他人点子），完成后拍照上传。',
        '30-min whiteboard brainstorm (defer judgment, build on others), then upload photo.'
      ),
      showTimer: true,
      timerLabel: t('🎙 开启第 2 轮 30 分钟风暴', '🎙 Start Round 2 Brainstorm (30m)'),
    },
    {
      stage: 'scamper',
      label: t('SCAMPER · 10 分钟可选', 'SCAMPER · Optional 10 min'),
      done: r3Done,
      action: t(
        '用 SCAMPER 7 维度升级高潜力点子（可选），或直接跳过进入线下投票 Top 3。',
        'Push top ideas further with SCAMPER (optional), or skip straight to Top-3 voting.'
      ),
      showTimer: true,
      timerLabel: t('🎙 开启第 3 轮 SCAMPER（10 分钟）', '🎙 Start Round 3 SCAMPER (10m)'),
    },
    {
      stage: 'converge',
      label: t('投票 Top 3', 'Top 3 vote'),
      done: hasSelected,
      action: hasSelected
        ? t(
            '已选定推进原型的最佳点子！核对右侧点子卡片无误后，点击下方「确认本步成果」进入第 05 步。',
            'Top idea selected! Review on the right and click Confirm below to enter Step 05.'
          )
        : st.ideas.requiresVoteNotes
          ? t('按投票排名填写 3 条点子，生成卡片后选择 1 个进入原型制作。', 'Enter your top 3 ideas in vote order and pick one to prototype.')
          : t(
            '按投票排名填写 3 条点子，或上传前三名合照。生成卡片后选定 1 个点子。',
            'Enter three ideas in vote order or upload one photo of the top three. Create the cards and pick one.'
          ),
      showTimer: !hasSelected,
      timerLabel: t('🔊 语音提醒小组线下投票 Top 3', '🔊 Speak Top-3 Voting Reminder'),
    },
  ] as const;
  return tasks.map(task => ({ ...task, id: 's4-' + task.stage }));
}
