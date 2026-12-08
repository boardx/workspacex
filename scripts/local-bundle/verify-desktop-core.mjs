#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const startedAt = new Date().toISOString();
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const webRoot = join(root, "apps/web");
const { values } = parseArgs({ options: {
  output: { type: "string" },
  executable: { type: "string" },
  "model-store": { type: "string" },
  "voice-fixture": { type: "string" },
  lane: { type: "string", multiple: true },
  list: { type: "boolean" },
} });

const fullstack = "playwright.fullstack-smoke.config.ts";
const browserSuites = {
  "chat-and-suggestions": ["playwright.chat-read.config.ts", "chat-read", [
    "copilotkit-v2-suggestions.spec.ts", "copilotkit-v2-persona-archived.spec.ts",
  ]],
  "projects-recording-whiteboard": [fullstack, "seeded", [
    "core-journey-01-registration.spec.ts", "project-create-smoke.spec.ts",
    "project-invited-list-persistence.spec.ts", "core-journey-05-voice-skill-multichannel-context.spec.ts",
    "whiteboard-live.spec.ts",
  ]],
};
const gaps = {
  "coworkers-presence-messages": "需要覆盖同组织搜索、在线状态、一对一送达、未读清零及跨组织拒绝。",
  "shared-2d-3d-room": "需要覆盖两位协作者分别从 2D、3D 修改同一块白板并验证双向同步。",
  "same-window-modes": "需要用安装包验收同窗本机/在线切换与回切后的会话恢复。",
  "installed-upgrade-rollback": "需要指定上一版和本版安装包，用隔离资料验收升级和回退。",
};
const installed = "installed-model-chat";
const installedVoice = "installed-voice";
const nativeLanes = new Set([installed, installedVoice]);
const names = [...Object.keys(browserSuites), ...nativeLanes, ...Object.keys(gaps)];
if (values.list) {
  for (const name of names) console.log(name, gaps[name] ? `[blocked] ${gaps[name]}` : "");
  process.exit(0);
}
const requiredImages = {
  "chat-and-suggestions": [],
  "projects-recording-whiteboard": [
    "project-recording-restored.png", "project-agent-reply.png",
    "whiteboard-offline-edit.png", "whiteboard-reconnected.png", "whiteboard-owner.png", "whiteboard-editor.png",
  ],
  [installed]: ["installed-home.png", "installed-models.png", "installed-chat-reply.png", "installed-chat-after-restart.png"],
  [installedVoice]: ["installed-voice-transcription.png", "installed-chat-reply.png", "installed-chat-after-restart.png"],
};
const selected = [...new Set(values.lane ?? names)];
for (const name of selected) {
  if (!names.includes(name)) throw new Error(`Unknown lane: ${name}. See --list.`);
}

const outputParent = resolve(values.output ?? join(root, "outputs", "desktop-core"));
await mkdir(outputParent, { recursive: true });
const output = await mkdtemp(join(outputParent, `${process.platform}-`));
const results = [];
console.log(`Desktop evidence: ${output}`);

async function saveReport() {
  const temporary = join(output, "report.json.tmp");
  await writeFile(temporary, JSON.stringify({
    startedAt, platform: process.platform, scope: values.lane ? "selected" : "all",
    selected, results,
  }, null, 2) + "\n");
  await rename(temporary, join(output, "report.json"));
}

function run(command, args, logPath) {
  return new Promise((done, fail) => {
    const log = createWriteStream(logPath);
    log.once("error", fail);
    const child = spawn(command, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.pipe(process.stdout, { end: false });
    child.stderr.pipe(process.stderr, { end: false });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.once("error", fail);
    child.once("close", (code, signal) => log.end(() => done({ code, signal })));
  });
}

async function browser([config, project, specs], outputDir) {
  const wrapper = `.desktop-core-${process.pid}.config.ts`;
  const path = join(webRoot, wrapper);
  // Explicit project selection preserves fixture and webServer configuration.
  await writeFile(path, `import base from ${JSON.stringify(`./${config}`)};
export default { ...base, use: { ...base.use, screenshot: "on" } };
`, { flag: "wx" });
  try {
    return await run("pnpm", ["exec", "tsx", ".harness/scripts/with-test-isolation.ts", "--",
      "pnpm", "--filter", "web", "exec", "playwright", "test", "--config", path, "--project", project,
      "--workers", "1", "--output", outputDir, ...specs], join(outputDir, "run.log"));
  } finally {
    await rm(path, { force: true });
  }
}

const executable = values.executable && resolve(values.executable);
const modelStore = values["model-store"] ? resolve(values["model-store"]) : "";
const voiceFixture = values["voice-fixture"] ? resolve(values["voice-fixture"]) : "";
await saveReport();
for (const name of selected) {
  const missing = gaps[name]
    ?? (nativeLanes.has(name) && !executable ? "Pass --executable with a packaged WorkspaceX binary." : undefined)
    ?? (nativeLanes.has(name) && !["darwin", "win32"].includes(process.platform) ? "Installed lanes require macOS or Windows." : undefined)
    ?? (name === installedVoice && !voiceFixture ? "Pass --voice-fixture with the spoken arithmetic WAV." : undefined)
    ?? (name in browserSuites && process.platform === "win32" ? "Run isolated browser stacks on macOS or Linux." : undefined);
  if (missing) {
    results.push({ name, status: "blocked", detail: missing });
    await saveReport();
    console.log(`blocked ${name}: ${missing}`);
    continue;
  }
  const dir = join(output, name);
  await mkdir(dir);
  try {
    const result = nativeLanes.has(name)
      ? await run(process.execPath, [join(root, "apps/desktop/test/desktop-core-installed.mjs"),
        executable, dir, modelStore, name === installedVoice ? voiceFixture : ""], join(dir, "run.log"))
      : await browser(browserSuites[name], dir);
    const images = (await readdir(dir, { recursive: true })).filter(path => path.endsWith(".png")).sort();
    const imageNames = new Set(images.map(path => basename(path)));
    const missingImages = requiredImages[name].filter(file => !imageNames.has(file));
    const completeImages = images.length > 0 && missingImages.length === 0;
    const status = result.code === 77 ? "blocked" : result.code === 0 && completeImages ? "passed" : "failed";
    const detail = status === "blocked"
      ? (await readFile(join(dir, "blocked.txt"), "utf8")).trim()
      : result.code === 0 && !completeImages ? `Missing screenshot evidence: ${missingImages.join(", ") || "no PNG files"}` : undefined;
    results.push({ name, status, ...result, detail, log: join(name, "run.log"), images });
  } catch (error) {
    results.push({ name, status: "failed", detail: error.message });
  }
  await saveReport();
  console.log(`${results.at(-1).status} ${name}`);
}
if (results.some(({ status }) => status !== "passed")) process.exitCode = 1;
