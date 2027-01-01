import { describe, expect, it } from 'vitest';
import { workshopGuide } from '../web/workshopGuide';

type Snapshot = Parameters<typeof workshopGuide>[0];
const blank = (): Snapshot => ({ steps: Array.from({ length: 6 }, () => ({ fields: {} })) });

describe('workshop facilitation', () => {
  it('asks one concrete question in the requested language without changing a blank workshop', () => {
    const ws = blank();
    ws.steps.forEach((_, index) => {
      const zh = workshopGuide(ws, index, false);
      const en = workshopGuide(ws, index, true);
      expect(zh.question).toMatch(/^[^？]+？$/);
      expect(en.question).toMatch(/^[^?]+\?$/);
      expect(zh.action).not.toEqual(en.action);
      expect(zh.placeholder).not.toEqual(en.placeholder);
      expect(zh.source).toBe('');
      expect(JSON.stringify(en)).not.toMatch(/\p{Script=Han}/u);
    });
    expect(ws).toEqual(blank());
  });

  it('asks for the missing part of an experience before comparing or reviewing a proposition', () => {
    const ws = blank();
    const topic = ws.steps[0]!;
    const guide = () => workshopGuide(ws, 0, false);
    expect(guide().question).toContain('谁');
    topic.fields['目标用户'] = '通勤者';
    expect(guide().question).toContain('做什么');
    topic.fields['具体场景'] = '搭公交';
    expect(guide().question).toContain('哪一步');
    topic.fields['遇到的问题'] = '看不清站牌';
    topic.candidates = ['上次是怎样找站台的？'];
    expect(guide().question).toContain('带去访谈');
    topic.chosen = topic.candidates[0]!;
    expect(guide().action).toContain('确认');
    expect(workshopGuide(ws, 1, false).source).toBe('');
    topic.confirmed = true;
    expect(workshopGuide(ws, 1, false).source).toBe(topic.chosen);
    expect(guide().question).toBe('');
    topic.needsReview = true;
    expect(workshopGuide(ws, 1, false).source).toBe('');
    expect(guide().action).toContain('复核');
  });

  it('separates the interview plan from field evidence and never mixes participants', () => {
    const ws = blank();
    const interview = ws.steps[1]!;
    const guide = () => workshopGuide(ws, 1, false);
    expect(guide().action).toContain('访谈对象');
    interview.fields['访谈对象'] = '老人';
    expect(guide().action).toContain('访谈目标');
    interview.fields['想了解什么'] = '如何选车';
    expect(guide().action).toContain('拟定访谈提纲');
    interview.guideDraft = { 主要问题: '上次怎样选车？', 扩展问题: '当时看了哪些信息？' };
    expect(guide().action).toContain('确认提纲');
    interview.ready = true;
    const a = { id: 'a', selectedQuote: '我不知道', context: '', transcript: '完整录音', photoDataUrl: '图片数据' };
    const b = { id: 'b', selectedQuote: '', behavior: '绕着站台走了一圈', context: '' };
    interview.fields['一句原话'] = '旧引言';
    interview.fields['当时情境'] = '旧记录';
    interview.interviews = [a, b];
    interview.activeInterviewId = 'b';
    expect(guide().action).toContain('原话');
    interview.activeInterviewId = 'a';
    expect(guide().action).toContain('观察');
    interview.confirmed = true;
    const define = () => workshopGuide(ws, 2, false);
    expect(define().source).toBe('');
    expect(define().action).toContain('补齐证据');
    a.context = '在站台反复读站牌';
    expect(define().source).toBe('“我不知道”，在站台反复读站牌');
    expect(define().action).toContain('提炼画像');
    ws.steps[2]!.fields['核心需求'] = '看清站牌';
    expect(define().action).toContain('生成画像');
    interview.interviews = [];
    expect(define().source).toBe('“旧引言”，旧记录');
  });

  it('reviews the persona before the open question, then distinguishes drafts, votes and selection', () => {
    const ws = blank();
    const definition = ws.steps[2]!;
    const guide = () => workshopGuide(ws, 2, false);
    definition.personaChosen = '通勤者';
    expect(guide().question).toContain('依据');
    definition.personaConfirmed = true;
    expect(guide().question).toContain('如何');
    definition.hmwOriginal = '我们如何帮助通勤者看清站牌？';
    expect(guide().question).toContain('哪个版本');
    definition.hmwChoice = definition.hmwOriginal;
    definition.confirmed = true;
    const idea = ws.steps[3]!;
    const ideate = () => workshopGuide(ws, 3, false);
    expect(ideate().source).toBe(definition.hmwChoice);
    expect(ideate().action).toContain('第一个点子');
    idea.ideas = { phase: 'sketch', sketches: ['语音报站'] };
    expect(ideate().question).toContain('还能怎么做');
    idea.ideas = { phase: 'vote', sketches: [] };
    expect(ideate().action).toContain('投票');
    idea.top3Cards = ['大字站牌', '语音报站', '站台图'].map((title, rank) => ({
      id: title, title, rank, source: '', description: '', usageScenario: '', hmwFit: '', validationGoal: '',
    }));
    expect(ideate().action).toContain('选一个');
    idea.selectedTop3Id = '语音报站';
    expect(ideate().action).toContain('确认');
    idea.confirmed = true;
    expect(workshopGuide(ws, 4, false).source).toBe('语音报站');
  });

  it('follows the selected ideation round even when the team revisits a previous activity', () => {
    const ws = blank();
    const idea = ws.steps[3]!;
    expect(workshopGuide(ws, 3, false, 'converge').action).toContain('投票');
    idea.ideas = { phase: 'vote', sketches: ['大字站牌', '语音报站', '站台图'] };
    expect(workshopGuide(ws, 3, false).action).toContain('投票');
    expect(workshopGuide(ws, 3, false, 'crazy8').action).toContain('画');
    expect(workshopGuide(ws, 3, false, 'brainstorm').question).toContain('同伴');
    expect(workshopGuide(ws, 3, true, 'scamper').question).toContain('remove');
    expect(workshopGuide(ws, 0, false, 'converge')).toEqual(workshopGuide(ws, 0, false));
    idea.confirmed = true;
    expect(workshopGuide(ws, 3, true, 'crazy8').question).toBe('');
  });

  it('separates a prototype, a suggested test goal, a recorded observation and a decision', () => {
    const ws = blank();
    const prototype = ws.steps[4]!;
    const guide = () => workshopGuide(ws, 4, false);
    expect(guide().action).toContain('动作');
    prototype.fields['原型用途'] = '听到来车提醒';
    expect(guide().action).toContain('制作');
    prototype.storyboardFrames = [{ dataUrl: '图片数据' }];
    expect(guide().action).toContain('说明');
    prototype.fields['展示图说明'] = '播放按钮';
    expect(guide().action).toContain('确认');
    prototype.confirmed = true;
    const test = ws.steps[5]!;
    const testGuide = () => workshopGuide(ws, 5, false);
    expect(testGuide().source).toBe('听到来车提醒');
    test.fields['测试目标'] = '能否独立播放？';
    test.ready = false;
    expect(testGuide().action).toContain('目标');
    test.ready = true;
    expect(testGuide().question).toContain('看到或听到');
    test.fields['现场反馈'] = '找不到按钮';
    expect(testGuide().question).toContain('哪一格');
    test.feedbackGrid = { positive: '', negative: '找不到按钮', question: '', newIdea: '' };
    expect(testGuide().question).toContain('最先改');
    test.fields['本轮改进'] = '放大按钮';
    expect(testGuide().action).toContain('确认');
    expect(workshopGuide(ws, 5, false, 7).action).toContain('目标');
    expect(workshopGuide(ws, 5, false, 8).question).toContain('哪一格');
    for (const [index, step] of ws.steps.entries()) {
      step.confirmed = true;
      expect(workshopGuide(ws, index, true).question).toBe('');
    }
  });
});
