import { test, expect, vi } from 'vitest';
import {
  buildIllustratedReportPdfHtml,
  computeReportStats,
  renderSafeMarkdown,
} from '../web/reportBuilder';
import {
  formatReportApiError,
  formatReportSourceNotice,
  normalizeReportSource,
  sanitizeReportImageSrc,
  sanitizeReportLinkHref,
} from '../web/reportProvenance';
import { buildCrazy8sPrintableHtml, buildCardPdfHtml } from '../web/templates';
import { ACTIVITY_SPEC_EN, getLang, setLang } from '../web/i18n';
import type { Workshop } from '../web/types';

function makeSyntheticWorkshop(): Workshop {
  return {
    id: 'ws-synthetic-1',
    title: '校园导航 <script>alert(1)</script> "测试"',
    teamName: '合成测试组',
    members: '成员A、成员B',
    createdAt: '2026-12-16T00:00:00Z',
    updatedAt: '2026-12-16T00:00:00Z',
    engine: { port: 11434, model: '' },
    steps: [
      { key: 's1', confirmed: true, ready: true, fields: { 目标用户: '在校大学生', 具体场景: '教学楼找教室', 遇到的问题: '指示牌不清晰', 本轮命题: '校园寻路优化' }, notes: [], boardPhotos: [] },
      { key: 's2', confirmed: true, ready: true, fields: { 访谈对象: '大一新生', 一句原话: '我经常走错楼层', 观察到的行为: '反复抬头看天花板指示牌', 当时情境: '早八上课前' }, notes: [], boardPhotos: [] },
      { key: 's3', confirmed: true, ready: true, hmwChoice: '我们如何帮助新生在 3 分钟内找到教室？', fields: { 画像名称: '小林', 核心需求: '快速定位', 核心阻碍: '楼层编号复杂', 期望结果: '准时上课' }, notes: [], boardPhotos: [] },
      { key: 's4', confirmed: true, ready: true, fields: { 一句话点子: 'AR 走廊箭头引导', 使用过程: '扫码选教室', 最想验证什么: '能否缩短寻路时间' }, notes: [], boardPhotos: [] },
      { key: 's5', confirmed: true, ready: true, fields: { 原型用途: '验证室内箭头清晰度', 展示图说明: '三页核心流程草图' }, notes: [], boardPhotos: [] },
      {
        key: 's6',
        confirmed: true,
        ready: true,
        fields: { 测试目标: '实测 5 名新生寻路耗时', 现场反馈: '箭头指引非常直观', 本轮改进: '增大转角提示字号' },
        notes: [],
        boardPhotos: [
          {
            id: 'bp-1',
            name: 'board "v1" <img onerror=alert(1)>.png',
            dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
            caption: '白板照片',
            uploadedAt: '2026-12-16T00:00:00Z',
          },
          {
            id: 'bp-evil',
            name: 'evil',
            dataUrl: 'javascript:alert(1)',
            caption: 'bad scheme',
            uploadedAt: '2026-12-16T00:00:00Z',
          },
        ],
        activityLogs: [
          {
            id: 'log-1',
            title: '复盘讨论',
            transcript: '',
            summary: 'A'.repeat(258) + '"&<script>x</script>',
            durationSec: 120,
            createdAt: '2026-12-16T00:00:00Z',
          },
        ],
      },
    ],
    artifacts: { saved: [true, true, true, true, true, true], html: [] },
    report: {
      confirmed: true,
      facts: { '2.1': '背景', '2.2': '分工' },
      markdown: '## 报告正文\n\n正常段落\n\n<script>alert("xss")</script>\n\n<img src=x onerror=alert(1)>',
    },
  } as unknown as Workshop;
}

test('report pairs each stored quote, observation and photo with its own participant', () => {
  setLang('zh');
  const ws = makeSyntheticWorkshop();
  const interview = (name: string, quote: string, behavior: string, img: string) => ({
    id: name, index: 1, interviewee: name, transcript: '不导出原始转写', quoteOptions: [], selectedQuote: quote,
    context: behavior, behavior, photoDataUrl: img,
  });
  ws.steps[1].interviews = [
    interview('小黄', '找不到路', '走错楼层', 'data:image/png;base64,AAAA'),
    interview('未完成', ' ', '等在站台', 'data:image/png;base64,DDDD'),
    interview('小林', '我在等车', '查看时间', 'data:image/png;base64,BBBB'),
  ];
  ws.steps[1].discoveryPhoto = 'data:image/png;base64,CCCC';
  const report = buildIllustratedReportPdfHtml(ws);
  expect(report).toMatch(/小黄[\s\S]*找不到路[\s\S]*走错楼层[\s\S]*AAAA[\s\S]*小林[\s\S]*我在等车[\s\S]*查看时间[\s\S]*BBBB/);
  expect(report).not.toContain('不导出原始转写');
  expect(report).not.toContain('data:image/png;base64,CCCC');
  expect(report).not.toContain('2-2 · 未完成');
  expect(report).not.toContain('data:image/png;base64,DDDD');
});

test('cover and footer use the local generation day and fall back to local today for legacy reports', () => {
  const ws = makeSyntheticWorkshop();
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2028, 0, 2, 0, 5));
    for (const generatedAt of [undefined, 'invalid']) {
      ws.report.generatedAt = generatedAt;
      expect(buildIllustratedReportPdfHtml(ws).match(/2028-01-02/g)).toHaveLength(2);
    }
    ws.report.generatedAt = new Date(2027, 11, 31, 0, 1).toISOString();
    expect(buildIllustratedReportPdfHtml(ws).match(/2027-12-31/g)).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

test('discussion appendix labels transcript excerpts and uses a plain summary only for missing transcripts', () => {
  setLang('zh');
  const ws = makeSyntheticWorkshop();
  const log = ws.steps[5].activityLogs![0];
  log.transcript = '  ' + '<原始记录> '.padEnd(259, '字') + '📚结尾';
  log.summary = '### **模型摘要**\n未核实的推断';
  const html = buildIllustratedReportPdfHtml(ws);
  expect(html).toContain('转写摘录 · &lt;原始记录&gt;');
  expect(html).toContain('📚…（已省略）');
  expect(html).not.toContain('未核实的推断');
  log.transcript = '  \n';
  const fallback = buildIllustratedReportPdfHtml(ws);
  expect(fallback).toContain('摘要摘录 · 模型摘要');
  expect(fallback).toContain('未核实的推断');
  expect(fallback).not.toContain('### **模型摘要**');
});

test('only the duplicate step 05 manual prototype is omitted from board photos and counts', () => {
  const ws = makeSyntheticWorkshop();
  const fifth = ws.steps[4];
  const manual = 'data:image/png;base64,AAAA';
  const other = 'data:image/png;base64,BBBB';
  fifth.customPrototypeImage = manual;
  fifth.boardPhotos = [{ id: 'a', name: 'manual', dataUrl: manual }, { id: 'b', name: 'other', dataUrl: other }];
  ws.steps[5].boardPhotos = [];
  expect(computeReportStats(ws)).toMatchObject({ imageCount: 2, photoCount: 1 });
  const html = buildIllustratedReportPdfHtml(ws);
  expect(html.split(manual)).toHaveLength(2);
  expect(html).toContain(other);
  expect(fifth.boardPhotos).toHaveLength(2);
  ws.steps[0].boardPhotos = [fifth.boardPhotos[0]];
  expect(computeReportStats(ws)).toMatchObject({ imageCount: 3, photoCount: 2 });
  expect(buildIllustratedReportPdfHtml(ws).split(manual)).toHaveLength(3);
});

test('the final prototype label comes from the selected version even after switching to storyboard', () => {
  setLang('zh');
  const ws = makeSyntheticWorkshop();
  const fifth = ws.steps[4];
  fifth.prototypeScenario = 'storyboard';
  fifth.prototypeStyle = 'illustration';
  fifth.prototypeGallery = [
    { id: 'ui', version: 1, dataUrl: 'data:image/png;base64,AAAA', scenario: 'app', style: 'modern-ui' },
    { id: 'upload-id', version: 2, dataUrl: 'data:image/png;base64,BBBB', note: '手工上传草图' },
  ];
  fifth.selectedPrototypeId = 'upload-id';
  const caption = () => buildIllustratedReportPdfHtml(ws).match(/<div class="rep-proto-cap">([\s\S]*?)<\/div>/)?.[1];
  expect(caption()).toContain('V2 · 手工上传草图');
  expect(caption()).not.toContain('storyboard');
  fifth.selectedPrototypeId = 'ui';
  expect(caption()).toContain('V1 · app · modern-ui');
});

test('report appendix includes every discussion in step order, including the ninth session', () => {
  setLang('zh');
  const ws = makeSyntheticWorkshop();
  const titles: string[] = [];
  ws.steps.forEach((step, i) => {
    step.activityLogs = Array.from({ length: [1, 1, 2, 3, 1, 1][i] }, (_, j) => {
      const title = `讨论-${i + 1}-${j + 1}`;
      titles.push(title);
      return { id: title, title, transcript: '现场记录', summary: '', durationSeconds: 60 };
    });
  });
  const html = buildIllustratedReportPdfHtml(ws);
  expect(html).toContain('9 条纪要');
  expect(html.match(/讨论-\d+-\d+/g)).toEqual(titles);
});

test('ACTIVITY_SPEC_EN covers all 7 steps (indices 0..6)', () => {
  expect(ACTIVITY_SPEC_EN.length).toBe(7);
  for (const spec of ACTIVITY_SPEC_EN) {
    expect(spec.title.length).toBeGreaterThan(0);
    expect(spec.guideTip.length).toBeGreaterThan(0);
    expect(spec.photoPrompt.length).toBeGreaterThan(0);
  }
});

test('Report builder sanitizes XSS, rejects javascript: image URLs, and uses 现场反馈/本轮改进', () => {
  setLang('zh');
  const ws = makeSyntheticWorkshop();
  const stats = computeReportStats(ws);
  expect(stats.confirmedSteps).toBe(6);

  const html = buildIllustratedReportPdfHtml(ws);
  expect(html).not.toContain('<script>alert');
  expect(html).not.toContain('<img src=x onerror=');
  expect(html).not.toContain('src="javascript:');
  expect(html).toContain('箭头指引非常直观');
  expect(html).toContain('增大转角提示字号');
  // Entity-safe slicing: must not leave a truncated &quot without semicolon
  expect(/&(?:quot|amp|lt|gt)(?!;)/.test(html)).toBe(false);
});

test('Printable Crazy 8s and Card PDF templates emit valid HTML with escaped quotes', () => {
  setLang('zh');
  const ws = makeSyntheticWorkshop();
  const c8 = buildCrazy8sPrintableHtml(ws);
  expect(c8).toMatch(/^<!doctype html><html lang="zh-CN"><head>/i);
  expect(c8).toContain('</style></head><body>');
  expect(c8.trim().endsWith('</body></html>')).toBe(true);
  expect(c8).toContain('&quot;测试&quot;');

  const card = buildCardPdfHtml({
    cardIndex: 0,
    cardTitle: '测试卡 "A" <B>',
    articleHtml: '<article><div contenteditable="true">hello</div></article>',
  });
  expect(card.html).toMatch(/^<!doctype html><html lang="zh-CN"><head>/i);
  expect(card.html).not.toContain('contenteditable="true"');
  expect(card.html).toContain('&quot;A&quot;');
});

test('Report Chapter 05 renders PPT pitch deck slides and blocks javascript: slide images (negative test)', () => {
  setLang('zh');
  const ws = makeSyntheticWorkshop();
  (ws.steps[4] as unknown as Record<string, unknown>).pptSlides = [
    {
      title: '核心方案演示 <script>bad()</script>',
      bullets: ['要点 1', '要点 <img src=x onerror=alert(1)>'],
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    },
    {
      title: '恶意图链接测试',
      bullets: ['验证协议拦截'],
      dataUrl: 'javascript:alert(2)',
    },
  ];
  const html = buildIllustratedReportPdfHtml(ws);
  expect(html).toContain('演示方案 PPT 原型（16:9）');
  expect(html).toContain('核心方案演示');
  expect(html).not.toContain('<script>bad()');
  expect(html).not.toContain('javascript:alert(2)');
});

test('Report builder blocks javascript: URLs in discoveryPhoto and heroProtoImg (negative test)', () => {
  setLang('zh');
  const ws = makeSyntheticWorkshop();
  (ws.steps[1] as unknown as Record<string, unknown>).discoveryPhoto = 'javascript:alert("disc")';
  (ws.steps[4] as unknown as Record<string, unknown>).customPrototypeImage = 'javascript:alert("hero")';
  const html = buildIllustratedReportPdfHtml(ws);
  expect(html).not.toContain('javascript:alert("disc")');
  expect(html).not.toContain('javascript:alert("hero")');
});

test('R3 activity.ts escHtml and safeActImgSrc neutralize XSS and non-image URLs (negative test)', async () => {
  const { escHtml, safeActImgSrc } = await import('../web/activity');
  const payload = `<img src=x onerror="alert('xss')"> & <script>1</script>`;
  const escaped = escHtml(payload);
  expect(escaped).not.toContain('<img');
  expect(escaped).not.toContain('<script');
  expect(escaped).toContain('&quot;');
  expect(escaped).toContain('&#39;');
  expect(escaped).toContain('&amp;');

  expect(safeActImgSrc('javascript:alert(1)')).toBe('');
  expect(safeActImgSrc('data:text/html,<script>1</script>')).toBe('');
  expect(safeActImgSrc('https://evil.example/x.png')).toBe('');
  expect(safeActImgSrc('data:image/png;base64,abc').startsWith('data:image/png')).toBe(true);
  expect(safeActImgSrc('/assets/logo-icon.png')).toBe('/assets/logo-icon.png');
});

test('R6 formatReportSourceNotice covers local-llm, cloud-llm, template-fast, template-fallback, unknown, and userEdited', () => {
  expect(normalizeReportSource('local-llm')).toBe('local-llm');
  expect(normalizeReportSource('CLOUD_LLM')).toBe('cloud-llm');
  expect(normalizeReportSource('template-fast')).toBe('template-fast');
  expect(normalizeReportSource('template-fallback')).toBe('template-fallback');
  expect(normalizeReportSource('mystery')).toBe('unknown');
  expect(normalizeReportSource(null)).toBe('unknown');

  const localNotice = formatReportSourceNotice(
    { source: 'local-llm', model: 'qwen2.5:7b', userEdited: false },
    'zh'
  );
  expect(localNotice.source).toBe('local-llm');
  expect(localNotice.tone).toBe('ai');
  expect(localNotice.isFallback).toBe(false);
  expect(localNotice.badgeText).toBe('本地模型生成 · qwen2.5:7b');

  const localEdited = formatReportSourceNotice(
    { source: 'local-llm', model: 'qwen2.5:7b', userEdited: true },
    'zh'
  );
  expect(localEdited.badgeText).toBe('本地模型生成 · qwen2.5:7b · 已人工修订');
  expect(localEdited.detailText).toContain('人工修订');

  const cloudNotice = formatReportSourceNotice(
    { source: 'cloud-llm', model: 'gpt-4o-mini' },
    'zh'
  );
  expect(cloudNotice.source).toBe('cloud-llm');
  expect(cloudNotice.tone).toBe('ai');
  expect(cloudNotice.isFallback).toBe(false);
  expect(cloudNotice.badgeText).toBe('授权云模型生成 · gpt-4o-mini');

  const fastNotice = formatReportSourceNotice({ source: 'template-fast' }, 'zh');
  expect(fastNotice.source).toBe('template-fast');
  expect(fastNotice.tone).toBe('fast');
  expect(fastNotice.isFallback).toBe(false);
  expect(fastNotice.badgeText).toBe('快速结构化模板');
  expect(fastNotice.badgeText).not.toContain('模型生成');

  const fallbackNotice = formatReportSourceNotice(
    { source: 'template-fallback', fallbackReason: 'ollama_timeout' },
    'zh'
  );
  expect(fallbackNotice.source).toBe('template-fallback');
  expect(fallbackNotice.tone).toBe('warning');
  expect(fallbackNotice.isFallback).toBe(true);
  expect(fallbackNotice.badgeText).toBe('模型不可用 · 已回退结构化模板');
  expect(fallbackNotice.detailText).toContain('结构化模板草稿');
  expect(fallbackNotice.detailText).not.toContain('ollama_timeout');

  const unknownNotice = formatReportSourceNotice(undefined, 'zh');
  expect(unknownNotice.source).toBe('unknown');
  expect(unknownNotice.tone).toBe('neutral');
  expect(unknownNotice.badgeText).toBe('报告草稿（未标记来源）');

  const saveErrZh = formatReportApiError(new Error('workshop_save_failed'), 'zh');
  expect(saveErrZh).toContain('报告保存失败');
  expect(saveErrZh).toContain('完整保留');
});

test('R6 buildIllustratedReportPdfHtml renders truthful source badge for local-llm vs template-fallback vs template-fast', () => {
  setLang('zh');

  const wsLocal = makeSyntheticWorkshop();
  wsLocal.engine.model = 'qwen2.5:7b';
  wsLocal.report.source = 'local-llm';
  wsLocal.report.model = 'qwen2.5:7b';
  const htmlLocal = buildIllustratedReportPdfHtml(wsLocal);
  expect(htmlLocal).toContain('data-report-source="local-llm"');
  expect(htmlLocal).toContain('本地模型生成 · qwen2.5:7b');
  expect(htmlLocal).not.toContain('模型不可用 · 已回退结构化模板');

  const wsFast = makeSyntheticWorkshop();
  wsFast.engine.model = 'qwen2.5:7b';
  wsFast.report.source = 'template-fast';
  const htmlFast = buildIllustratedReportPdfHtml(wsFast);
  expect(htmlFast).toContain('data-report-source="template-fast"');
  expect(htmlFast).toContain('快速结构化模板');
  expect(htmlFast).not.toContain('本地模型生成');
  expect(htmlFast).not.toContain('qwen2.5:7b');

  const wsFallback = makeSyntheticWorkshop();
  wsFallback.engine.model = 'qwen2.5:7b';
  wsFallback.report.source = 'template-fallback';
  wsFallback.report.fallbackReason = 'connection_refused';
  const htmlFallback = buildIllustratedReportPdfHtml(wsFallback);
  expect(htmlFallback).toContain('data-report-source="template-fallback"');
  expect(htmlFallback).toContain('模型不可用 · 已回退结构化模板');
  expect(htmlFallback).toContain('rep-provenance-alert');
  expect(htmlFallback).not.toContain('本地模型生成');
  expect(htmlFallback).not.toContain('qwen2.5:7b');
});

test('R6 renderSafeMarkdown and URI sanitizers neutralize javascript:, vbscript:, data:text/html, and raw <script>/onerror= (strict negative assertions)', () => {
  expect(sanitizeReportLinkHref('javascript:alert(1)')).toBe('#');
  expect(sanitizeReportLinkHref('  JaVa\tScRiPt:alert(1) ')).toBe('#');
  expect(sanitizeReportLinkHref('vbscript:msgbox(1)')).toBe('#');
  expect(sanitizeReportLinkHref('file:///etc/passwd')).toBe('#');
  expect(sanitizeReportLinkHref('data:text/html,<script>alert(1)</script>')).toBe('#');
  expect(sanitizeReportLinkHref('https://workspacex.ai/guide?step=7')).toBe('https://workspacex.ai/guide?step=7');
  expect(sanitizeReportLinkHref('#chapter-01')).toBe('#chapter-01');

  expect(sanitizeReportImageSrc('javascript:alert(1)')).toBe('');
  expect(sanitizeReportImageSrc('vbscript:msgbox(1)')).toBe('');
  expect(sanitizeReportImageSrc('file:///etc/passwd')).toBe('');
  expect(sanitizeReportImageSrc('data:text/html,<script>alert(1)</script>')).toBe('');
  expect(sanitizeReportImageSrc('data:image/svg+xml,<svg onload=alert(1)>')).toBe('');
  expect(sanitizeReportImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
  expect(sanitizeReportImageSrc('/_aidt/assets/logo-icon.png')).toBe('/_aidt/assets/logo-icon.png');
  expect(sanitizeReportImageSrc('/api/workshops/1/photo')).toBe('/api/workshops/1/photo');

  const hostileMd = [
    '# 恶意负载测试',
    '[click](javascript:alert(1))',
    '[x](vbscript:msgbox(1))',
    '[f](file:///etc/hosts)',
    '![x](data:text/html,<script>alert(1)</script>)',
    '![svg](data:image/svg+xml,<svg onload=alert(1)>)',
    '![ok](data:image/png;base64,iVBORw0KGgo=)',
    '<script>window.pwned = true;</script>',
    '<img src="x" onerror="alert(9)">',
  ].join('\n\n');

  const out = renderSafeMarkdown(hostileMd);
  expect(out.toLowerCase()).not.toContain('javascript:');
  expect(out.toLowerCase()).not.toContain('vbscript:');
  expect(out.toLowerCase()).not.toContain('file:///');
  expect(out.toLowerCase()).not.toContain('data:text/html');
  expect(out.toLowerCase()).not.toContain('data:image/svg+xml');
  expect(out.toLowerCase()).not.toContain('<script');
  expect(out).not.toMatch(/<img\b[^>]*\bonerror\s*=/i);
  expect(out).toContain('href="#"');
  expect(out).toContain('src="data:image/png;base64,iVBORw0KGgo="');
});

test('R6 renderReportPage in web/main.ts enforces iframe sandbox, escaped members placeholder, provenance badge, and pre-export draft save', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const mainSrc = fs.readFileSync(path.resolve(__dirname, '../web/main.ts'), 'utf8');

  expect(mainSrc).toContain('id="report-source-badge"');
  expect(mainSrc).toContain('data-report-source="${escapeHtml(repNotice.source)}"');
  expect(mainSrc).toContain('data-tone="${escapeHtml(repNotice.tone)}"');
  expect(mainSrc).toContain("iframe.setAttribute('sandbox', 'allow-same-origin')");
  const sandboxIdx = mainSrc.indexOf("iframe.setAttribute('sandbox', 'allow-same-origin')");
  const reportSrcdocIdx = mainSrc.indexOf('iframe.srcdoc = buildIllustratedReportPdfHtml(workshop)');
  expect(sandboxIdx).toBeGreaterThan(0);
  expect(reportSrcdocIdx).toBeGreaterThan(sandboxIdx);
  expect(mainSrc).toContain('placeholder="${escapeHtml(reportFactPrompt(nextFact[0], workshop.members))}"');
});

test.each(['zh', 'en'] as const)('generation and report progress follow the explicit cloud selection in %s', async lang => {
  const { getAidtGenerationStatus, setActiveAidtCloudPayload } = await import('../web/cloudBridge');
  const originalLang = getLang();
  setLang(lang);
  const remote = lang === 'zh' ? /云端模型/ : /cloud model/i;
  const local = lang === 'zh' ? /本地/ : /local/i;
  try {
    const modelId = 'workspacex-cloud';
    setActiveAidtCloudPayload({
      enabled: true, preset: 'hybrid-cn', slotId: 'chat.reasoning', selectionMode: 'explicit-user',
      modelId, provider: 'WorkspaceX', explicitUserCloudConsent: true, explicitPrivacyOverride: false,
      authorizationBinding: { userId: 'synthetic', modelId, provider: 'WorkspaceX' },
    });
    for (const ready of [true, false]) {
      for (const text of Object.values(getAidtGenerationStatus(ready))) {
        expect(text).toMatch(remote);
        expect(text).not.toMatch(local);
      }
    }
    setActiveAidtCloudPayload(null);
    for (const text of Object.values(getAidtGenerationStatus(true))) expect(text).toMatch(local);
    for (const text of Object.values(getAidtGenerationStatus(false))) {
      expect(text).not.toMatch(local);
      expect(text).not.toMatch(remote);
    }
  } finally {
    setActiveAidtCloudPayload(null);
    setLang(originalLang);
  }
});

test('R11 cloudBridge validates origin, rejects silent-fallback/missing-consent, strips secrets, and injects cloud payload across Presets A/B/C/D with reset-to-local', async () => {
  const {
    AIDT_BRIDGE_READY_MESSAGE_TYPE,
    AIDT_CLOUD_POLICY_MESSAGE_TYPE,
    DEFAULT_CLOUD_BLOCKED_MESSAGE,
    getActiveAidtCloudPayload,
    injectCloudPolicyIntoRequestBody,
    injectCloudPolicyIntoSerializedBody,
    installAidtCloudPolicyBridge,
    resolveCloudBlockedToastMessage,
    setActiveAidtCloudPayload,
    subscribeAidtCloudPayload,
    validateIncomingCloudPolicyMessage,
  } = await import('../web/cloudBridge');

  setActiveAidtCloudPayload(null);
  expect(getActiveAidtCloudPayload()).toBeNull();

  // Default 100% local: request body remains untouched with zero cloud key.
  const baseBody = { message: '你好，梳理用户痛点', engine: { port: 11434, model: 'qwen3.5:4b' } };
  const localBody = injectCloudPolicyIntoRequestBody(baseBody);
  expect(localBody).toBe(baseBody);
  expect('cloud' in localBody).toBe(false);

  const origin = 'https://app.workspacex.ai';
  const presets = [
    { preset: 'local-only', modelId: 'qwen4-max', provider: 'Alibaba Cloud', modeBadge: 'explicit-cloud-overriding-preset-a' },
    { preset: 'hybrid-cn', modelId: 'deepseek-v4-pro', provider: 'DeepSeek', modeBadge: 'explicit-cloud-authorized' },
    { preset: 'hybrid-flagship', modelId: 'claude-opus-5-5', provider: 'Anthropic', modeBadge: 'explicit-cloud-authorized' },
    { preset: 'custom', modelId: 'gpt-6.3-astra', provider: 'OpenAI', modeBadge: 'explicit-private-authorized', endpoint: 'https://private-llm.corp.local/v1' },
  ] as const;

  for (const cfg of presets) {
    const fakeKey = (suffix: string) => ['sk', 'syn', suffix].join('-');
    const fakeTok = (suffix: string) => ['syn', 'secret', suffix].join('_');
    // Reject cross-origin and opaque 'null' origin
    const validMsg = {
      type: AIDT_CLOUD_POLICY_MESSAGE_TYPE,
      mode: 'explicit-cloud',
      sessionToken: fakeTok('session_tok_leak'),
      apiKey: fakeKey('byok-top'),
      cloud: {
        enabled: true,
        preset: cfg.preset,
        slotId: 'chat.reasoning',
        selectionMode: 'explicit-user',
        modelId: cfg.modelId,
        provider: cfg.provider,
        explicitUserCloudConsent: true,
        explicitPrivacyOverride: cfg.preset === 'custom',
        modeBadge: cfg.modeBadge,
        apiKey: fakeKey('byok-nested'),
        sessionToken: fakeTok('session_tok_nested'),
        cookie: ['wsx_sid', 'redacted'].join('='),
        authorizationBinding: {
          userId: 'user-r11-1',
          modelId: cfg.modelId,
          provider: cfg.provider,
          ...('endpoint' in cfg ? { endpoint: cfg.endpoint } : {}),
          apiKey: fakeKey('binding'),
          sessionToken: ['syn', 'binding', 'tok'].join('_'),
        },
      },
    };

    expect(validateIncomingCloudPolicyMessage(validMsg, 'https://evil.example', origin)).toBeNull();
    expect(validateIncomingCloudPolicyMessage(validMsg, 'null', 'null')).toBeNull();

    // Reject silent-fallback unconditionally across ALL 4 presets (A/B/C/D)
    expect(
      validateIncomingCloudPolicyMessage(
        { ...validMsg, cloud: { ...validMsg.cloud, selectionMode: 'silent-fallback' } },
        origin,
        origin
      )
    ).toBeNull();

    // Reject missing explicitUserCloudConsent across ALL 4 presets (A/B/C/D)
    expect(
      validateIncomingCloudPolicyMessage(
        { ...validMsg, cloud: { ...validMsg.cloud, explicitUserCloudConsent: false } },
        origin,
        origin
      )
    ).toBeNull();

    // Reject mismatched authorizationBinding or local model tag masquerading as cloud
    expect(
      validateIncomingCloudPolicyMessage(
        {
          ...validMsg,
          cloud: {
            ...validMsg.cloud,
            authorizationBinding: { ...validMsg.cloud.authorizationBinding, modelId: 'other-model' },
          },
        },
        origin,
        origin
      )
    ).toBeNull();
    expect(
      validateIncomingCloudPolicyMessage(
        {
          ...validMsg,
          cloud: {
            ...validMsg.cloud,
            modelId: 'ollama:qwen3.5:4b',
            authorizationBinding: { ...validMsg.cloud.authorizationBinding, modelId: 'ollama:qwen3.5:4b' },
          },
        },
        origin,
        origin
      )
    ).toBeNull();

    // Accept valid same-origin explicit selection (and matching empty origins in unit tests) while stripping secrets
    const accepted = validateIncomingCloudPolicyMessage(validMsg, origin, origin);
    expect(accepted).not.toBeNull();
    expect(validateIncomingCloudPolicyMessage(validMsg, '', '')).toEqual(accepted);

    const serializedAccepted = JSON.stringify(accepted);
    expect(serializedAccepted).not.toContain('sk-syn-');
    expect(serializedAccepted).not.toContain('syn_secret_');
    expect(serializedAccepted).not.toContain('syn_binding_tok');
    expect(serializedAccepted).not.toContain('wsx_sid');
    expect(accepted).toEqual({
      enabled: true,
      preset: cfg.preset,
      slotId: 'chat.reasoning',
      selectionMode: 'explicit-user',
      modelId: cfg.modelId,
      provider: cfg.provider,
      explicitUserCloudConsent: true,
      explicitPrivacyOverride: cfg.preset === 'custom',
      modeBadge: cfg.modeBadge,
      authorizationBinding: {
        userId: 'user-r11-1',
        modelId: cfg.modelId,
        provider: cfg.provider,
        ...('endpoint' in cfg ? { endpoint: cfg.endpoint } : {}),
      },
    });

    setActiveAidtCloudPayload(accepted);
    const injected = injectCloudPolicyIntoRequestBody(baseBody);
    expect(injected).toEqual({ ...baseBody, cloud: accepted });

    const stepSerialized = injectCloudPolicyIntoSerializedBody(
      '/_aidt/api/workshops/ws-1/steps/2/action',
      'POST',
      JSON.stringify({ action: 'generate_hmw' })
    );
    expect(JSON.parse(String(stepSerialized))).toEqual({ action: 'generate_hmw', cloud: accepted });

    const reportSerialized = injectCloudPolicyIntoSerializedBody(
      '/api/workshops/ws-1/report/generate',
      'POST',
      JSON.stringify({ useLocalModel: true })
    );
    expect(JSON.parse(String(reportSerialized))).toEqual({ useLocalModel: true, cloud: accepted });

    // Non-generation PUT/GET endpoints remain untouched
    const reportSaveRaw = JSON.stringify({ markdown: '# Draft', confirmed: false });
    expect(injectCloudPolicyIntoSerializedBody('/api/workshops/ws-1/report', 'PUT', reportSaveRaw)).toBe(reportSaveRaw);
  }

  // Bridge handshake, unrelated message resilience, and reset-to-local
  const listeners = new Map<string, Set<(ev: unknown) => void>>();
  const parentPosted: Array<{ msg: unknown; targetOrigin: string }> = [];
  const mockParent = {
    postMessage(msg: unknown, targetOrigin: string) {
      parentPosted.push({ msg, targetOrigin });
    },
  };
  const mockWin = {
    location: { origin },
    parent: mockParent,
    addEventListener(type: string, fn: (ev: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
  } as unknown as Window;

  const observedStates: Array<string | null> = [];
  const unsub = subscribeAidtCloudPayload((p) => observedStates.push(p?.modelId ?? null));
  const cleanupBridge = installAidtCloudPolicyBridge(mockWin);

  expect(parentPosted).toEqual([{ msg: { type: AIDT_BRIDGE_READY_MESSAGE_TYPE }, targetOrigin: origin }]);

  const dispatchMsg = (ev: { origin: string; source?: unknown; data: unknown }) => {
    for (const fn of listeners.get('message') ?? []) fn(ev);
  };

  // Unrelated navigation message or cross-origin message must NOT wipe active cloud mode
  dispatchMsg({ origin, source: mockParent, data: { type: 'workspacex:aidt:navigate', view: 'academy' } });
  dispatchMsg({
    origin: 'https://evil.example',
    source: mockParent,
    data: { type: AIDT_CLOUD_POLICY_MESSAGE_TYPE, mode: 'local', cloud: null },
  });
  expect(getActiveAidtCloudPayload()?.modelId).toBe('gpt-6.3-astra');

  // Same-origin local reset clears active payload back to 100% local
  expect(
    validateIncomingCloudPolicyMessage(
      { type: AIDT_CLOUD_POLICY_MESSAGE_TYPE, mode: 'local', cloud: null },
      origin,
      origin
    )
  ).toBeNull();
  dispatchMsg({
    origin,
    source: mockParent,
    data: { type: AIDT_CLOUD_POLICY_MESSAGE_TYPE, mode: 'local', cloud: null },
  });
  expect(getActiveAidtCloudPayload()).toBeNull();
  expect(observedStates).toEqual([null]);
  expect('cloud' in injectCloudPolicyIntoRequestBody(baseBody)).toBe(false);

  expect(resolveCloudBlockedToastMessage(403, {
    error: 'cloud_execution_blocked', message: 'CLOUD_STRUCTURED_ANSWER_INVALID',
  })).toBe('云端结果缺少完整字段，未采用模板。请重试。');
  // HTTP 403 cloud_execution_blocked toast message resolution
  expect(resolveCloudBlockedToastMessage(403, { error: 'cloud_execution_blocked' })).toBe(
    DEFAULT_CLOUD_BLOCKED_MESSAGE
  );
  expect(
    resolveCloudBlockedToastMessage(403, { error: 'cloud_execution_blocked: PRIVACY_LOCK_ACTIVE' })
  ).toBe(DEFAULT_CLOUD_BLOCKED_MESSAGE);
  expect(
    resolveCloudBlockedToastMessage(403, {
      error: 'cloud_execution_blocked',
      message: '策略隐私锁已拦截含本地附件的外发请求',
    })
  ).toBe('策略隐私锁已拦截含本地附件的外发请求');
  expect(resolveCloudBlockedToastMessage(403, { error: '前序步骤尚未确认' })).toBeNull();
  expect(resolveCloudBlockedToastMessage(500, { error: 'cloud_execution_blocked' })).toBeNull();

  unsub();
  cleanupBridge();
});

test.each([
  ['CLOUD_CREDIT_ACCOUNTING_UNAVAILABLE', '暂时无法核对 Credit 用量', 'Credit accounting is temporarily unavailable'],
  ['CLOUD_PERSONAL_CREDIT_REQUIRED', '个人 Credit 不足', 'personal Credit'],
  ['CLOUD_ORG_CREDIT_REQUIRED', '组织 Credit 不足', 'organization has insufficient Credit'],
  ['CLOUD_MEMBER_CREDIT_REQUIRED', '成员 Credit 额度不足', 'monthly member Credit'],
  ['CLOUD_CREDIT_REQUIRED', 'Credit 不足。请确认可用额度', 'Insufficient Credit. Check your available balance'],
])('reports the right Credit scope and manual retry for %s in both languages', async (code, zh, en) => {
  const { resolveCloudBlockedToastMessage } = await import('../web/cloudBridge');
  const originalLang = getLang();
  try {
    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      const reason = `cloud_execution_blocked: ${code}`;
      const notice = resolveCloudBlockedToastMessage(403, { error: 'cloud_execution_blocked', message: reason });
      expect(notice).toContain(lang === 'zh' ? zh : en);
      expect(notice).toContain(lang === 'zh' ? '手动重试' : 'retry manually');
      expect(notice).not.toMatch(/本地|local|CLOUD_|完整结果|incomplete/i);
      expect(resolveCloudBlockedToastMessage(403, { code: reason })).toBe(notice);
      expect(resolveCloudBlockedToastMessage(403, { error: reason, message: 'CLOUD_RUN_ERROR' })).toBe(notice);
      expect(resolveCloudBlockedToastMessage(403, { error: code })).toBeNull();
    }
  } finally {
    setLang(originalLang);
  }
});

test('async jobs keep the managed plan open through the final read and close on success or failure', async () => {
  const { withManagedJobWatch, setActiveAidtCloudPayload } = await import('../web/cloudBridge');
  const origin = 'https://example.invalid';
  const sent: unknown[][] = [];
  const win = { location: { origin }, parent: { postMessage: (...args: unknown[]) => sent.push(args) } } as unknown as Window;
  const modelId = 'workspacex-cloud';
  setActiveAidtCloudPayload({
    enabled: true, preset: 'hybrid-cn', slotId: 'chat.reasoning', selectionMode: 'explicit-user',
    modelId, provider: 'WorkspaceX', explicitUserCloudConsent: true, explicitPrivacyOverride: false,
    authorizationBinding: { userId: 'test', modelId, provider: 'WorkspaceX' },
  });
  try {
    expect(await withManagedJobWatch('one', async () => {
      expect(sent).toEqual([]);
      return 'ready';
    }, win)).toBe('ready');
    await expect(withManagedJobWatch('two', async () => { throw new Error('cancelled'); }, win)).rejects.toThrow('cancelled');
  } finally {
    setActiveAidtCloudPayload(null);
  }
  await withManagedJobWatch('local', async () => true, win);
  expect(sent).toEqual(['one', 'two'].map(jobId => [{ type: 'wsx:aidt-managed-job-settled', jobId }, origin]));
});
