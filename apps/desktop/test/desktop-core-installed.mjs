import assert from "node:assert/strict";
import { constants } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const localWeb = "http://127.0.0.1:3100";
const startupTimeout = 240_000;

async function occupied(port) {
  const listener = createServer();
  return new Promise((done, fail) => {
    listener.once("error", error => error.code === "EADDRINUSE" ? done(true) : fail(error));
    listener.listen(port, "127.0.0.1", () => listener.close(error => error ? fail(error) : done(false)));
  });
}

async function verify(executable, evidence, { modelStore, voiceFixture }) {
  assert.match(process.platform, /^(darwin|win32)$/);
  assert.match(basename(executable), /^WorkspaceX(?:\.exe)?$/i);
  const resources = process.platform === "darwin"
    ? resolve(dirname(executable), "../Resources") : join(dirname(executable), "resources");
  const build = JSON.parse(await readFile(join(resources, "build-info.json"), "utf8"));
  assert.match(build.sha, /^[a-f0-9]{7,40}$/i, "Installed app must have source provenance");
  // Guard the installed stack and prevent the test from loading weights into a user's Ollama.
  const ports = [3100, 3200, 2024, 3310, 3320, 11434, 11435, 55432];
  const bound = (await Promise.all(ports.map(async port => await occupied(port) ? port : null))).filter(Boolean);
  if (bound.length) {
    const detail = `Existing service on port(s) ${bound.join(", ")}. Run on a dedicated test host.`;
    await writeFile(join(evidence, "blocked.txt"), detail + "\n");
    console.error(detail);
    process.exitCode = 77;
    return;
  }

  const requireWeb = createRequire(new URL("../../web/package.json", import.meta.url));
  const { expect } = requireWeb("@playwright/test");
  const { _electron } = createRequire(requireWeb.resolve("@playwright/test"))("playwright");
  if (voiceFixture) {
    const wav = await readFile(voiceFixture);
    assert(wav.length > 4096 && wav.toString("ascii", 8, 12) === "WAVE", "Expected a synthetic microphone WAV fixture");
  }
  const profile = await mkdtemp(join(tmpdir(), "wsx-desktop-core-"));
  let app;
  let page;
  let prompt = "只用一个阿拉伯数字回答。二加三等于几？";
  const checkpoint = async filename => page.screenshot({ path: join(evidence, filename), timeout: 15_000 });

  async function launch() {
    app = await _electron.launch({
      executablePath: executable, cwd: dirname(executable),
      args: [`--user-data-dir=${profile}`, "--lang=zh-CN", ...(voiceFixture ? [
        "--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        `--use-file-for-fake-audio-capture=${voiceFixture}`,
      ] : [])], timeout: startupTimeout,
    });
    page = await app.firstWindow({ timeout: startupTimeout });
    const info = await app.evaluate(({ app: electronApp }) => ({
      packaged: electronApp.isPackaged, version: electronApp.getVersion(), profile: electronApp.getPath("userData"),
    }));
    assert.equal(info.packaged, true);
    assert.equal(await realpath(info.profile), await realpath(profile));
    await expect(page).toHaveURL(`${localWeb}/home`, { timeout: startupTimeout });
    return info.version;
  }

  try {
    if (modelStore) {
      const target = join(profile, "local", "models");
      await mkdir(target, { recursive: true });
      for (const entry of ["blobs", "manifests"]) {
        const source = join(modelStore, entry);
        assert((await stat(source)).isDirectory(), `Invalid Ollama fixture directory: ${entry}`);
        await cp(source, join(target, entry), { recursive: true, dereference: true, mode: constants.COPYFILE_FICLONE });
      }
    }
    const version = await launch();
    await checkpoint("installed-home.png");
    await page.goto(`${localWeb}/chat`);
    const openModels = page.getByRole("button", { name: /^(本机模型|Local models)$/i });
    await expect(openModels).toBeEnabled({ timeout: 30_000 });
    const [models] = await Promise.all([app.waitForEvent("window", { timeout: 30_000 }), openModels.click()]);
    let model;
    try {
      await expect(models.locator("#device")).toContainText(/内存|memory/i);
      await expect(models.locator("#recommended li").first()).toBeVisible();
      model = (await models.locator("#active").innerText()).trim();
      assert(model, "The model manager must show the active model");
      await expect(models.locator("#installed li").filter({ hasText: model }).filter({ hasText: /当前使用中|In use/i })).toHaveCount(1);
      await models.screenshot({ path: join(evidence, "installed-models.png") });
    } finally {
      await models.close();
    }

    const messages = page.getByTestId("copilotkit-v2-messages");
    const answer = messages.getByTestId("chat-ai-markdown").last();
    const input = page.getByTestId("copilotkit-v2-input");
    if (voiceFixture) {
      await page.evaluate(() => {
        window.wsxPlayback = { started: 0, ended: 0, duration: 0 };
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          if (this instanceof HTMLAudioElement && this.src.startsWith("blob:")) {
            window.wsxPlayback.started++;
            this.addEventListener("ended", () => {
              window.wsxPlayback.ended++;
              window.wsxPlayback.duration = this.duration;
            }, { once: true });
          }
          return play.call(this);
        };
      });
      await page.getByRole("button", { name: /本机语音对话|Local voice chat/ }).click();
      const finish = page.getByRole("button", { name: /说完了，发送|Finish and send/ });
      await expect(finish).toBeEnabled({ timeout: 30_000 });
      await expect(input).toHaveValue(/(?:二|2)\s*加\s*(?:三|3)[\s\S]*只\s*说\s*结果/, { timeout: 30_000 });
      prompt = await input.inputValue();
      await checkpoint("installed-voice-transcription.png");
      await finish.click();
    } else {
      await input.fill(prompt);
      await page.getByTestId("copilotkit-v2-send").click();
    }
    await expect(answer).toHaveText(/^\s*(?:2\s*\+\s*3\s*=\s*)?(?:5|五)[。.！!]?\s*$/, { timeout: 300_000 });
    if (voiceFixture) {
      await expect.poll(() => page.evaluate(() => window.wsxPlayback.ended), { timeout: 120_000 }).toBe(1);
      const playback = await page.evaluate(() => window.wsxPlayback);
      assert.equal(playback.started, 1);
      assert(playback.duration > 0);
      await writeFile(join(evidence, "installed-voice-playback.json"), JSON.stringify(playback, null, 2) + "\n");
    }
    const answerText = await answer.innerText();
    await expect(page.getByTestId("copilotkit-v2-running-indicator")).toHaveCount(0, { timeout: 60_000 });
    const thread = page.url();
    assert.match(new URL(thread).pathname, /^\/chat\//, "Reply must belong to a persisted thread");
    await checkpoint("installed-chat-reply.png");

    await app.close();
    assert.equal(await launch(), version, "Restart must retain the installed binary version");
    await page.goto(thread);
    await expect(messages).toContainText(prompt);
    await expect(answer).toHaveText(answerText);
    await checkpoint("installed-chat-after-restart.png");
    await writeFile(join(evidence, "installed-build.json"), JSON.stringify({ version, revision: build.sha, model }, null, 2) + "\n");
  } catch (error) {
    if (page && !page.isClosed()) await checkpoint("installed-failure.png").catch(() => {});
    await copyFile(join(profile, "local", "desktop.log"), join(evidence, "installed-desktop.log")).catch(() => {});
    throw error;
  } finally {
    if (app) await app.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

const [executable, evidence, modelStore, voiceFixture] = process.argv.slice(2);
await verify(resolve(executable), resolve(evidence), {
  modelStore: modelStore && resolve(modelStore),
  voiceFixture: voiceFixture && resolve(voiceFixture),
});
