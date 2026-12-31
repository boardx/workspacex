import { researchCardLabel } from './templates';
import './researchGuidance.css';
import { t } from './i18n';
import type { StepState } from './types';
import { interviewRecords, isDiscoveryComplete } from './discoveryCards';
import { transcriptDraftKey } from './interviewGuidePanel';
import { escHtml as escapeHtml } from './activity';

export function discoveryUnlocked(ids: ReadonlySet<string>, workshopId: string, participant: string) {
  return ids.has(transcriptDraftKey(workshopId, participant));
}

export function researchSubtasks(idx: number, st: StepState, id: string, unlocked: ReadonlySet<string>) {
  if (idx === 0) {
    const hasPain = Boolean(
      st.candidates?.length ||
        st.chosen ||
        (st.fields['目标用户'] && st.fields['具体场景'] && st.fields['遇到的问题'])
    );
    return [
      {
        id: 's1-pain',
        label: t('梳理痛点背景', 'Frame Problem'),
        done: hasPain,
        action: t(
          '谁在做什么事，卡在了哪一步？可以一句话说完，也可以边聊边补充。',
          'Who was doing what, and where did they get stuck? Share a story or build it up as we talk.'
        ),
        showTimer: true,
        timerLabel: t('⏱ 5 分钟小组讨论 · 梳理痛点', '⏱ 5-Min Discussion · Frame Problem'),
      },
      {
        id: 's1-choose',
        label: t('选定设计命题', 'Pick Proposition'),
        done: Boolean(st.chosen),
        action: t(
          '对比下方 3 个候选命题，可语音补充想法重新迭代，选定 1 个最聚焦的命题。',
          'Compare the 3 candidate propositions below (iterate if needed) and pick the sharpest one.'
        ),
      },
      {
        id: 's1-confirm',
        label: t('确认 ', 'Confirm ') + researchCardLabel(0),
        done: Boolean(st.confirmed),
        action: t(
          '核对右侧 1-1 问题方向卡无误后，点击下方「确认本步成果」进入第 02 步。',
          'Review Card 1-1 on the right, then click Confirm below to enter Step 02.'
        ),
      },
    ];
  }
  if (idx === 1) {
    const interviews = interviewRecords(st);
    const hasInterviewData = interviews.some((r) =>
      Boolean(r.transcript?.trim() || r.selectedQuote?.trim() || r.behavior?.trim())
    );
    const doneCards = interviews.filter(isDiscoveryComplete).length;
    const offline = discoveryUnlocked(unlocked, id, st.activeInterviewId || interviews[0]?.id || 'int-1');

    return [
      {
        id: 's2-guide',
        label: t('制定访谈提纲', 'Draft interview guide'),
        done: Boolean(st.ready),
        action: t(
          '先明确采访对象与最想了解的问题，核对右侧 2-1 访谈提纲后点击「确认访谈提纲」。',
          'Define who to interview and what to learn, then confirm Card 2-1 before interviewing.'
        ),
        showTimer: true,
        timerLabel: t('⏱ 5 分钟小组讨论 · 制定访谈大纲', '⏱ 5-Min Brainstorm · Interview Guide'),
      },
      {
        id: 's2-interview',
        label: t('执行用户访谈', 'Run Interviews'),
        done: hasInterviewData || offline,
        action: t(
          '为当前受访者录入记录，或直接填写线下笔记。访谈下一位时再添加。',
          'Record this participant or enter offline notes. Add the next participant when ready.'
        ),
        showTimer: true,
        timerLabel: t('🎙 8 分钟录音访谈（实时转录）', '🎙 8-Min Live Interview Recording'),
      },
      {
        id: 's2-discovery',
        label: t('制作 ', 'Create ') + researchCardLabel(2),
        done: doneCards > 0,
        action: t(
          '核对用户引言和观察后保存 2-2 用户发现卡。照片可选。',
          'After the interview, save a quote and an observation to show Card 2-2 on the right. A photo is optional.'
        ),
      },
      {
        id: 's2-confirm',
        label: t('确认进入定义', 'Confirm & Next'),
        done: Boolean(st.confirmed),
        action: t(
          `右侧已汇总 ${doneCards} 张用户发现卡！可继续「+ 添加下一位」，或直接确认进入第 03 步。`,
          `${doneCards} Discovery Card(s) ready on the right. Add more interviewees or confirm for Step 03.`
        ),
      },
    ];
  }
  if (idx === 2) {
    const candLen = (st.personaCandidates || []).length;
    const isPersonaDone = Boolean(st.personaConfirmed || st.hmwChoice || st.confirmed);
    const variants = new Set([st.hmwOriginal, ...(st.hmwRewrites || [])].map(text => text?.trim()).filter(Boolean));
    return [
      {
        id: 's3-synth',
        label: t('综合用户画像', 'Synthesize Personas'),
        done: candLen > 0 || isPersonaDone,
        action: t(
          '基于第 02 步访谈洞察，一键综合出典型用户画像卡片（本阶段专注打磨用户画像）。',
          'Generate typical user personas from your Step 02 interview findings first.'
        ),
      },
      {
        id: 's3-refine',
        label: t('完善并确认画像', 'Refine Personas'),
        done: isPersonaDone,
        action: !candLen ? t('先生成画像。', 'Generate personas first.') : t(
          `逐张审阅下方平铺的 ${candLen} 位用户画像，生成或上传肖像、按需迭代，满意后再确认进入 HMW。`,
          'Review all personas below, generate/upload portraits and iterate any details, then confirm.'
        ),
        showTimer: true,
        timerLabel: t('🎙 5 分钟小组讨论 · 完善用户画像', '🎙 5-Min Discussion · Refine Personas'),
      },
      {
        id: 's3-hmw',
        label: t('定义 HMW 问题', 'Define HMW'),
        done: Boolean(st.hmwChoice),
        action: st.hmwOriginal
          ? t(`比较 ${variants.size} 个版本，选定一个。`, `Compare ${variants.size} versions and choose one.`)
          : t(
          '围绕已确认的用户画像，用「我们如何能够……」写出 HMW 原稿，可对比三个改写版本。',
          'Draft an open-ended "How might we..." challenge grounded in your confirmed personas.'
        ),
        showTimer: true,
        timerLabel: t('⏱ 5 分钟小组讨论 · 提炼 HMW', '⏱ 5-Min Discussion · Refine HMW'),
      },
      {
        id: 's3-confirm',
        label: t('确认定义成果', 'Confirm Step 03'),
        done: Boolean(st.confirmed),
        action: t(
          '用户画像卡（3-1）与 HMW 问题定义卡（3-2）已齐备，核对右侧无误后确认进入第 04 步。',
          'Persona Card (3-1) and HMW Card (3-2) are ready on the right. Confirm to enter Step 04.'
        ),
      },
    ];
  }
  return [];
}

export function researchIntro(idx: number, step: StepState, task: string) {
  if (idx === 1) {
    const current = step.confirmed ? t('已确认', 'Confirmed') : task;
    return `<p>${t('共情 · ', 'Empathize · ')}<strong>${escapeHtml(current)}</strong></p>
      <small>${t('制定提纲、执行访谈、制作用户发现卡，再确认进入定义。', 'Prepare the guide, interview, save discovery cards, then confirm to continue.')}</small>`;
  }
  if (step.hmwOriginal) return `<p>${step.hmwChoice ? t('已选定设计问题', 'Design question chosen')
    : t('比较原稿与改写，选定一个版本。', 'Compare the versions and choose a question.')}</p>`;
  return `<p>${step.personaConfirmed
    ? t('定义 2/2 · 围绕已确认的画像，写下「我们如何能够……」原稿。', 'Define 2/2 · Draft a “How might we…” question for your personas.')
    : t('定义 1/2 · 基于访谈综合画像，核对后进入设计提问。', 'Define 1/2 · Review interview-based personas before drafting your question.')}</p>`;
}

export function researchHistory(slot: HTMLElement, step: StepState) {
  const details = document.createElement('details');
  const title = document.createElement('summary');
  title.textContent = t('查看画像与设计提问讨论记录', 'View persona and question history');
  details.append(title, ...Array.from(slot.children));
  if (details.childElementCount > 1) slot.append(details);
  if (!step.confirmed || !step.hmwChoice) return;
  const final = document.createElement('p');
  final.textContent = (step.hmwChoice === step.hmwOriginal ? t('采用原稿 · ', 'Original · ') : t('定稿 · ', 'Final · ')) + step.hmwChoice;
  slot.append(final);
}
