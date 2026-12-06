const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const { createRequire } = require('node:module');
const { availableParallelism, freemem, totalmem } = require('node:os');
const { dirname, join, resolve } = require('node:path');
const { performance } = require('node:perf_hooks');

const requireWeb = createRequire(join(__dirname, '../../web/package.json'));
const { expect } = requireWeb('@playwright/test');
const requirePlaywright = createRequire(requireWeb.resolve('@playwright/test'));
const { _electron } = requirePlaywright('playwright');
const localWeb = 'http://127.0.0.1:3100';
const localApi = 'http://127.0.0.1:3200';

function captureTurnTimeline(page, resources) {
  const requireInstalledApi = createRequire(join(resources, 'bundle', 'apps', 'api', 'package.json'));
  const { Client } = requireInstalledApi('pg');
  const origin = performance.now();
  const events = [];
  const memoryMiB = bytes => Math.round(bytes / (1024 * 1024));
  const add = (event, detail = {}) => events.push({
    ms: Math.round(performance.now() - origin), event, ...detail,
  });
  add('host', { processors: availableParallelism(), totalMiB: memoryMiB(totalmem()) });

  // Response metadata only. The receipt must never contain URLs with query
  // strings, message bodies, auth headers, or session identifiers.
  const observeResponse = response => {
    const url = new URL(response.url());
    if (url.origin !== localApi && url.origin !== localWeb) return;
    const route = [
      ['run', /\/agent-runs(?:\/|$)/],
      ['writes', /\/messages(?:\/|$)/],
      ['outbox', /\/queued-messages(?:\/|$)/],
      ['ledger', /\/ledger(?:\/|$)/],
      ['speech', /\/(?:tts|speech)(?:\/|$)/],
    ].find(([, pattern]) => pattern.test(url.pathname))?.[0];
    if (route) add('http', { route, method: response.request().method(), status: response.status() });
  };
  page.on('response', observeResponse);

  let timer;
  let pending;
  async function probe() {
    const start = performance.now();
    const client = new Client({
      host: '127.0.0.1', port: 55432, database: 'workspacex', user: 'app_rw', password: 'local',
      connectionTimeoutMillis: 3500, query_timeout: 3500, application_name: 'wsx_voice_acceptance',
    });
    client.on('error', () => {});
    let stage = 'connect';
    try {
      await client.connect();
      stage = 'query';
      await client.query('SELECT 1');
      stage = 'ok';
    } catch {
      // The stage distinguishes a blocked handshake from a blocked SQL query.
    } finally {
      await client.end().catch(() => {});
      add('db-probe', { stage, elapsedMs: Math.round(performance.now() - start), freeMiB: memoryMiB(freemem()) });
    }
  }
  function sample() {
    if (!pending) pending = probe().finally(() => { pending = undefined; });
  }
  return {
    add,
    start() {
      sample();
      timer = setInterval(sample, 8000);
    },
    async assertHealthy() {
      await pending;
      const probes = events.filter(item => item.event === 'db-probe');
      assert(probes.length > 1, 'The installed-app turn must exercise database connectivity');
      assert(probes.every(item => item.stage === 'ok'), 'The local database must stay responsive during inference');
      assert(!events.some(item => item.event === 'http' && item.status >= 500), 'The chat API must stay responsive during inference');
    },
    async save(evidence) {
      clearInterval(timer);
      page.off('response', observeResponse);
      await pending;
      await writeFile(join(evidence, 'desktop-voice-timeline.json'), JSON.stringify(events, null, 2));
    },
  };
}

function verifyInferencePriority(resources, adjust) {
  // Only the executable paths inside this independently extracted candidate
  // are eligible. The CI experiment leaves the installed app bytes untouched.
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $serverPath = [IO.Path]::GetFullPath((Join-Path $env:WSX_TEST_RESOURCES 'bin/ollama.exe'))
    $runnerPath = [IO.Path]::GetFullPath((Join-Path $env:WSX_TEST_RESOURCES 'bin/lib/ollama/llama-server.exe'))
    $processes = @(Get-Process -Name ollama,llama-server -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -eq $serverPath -or $_.Path -eq $runnerPath })
    if (!($processes | Where-Object { $_.Path -eq $serverPath }) -or
        !($processes | Where-Object { $_.Path -eq $runnerPath })) {
      throw 'Expected the installed Ollama server and a loaded inference runner'
    }
    foreach ($item in $processes) {
      if ($env:WSX_TEST_ADJUST_PRIORITY -eq 'true') {
        $item.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::BelowNormal
      }
      $item.Refresh()
      if ($item.PriorityClass -ne [System.Diagnostics.ProcessPriorityClass]::BelowNormal) {
        throw 'The test runner priority could not be verified'
      }
    }
    $processes.Count
  `], {
    env: { ...process.env, WSX_TEST_RESOURCES: resources, WSX_TEST_ADJUST_PRIORITY: String(adjust) },
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  const processCount = Number(result.stdout.trim());
  assert(processCount >= 2, 'The experiment must set both server and runner priority');
  return processCount;
}

async function verify() {
  const [installed, profile, evidence, revision] = process.argv.slice(2);
  assert(installed && profile && evidence && /^[a-f0-9]{40}$/i.test(revision ?? ''),
    'Usage: verify-installed-windows-voice.cjs <installation> <profile> <evidence> <source-sha>');
  const executablePath = resolve(installed, 'WorkspaceX.exe');
  const resources = join(dirname(executablePath), 'resources');
  const build = JSON.parse(await readFile(join(resources, 'build-info.json'), 'utf8'));
  assert.match(build.sha, /^[a-f0-9]{7,40}$/i);
  assert(revision.startsWith(build.sha), 'The unpacked application must come from the selected release run');
  const { version } = JSON.parse(await readFile(join(resources, 'app', 'package.json'), 'utf8'));

  await mkdir(evidence, { recursive: true });
  const microphone = resolve(evidence, 'microphone-fixture.wav');
  const synthesis = spawnSync(join(resources, 'bin', 'node.exe'), [
    join(resources, 'bundle', 'apps', 'local-asr-gateway', 'src', 'offline-speech.cjs'),
    join(resources, 'speech-output', 'model'),
    microphone,
  ], {
    input: '请用数字回答二加三等于几，只说结果。',
    encoding: 'utf8',
    timeout: 90_000,
    windowsHide: true,
  });
  if (synthesis.error) throw synthesis.error;
  assert.equal(synthesis.status, 0, synthesis.stderr);
  const wav = await readFile(microphone);
  assert(wav.length > 4096 && wav.toString('ascii', 8, 12) === 'WAVE', 'A synthetic microphone WAV is required');

  const app = await _electron.launch({
    executablePath,
    cwd: dirname(executablePath),
    args: [
      `--user-data-dir=${resolve(profile)}`,
      '--mute-audio',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${microphone}`,
    ],
    timeout: 180_000,
  });
  let page;
  let timeline;
  const expectedModel = process.env.WSX_EXPECT_LIGHTWEIGHT_MODEL === 'true' ? 'qwen3.5:2b' : null;
  try {
    page = await app.firstWindow({ timeout: 120_000 });
    // Wait for the packaged app's own session handoff to finish before navigating.
    await expect.poll(() => {
      const landing = new URL(page.url());
      return landing.origin === localWeb && landing.pathname === '/home';
    }, { timeout: 180_000 }).toBe(true);
    await page.goto(`${localWeb}/chat`);
    const start = page.getByRole('button', { name: /本机语音对话|Local voice chat/ });
    await expect(start).toBeEnabled({ timeout: 90_000 });
    expect(await app.evaluate(({ app: electronApp }) => electronApp.getVersion())).toBe(version);
    if (process.env.WSX_EXPECT_MODEL_RECOMMENDATION === 'true' || expectedModel) {
      await captureModelRecommendation(app, page, evidence, revision, version, expectedModel);
    }
    timeline = captureTurnTimeline(page, resources);
    if (expectedModel) {
      await expect.poll(async () => {
        try {
          const response = await fetch('http://127.0.0.1:11434/api/ps', { signal: AbortSignal.timeout(2000) });
          if (!response.ok) return false;
          const { models } = await response.json();
          return models.some(model => model.name === expectedModel);
        } catch { return false; }
      }, { timeout: 90_000 }).toBe(true);
      timeline.add('local-model-loaded', { model: expectedModel });
    }
    const adjustPriority = process.env.WSX_VOICE_COMPARE_PRIORITY === 'true';
    const requireResponsive = process.env.WSX_REQUIRE_RESPONSIVE_VOICE === 'true';
    if (adjustPriority || requireResponsive) {
      timeline.add('inference-priority', {
        priority: 'below-normal', adjustedByVerifier: adjustPriority,
        processes: verifyInferencePriority(resources, adjustPriority),
      });
    }
    await page.evaluate(() => {
      const events = { starts: 0, ended: 0, durations: [] };
      window.__wsxVoiceProof = events;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (this instanceof HTMLAudioElement && this.src.startsWith('blob:')) {
          events.starts++;
          this.addEventListener('ended', () => {
            events.ended++;
            events.durations.push(this.duration);
          }, { once: true });
        }
        return play.call(this);
      };
    });

    await start.click();
    const finish = page.getByRole('button', { name: /说完了，发送|Finish and send/ });
    const textbox = page.getByRole('textbox', { name: /消息内容|Message/ });
    await expect(finish).toBeEnabled({ timeout: 30_000 });
    // The equation appears before the spoken answer-format instruction. Sending on
    // the prefix alone asks the model a different question than the test checks.
    await expect(textbox).toHaveValue(/(?:二|2)\s*加\s*(?:三|3)[\s\S]*只\s*说\s*结果/, { timeout: 30_000 });
    const transcription = await textbox.inputValue();
    timeline.add('transcription-visible');
    timeline.start();
    timeline.add('send-start');
    await finish.click();
    timeline.add('send-clicked');
    const answer = page.getByTestId('chat-ai-markdown').last();
    const answerDeadline = performance.now() + 180_000;
    await expect(answer).toContainText(/\S/, { timeout: 180_000 });
    timeline.add('reply-visible');
    const answerOnly = /^\s*(?:(?:2|二)\s*(?:\+|加)\s*(?:3|三)\s*(?:=|等于)\s*)?(?:5|五)[。.]?\s*$/;
    const correctEquation = /(?:^|\n)\s*(?:2|二)\s*(?:\+|加)\s*(?:3|三)\s*(?:=|等于)\s*(?:5|五)[。.]?\s*(?:$|\n)/;
    await expect.poll(async () => {
      const text = await answer.innerText({ timeout: 2000 });
      return answerOnly.test(text) || correctEquation.test(text);
    }, { timeout: Math.max(1, Math.floor(answerDeadline - performance.now())) }).toBe(true);
    timeline.add('correct-answer-visible');
    await expect.poll(() => page.evaluate(() => window.__wsxVoiceProof.ended), {
      timeout: 120_000,
      intervals: [500, 1000, 2000],
    }).toBe(1);
    const playback = await page.evaluate(() => window.__wsxVoiceProof);
    expect(playback.starts).toBe(1);
    expect(playback.durations[0]).toBeGreaterThan(0);
    timeline.add('playback-ended');

    const desktopLog = await readFile(join(profile, 'local', 'desktop.log'), 'utf8');
    assert(desktopLog.includes('OLLAMA_NO_CLOUD:true'), 'The installed local model must run with cloud inference disabled');
    const model = /\[model\] ([^\r\n]+?) 就绪，首个 token 往返 \d+ ms/.exec(desktopLog)?.[1];
    assert(model, 'The installed local model must return a first token');
    const answerText = await answer.innerText();
    const sentTranscription = await page.getByTestId('chat-user-message-text').last().innerText();
    await page.screenshot({ path: join(evidence, 'desktop-local-voice-chat.png') });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('chat-user-message-text').last()).toContainText(transcription, { timeout: 40_000 });
    await expect(answer).toHaveText(answerText, { timeout: 40_000 });
    timeline.add('reply-restored-after-reload');
    if (requireResponsive) await timeline.assertHealthy();
    const answerFormatMatched = answerOnly.test(answerText);
    const result = { version, revision, model, transcription, sentTranscription, answer: answerText,
      answerFormatMatched, playback, restoredAfterReload: true };
    await writeFile(join(evidence, 'desktop-voice-receipt.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    assert(answerFormatMatched, 'The answer included extra text instead of just the result');
  } catch (error) {
    timeline?.add('assertion-failed');
    const currentUrl = page && new URL(page.url());
    if (currentUrl?.origin === localWeb && /^\/chat(?:\/|$)/.test(currentUrl.pathname)) {
      await page.screenshot({ path: join(evidence, 'failure.png'), timeout: 5000 }).catch(() => {});
    }
    throw error;
  } finally {
    try {
      await timeline?.save(evidence);
    } finally {
      await app.close();
    }
  }
}

async function captureModelRecommendation(app, page, evidence, revision, version, expectedModel) {
  const open = page.getByRole('button', { name: '本机模型', exact: true });
  await expect(open).toBeEnabled();
  const [panel] = await Promise.all([app.waitForEvent('window', { timeout: 30_000 }), open.click()]);
  try {
    await expect(panel.getByRole('heading', { name: '推荐给这台电脑' })).toBeVisible();
    const device = panel.locator('#device');
    await expect(device).toContainText(/内存 \d.+模型盘剩余 \d/);
    const recommended = panel.locator('#recommended li');
    await expect(recommended).toHaveCount(1);
    await expect(recommended.locator('strong')).toHaveText(/^Qwen(?:3\.5 (?:2B|4B|9B · Q4_K_M)|2\.5 1\.5B)$/);
    const note = panel.locator('#recommendation-note');
    await expect(note).toContainText(/预计剩余|已安装|适合这台电脑/);
    const active = panel.locator('#active');
    if (expectedModel) {
      await expect(active).toHaveText(expectedModel);
      const activeRow = panel.locator('#installed li').filter({ hasText: expectedModel });
      await expect(activeRow).toContainText('当前使用中');
    }
    const result = {
      version, revision, device: await device.innerText(), model: await recommended.locator('strong').innerText(),
      reason: await note.innerText(), activeModel: await active.innerText(),
    };
    await panel.screenshot({ path: join(evidence, 'desktop-model-recommendation.png') });
    await writeFile(join(evidence, 'desktop-model-recommendation-receipt.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally {
    await panel.close();
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
