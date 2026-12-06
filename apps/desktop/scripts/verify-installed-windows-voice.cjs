const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const { createRequire } = require('node:module');
const { dirname, join, resolve } = require('node:path');

const requireWeb = createRequire(join(__dirname, '../../web/package.json'));
const { expect } = requireWeb('@playwright/test');
const requirePlaywright = createRequire(requireWeb.resolve('@playwright/test'));
const { _electron } = requirePlaywright('playwright');
const localWeb = 'http://127.0.0.1:3100';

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
    if (process.env.WSX_EXPECT_MODEL_RECOMMENDATION === 'true') {
      await captureModelRecommendation(app, page, evidence, revision, version);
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
    await expect(textbox).toHaveValue(/(?:二|2)\s*加\s*(?:三|3)/, { timeout: 30_000 });
    const transcription = await textbox.inputValue();
    await finish.click();
    const answer = page.getByTestId('chat-ai-markdown').last();
    await expect(answer).toHaveText(/^\s*(?:(?:2|二)\s*(?:\+|加)\s*(?:3|三)\s*(?:=|等于)\s*)?(?:5|五)[。.]?\s*$/, { timeout: 180_000 });
    await expect.poll(() => page.evaluate(() => window.__wsxVoiceProof.ended), {
      timeout: 120_000,
      intervals: [500, 1000, 2000],
    }).toBe(1);
    const playback = await page.evaluate(() => window.__wsxVoiceProof);
    expect(playback.starts).toBe(1);
    expect(playback.durations[0]).toBeGreaterThan(0);

    const desktopLog = await readFile(join(profile, 'local', 'desktop.log'), 'utf8');
    assert(desktopLog.includes('OLLAMA_NO_CLOUD:true'), 'The installed local model must run with cloud inference disabled');
    const model = /\[model\] ([^\r\n]+?) 就绪，首个 token 往返 \d+ ms/.exec(desktopLog)?.[1];
    assert(model, 'The installed local model must return a first token');
    const result = { version, revision, model, transcription, answer: await answer.innerText(), playback };
    await page.screenshot({ path: join(evidence, 'desktop-local-voice-chat.png') });
    await writeFile(join(evidence, 'desktop-voice-receipt.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } catch (error) {
    const currentUrl = page && new URL(page.url());
    if (currentUrl?.origin === localWeb && /^\/chat(?:\/|$)/.test(currentUrl.pathname)) {
      await page.screenshot({ path: join(evidence, 'failure.png'), timeout: 5000 }).catch(() => {});
    }
    throw error;
  } finally {
    await app.close();
  }
}

async function captureModelRecommendation(app, page, evidence, revision, version) {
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
    await expect(note).toContainText(/预计剩余|已安装/);
    const result = {
      version, revision, device: await device.innerText(), model: await recommended.locator('strong').innerText(),
      reason: await note.innerText(),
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
