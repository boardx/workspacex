import { legacyInterviewEvidence } from './legacyInterview';
import { testProgress, type TestCard } from './testProgress';
import type { Step4Stage } from './step4Rounds';
import type { InterviewRecord, StepState } from './types';

// The browser, desktop Studio and the cloud facilitator read the same saved
// workshop. Do not depend on a browser locale, card HTML or model availability.
type Evidence = Pick<InterviewRecord, 'selectedQuote' | 'behavior' | 'context'>;
type GuideStep = Pick<StepState, 'fields'> & Partial<Pick<StepState,
  'confirmed' | 'needsReview' | 'ready' | 'canConfirm' | 'chosen' | 'candidates' |
  'guideDraft' | 'personaChosen' | 'personaConfirmed' | 'hmwOriginal' |
  'hmwChoice' | 'top3Cards' | 'customPrototypeImage' | 'feedbackGrid'
>> & {
  activeInterviewId?: string | null;
  interviews?: (Evidence & { id: string })[];
  personaCandidates?: unknown[];
  selectedTop3Id?: string | null;
  ideas?: Pick<StepState['ideas'], 'sketches' | 'phase'>;
  storyboardFrames?: { dataUrl?: string | null }[];
  prototypeGallery?: unknown[];
  forma3dGallery?: unknown[];
};
type GuideWorkshop = { steps: GuideStep[]; artifacts?: { saved: (string | null)[] } };

function observation(row: Evidence) {
  return row.behavior?.trim() || row.context?.trim();
}

// Do not fall back to a legacy mirror when a different participant is active.
function participants(step: GuideStep) {
  if (step.interviews?.length) return step.interviews;
  return [{ id: '', ...legacyInterviewEvidence({ fields: step.fields, discoveryPhoto: null }) }];
}

function excerpt(value?: string | null, limit = 80) {
  const text = value?.trim().replace(/\s+/g, ' ') || '';
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}

function sourceFor(prev: GuideStep | undefined, index: number, en: boolean) {
  if (!prev?.confirmed || prev.needsReview) return '';
  switch (index) {
    case 1: return excerpt(prev.chosen);
    case 2: {
      // Never pair a quote with a different participant's observation. Older
      // workshops have one record stored in fields, newer ones mirror it there.
      const row = participants(prev).find(r => r.selectedQuote?.trim() && observation(r));
      if (!row) return '';
      return '“' + excerpt(row.selectedQuote, 42) + '”' + (en ? ' — ' : '，') + excerpt(observation(row), 42);
    }
    case 3: return excerpt(prev.hmwChoice);
    case 4: {
      const selected = prev.top3Cards?.find(card => card.id === prev.selectedTop3Id);
      return excerpt(selected?.rawInput || selected?.title || prev.fields['一句话点子']);
    }
    case 5: return excerpt(prev.fields['原型用途'] || prev.fields['展示图说明']);
    default: return '';
  }
}

/** Give the team one actionable prompt without adding examples to the workshop. */
export function workshopGuide(ws: GuideWorkshop, index: number, en: boolean, round?: Step4Stage | TestCard) {
  const step = ws.steps[index];
  const source = sourceFor(ws.steps[index - 1], index, en);
  const t = (zh: string, english: string) => en ? english : zh;
  const prompt = (action: string, question: string, placeholder = '') =>
    ({ action, question, placeholder, source });
  if (!step) return prompt('', '');
  const field = (key: string) => step.fields[key]?.trim();
  if (step.confirmed && !step.needsReview) {
    return prompt(t('查看已确认的成果', 'View confirmed work'), '', t('可以提问或回看讨论', 'Ask a question or review the discussion'));
  }
  const review = (question: string) => prompt(
    step.needsReview ? t('复核并重新确认', 'Review and confirm again') : t('核对并确认成果', 'Review and confirm'),
    question, t('核对成果后点击确认', 'Check the work, then confirm')
  );

  switch (index) {
    case 0:
      if (step.chosen?.trim()) return review(t('这条命题能让你们去了解真实经历吗？', 'Can you investigate this question through a real experience?'));
      if (step.candidates?.length) return prompt(
        t('选定一个研究问题', 'Choose a research question'),
        t('哪个问题最值得带去访谈？', 'Which question would you take into an interview?'),
        t('可以补充限制，或写下「自拟命题：…」', 'Add a constraint or type “Custom proposition: …”'));
      if (!field('目标用户')) return prompt(
        t('确定要了解的人', 'Identify who to learn from'),
        t('回想最近一次经历，谁遇到了麻烦？', 'Think of a recent experience. Who ran into a difficulty?'),
        t('例如，第一次来借书的新生', 'For example, a student borrowing a book for the first time'));
      if (!field('具体场景')) return prompt(
        t('还原当时的场景', 'Describe the situation'),
        t('当时这个人正在做什么？', 'What was the person doing at the time?'),
        t('说说当时在哪里、在做什么', 'Describe the place and what was happening'));
      if (!field('遇到的问题')) return prompt(
        t('找出具体困难', 'Identify the difficulty'),
        t('事情进行到哪一步时遇到了困难？', 'At what point did things get difficult?'),
        t('写下你实际看到的困难', 'Describe the difficulty you observed'));
      return prompt(t('提出研究问题', 'Frame a question'),
        t('这段经历里还有什么值得问当事人？', 'What would you like to ask about this experience?'),
        t('自拟命题：…', 'Custom proposition: …'));
    case 1: {
      if (!step.ready) {
        if (!field('访谈对象')) return prompt(t('选择访谈对象', 'Choose a participant'),
          t('谁亲身经历过这个问题？', 'Who has experienced this problem firsthand?'),
          t('访谈对象：…', 'Interviewee: …'));
        if (!field('想了解什么')) return prompt(t('明确访谈目标', 'Set an interview goal'),
          t('关于上次经历，你最想了解哪个细节？', 'What detail of their last experience do you want to understand?'),
          t('想了解什么：…', 'Interview goal: …'));
        if (!step.guideDraft) return prompt(t('拟定访谈提纲', 'Draft the interview guide'),
          t('你想用哪一句话开始访谈？', 'What would you ask at the start of the interview?'),
          t('学生拟题：…', 'Student question: …'));
        return prompt(t('核对并确认提纲', 'Review the guide'),
          t('哪个问题能让对方讲出上次发生的事？', 'Which question invites them to tell you what happened last time?'),
          t('需要调整时，说明想追问的细节', 'Describe a follow-up you want to add'));
      }
      const rows = participants(step);
      const row = rows.find(r => r.id === step.activeInterviewId) || rows[0];
      if (!row?.selectedQuote?.trim()) return prompt(t('在发现卡记录受访者原话', 'Save a quote on the discovery card'),
        t('谈到这次困难时，受访者具体说了哪句话？', 'What exactly did the participant say about the difficulty?'),
        t('在访谈记录中选一句原话，或录入线下笔记', 'Select a quote or enter your field notes'));
      if (!observation(row)) return prompt(t('在发现卡补充现场观察', 'Add an observation to the discovery card'),
        t('说这句话时，你看到对方做了什么？', 'What did you see them do when they said this?'),
        t('在发现卡里记录可见的动作', 'Record the action on the discovery card'));
      return review(t('引言和观察来自同一位受访者吗？', 'Are the quote and observation from the same participant?'));
    }
    case 2:
      if (step.hmwChoice?.trim()) return review(t('这个问题给不同的解决办法留了空间吗？', 'Does the question leave room for different solutions?'));
      if (step.personaConfirmed) {
        if (step.hmwOriginal?.trim()) return prompt(t('选定设计问题', 'Choose a design question'),
          t('哪个版本最贴近画像里的真实需求？', 'Which version best reflects the need in the persona?'),
          t('比较原稿与改写，也可以自行修改', 'Compare the versions or edit your own'));
        return prompt(t('写下开放的设计问题', 'Write an open question'),
          t('我们如何帮助这位用户克服刚才的困难？', 'How might we help this person overcome the difficulty?'),
          t('我们如何能够帮助…在…时…？', 'How might we help … when …?'));
      }
      if (step.personaCandidates?.length || step.personaChosen) return prompt(t('对照证据核对画像', 'Check the persona'),
        t('画像中的哪项需求有原话或行为作依据？', 'Which need is supported by a quote or an observed action?'),
        t('指出哪项推测还需要核实', 'Identify an assumption that needs checking'));
      if (!source) return prompt(t('回到共情补齐证据', 'Review interview evidence'),
        t('第 02 步能确认哪一组原话和观察？', 'Which quote and observation can you confirm in Step 02?'),
        t('先在第 02 步保存并确认发现卡', 'Save and confirm a discovery card in Step 02'));
      if (field('核心需求') || field('核心痛点')) return prompt(t('生成画像并核对需求', 'Generate a persona and check the need'),
        t('对照生成的画像，哪一处和你的判断不同？', 'Which part of the generated persona differs from your interpretation?'),
        t('选择画像数量，生成后对照访谈', 'Choose how many personas to generate and check them against the interview'));
      return prompt(t('从访谈中提炼画像', 'Build a persona from the interview'),
        t('从这段原话和行为看，对方想做到什么？', 'What was this person trying to achieve?'),
        t('生成画像后，对照原话核对需求', 'Create a persona and check its needs against the quote'));
    case 3:
      // Studio lets a team revisit a round or go straight to voting. Chat
      // outside Studio has no selected round and follows the saved work.
      if (round === 'crazy8') return prompt(t('每人画出八个点子', 'Sketch eight ideas each'),
        t('第一格里，你想画出哪一种解决办法？', 'What approach will you sketch in the first box?'),
        t('画完后，用一句话介绍你的点子', 'Describe a sketch in one sentence'));
      if (round === 'brainstorm') return prompt(t('接着同伴的点子想', 'Build on a teammate’s idea'),
        t('在同伴的做法上加一个变化，还能怎样帮到用户？', 'How could a twist on a teammate’s idea help the user?'),
        t('写下你想补充的做法', 'Describe what you would add'));
      if (round === 'scamper') return prompt(t('改造一个已有点子', 'Adapt an existing idea'),
        t('选一个点子，去掉哪一步会让用户更轻松？', 'Which step could you remove to simplify an idea for the user?'),
        t('写下原来的点子和你想改的地方', 'Describe the original idea and one change'));
      if (step.selectedTop3Id) return review(t('这个点子回应了设计问题中的哪项需求？', 'Which need does this idea address?'));
      if (step.top3Cards?.some(card => card.title?.trim())) return prompt(t('选一个点子做原型', 'Pick an idea to prototype'),
        t('哪一个点子最值得让用户试一试？', 'Which idea is most worth testing with a user?'),
        t('比较三个点子，选一个继续', 'Compare the three ideas and choose one'));
      if (round === 'converge' || step.ideas?.phase === 'vote' || (step.ideas?.sketches?.length ?? 0) >= 3) return prompt(t('投票选出三个点子', 'Vote for three ideas'),
        t('小组最想尝试的三个不同点子是什么？', 'Which three distinct ideas does the team want to try?'),
        t('按投票排名填入三个点子', 'Enter the three ideas in vote order'));
      if (step.ideas?.sketches?.length) return prompt(t('换个角度再想一个点子', 'Try a different approach'),
        t('如果不能用刚才的办法，还能怎么做？', 'What else could work if you could not use the previous idea?'),
        t('写下一个不同的点子', 'Add a different idea'));
      return prompt(t('提出第一个点子', 'Suggest a first idea'),
        t('针对这个问题，能用什么办法让用户少走一步？', 'What could make this task one step easier?'),
        t('写一个具体做法，也可以先画草图', 'Describe one approach or start with a sketch'));
    case 4:
      if (!field('原型用途')) return prompt(t('确定原型要验证的动作', 'Choose an action to test'),
        t('你想让用户用这个原型完成哪一个动作？', 'What one action should someone try with this prototype?'),
        t('描述用户需要完成的动作', 'Describe the action you want to test'));
      if (!step.canConfirm && !(step.prototypeGallery?.length || step.forma3dGallery?.length ||
          step.customPrototypeImage || step.storyboardFrames?.some(frame => frame.dataUrl))) {
        return prompt(t('制作可试用的原型', 'Build a testable prototype'),
          t('用哪一张草图或画面就能演示这个动作？', 'Which sketch or screen would demonstrate the action?'),
          t('描述关键画面，或上传草图', 'Describe the key scene or upload a sketch'));
      }
      if (!field('展示图说明')) return prompt(t('说明原型的使用方式', 'Explain the prototype'),
        t('用户看到画面后，第一步应该做什么？', 'What should users do first when they see this?'),
        t('写下用户看到的提示和操作', 'Describe the cue and the action'));
      return review(t('展示板上的版本就是要交给用户试用的那一版吗？', 'Is this the version you want people to test?'));
    case 5: {
      const { latest, improvements } = testProgress(step, Boolean(ws.artifacts?.saved[7]));
      const card = typeof round === 'number' ? round : latest;
      if (card === 7) return prompt(
        t('设定一个测试目标', 'Set one test goal'),
        t('看到用户做出什么动作，就说明测试成功了？', 'What observable action would count as success?'),
        t('测试目标：用户能否独立完成…', 'Testing goal: Can the user complete … unaided?'));
      if (card === 8) return prompt(t('记录真实测试反馈', 'Record feedback'),
        field('现场反馈') ? t('刚才的观察属于反馈表的哪一格？', 'Where does this observation belong in the grid?')
          : t('用户试用时，你实际看到或听到了什么？', 'What did you see or hear during the test?'),
        t('按观察填写反馈表，没看到的可留空', 'Fill only the quadrants you have evidence for'));
      if (!improvements) return prompt(t('选定优先改进项', 'Prioritize an improvement'),
        t('根据这次反馈，下一版最先改哪一处？', 'Based on the feedback, what will you change first?'),
        t('本轮改进：…', 'Key improvements: …'));
      return review(t('这项改进能对应到哪一条现场反馈？', 'Which observation supports this change?'));
    }
    default: return prompt('', '');
  }
}
