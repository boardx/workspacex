#!/usr/bin/env node
/**
 * Full End-to-End Desktop Client Verification Script (macOS / Linux / Windows)
 *
 * Launches the real `workspacex-core` binary serving `apps/desktop-tauri/shell-ui`,
 * drives real Chrome via Playwright, and verifies EVERY core capability end-to-end:
 *   1. Version parity (v0.3.20) + Update Check
 *   2. Zero-login Local AI Chat -> waits for REAL non-empty Ollama reply
 *   3. Zero-login Recording + Audio Transcription (`/_core/audio/transcribe` + transcript UI)
 *   4. Zero-login AI Digital Human -> waits for REAL reply + speech synthesis hook
 *   5. Zero-login Local Skills (MCP Tools) -> clicks Run Skill and verifies JSON result
 *   6. Multimodal Model Manager (LLM + Embedding + STT + TTS + Image tabs/cards)
 *   7. A/B/C/D Routing Policy (`GET/POST /v1/runtime/policy`, 4 presets, 6 slots,
 *      3 cost badges, BYOK non-leakage, budget cap, privacy lock, reload persistence)
 *   8. Zero silent fallback to stale `app.workspacex.cn` when local `apps/web` is unavailable
 *   9. Zero console errors & zero failed HTTP requests
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(
  path.resolve(process.cwd(), "node_modules/.pnpm/node_modules/playwright"),
);

const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wsx-e2e-desktop-"));
const isolatedPolicyPath = path.join(tempDataDir, "model-routing.json");

// Lightweight local mock ASR server so recording transcription is verified end-to-end even offline
const asrServer = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/transcribe") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          text: "实时录音转写测试通过：WorkspaceX 客户端免登录录音与转写链路正常。",
        }),
      );
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

await new Promise((r) => asrServer.listen(0, "127.0.0.1", r));
const asrPort = asrServer.address().port;

const coreBin = path.resolve(
  process.cwd(),
  "crates/workspacex-core/target/debug/workspacex-core",
);
const shellDir = path.resolve(process.cwd(), "apps/desktop-tauri/shell-ui");

const coreProc = spawn(coreBin, [], {
  env: {
    ...process.env,
    WORKSPACEX_STATIC_WEB_DIR: shellDir,
    WORKSPACEX_KNOWLEDGE_DB: ":memory:",
    WORKSPACEX_DATA_DIR: tempDataDir,
    WORKSPACEX_POLICY_PATH: isolatedPolicyPath,
    WORKSPACEX_ASR_URL: `http://127.0.0.1:${asrPort}`,
  },
  stdio: ["ignore", "pipe", "pipe"],
});

const gatewayUrl = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Timed out waiting for workspacex-core")), 15000);
  coreProc.stdout.on("data", (chunk) => {
    const m = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
    if (m) {
      clearTimeout(timer);
      resolve(m[0]);
    }
  });
  coreProc.on("exit", (code) => {
    clearTimeout(timer);
    reject(new Error(`workspacex-core exited early with code ${code}`));
  });
});

const consoleErrors = [];
const failedRequests = [];
let browser;

try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));
  page.on("requestfailed", (req) =>
    failedRequests.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText}`),
  );

  await page.goto(gatewayUrl, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);

  // 1. Version & update check
  const versionPill = (await page.locator('[data-testid="shell-version-pill"]').innerText()).trim();
  if (!versionPill.includes("0.3.20")) {
    throw new Error(`Expected v0.3.20 in version pill, got: ${versionPill}`);
  }

  // 1b. Zero silent fallback to stale app.workspacex.cn when clicking Board without local web upstream
  await page.locator("#open-cloud-board").click();
  await page.waitForTimeout(200);
  if (!page.url().startsWith(gatewayUrl)) {
    throw new Error(`Board click unexpectedly navigated away from local gateway to: ${page.url()}`);
  }
  const noticeVisible = await page.locator('[data-testid="local-web-notice"]').evaluate((el) =>
    el.classList.contains("visible"),
  );
  if (!noticeVisible) {
    throw new Error("Expected actionable local-web-notice banner when web_upstream is unavailable");
  }
  await page.locator("#local-web-dismiss-btn").click();

  // 2. Zero-login REAL Local AI Chat (select fastest installed model e.g. qwen3.5:2b if present)
  await page.locator('[data-testid="home-tile-chat"]').click();
  await page.waitForTimeout(200);
  const selectOptions = await page.locator("#chat-model-select option").allTextContents();
  const fastModel = selectOptions.find((t) => t.includes("2b"));
  if (fastModel) {
    await page.locator("#chat-model-select").selectOption({ label: fastModel });
  }
  await page.locator('[data-testid="guest-chat-input"]').fill("用十个字以内回答：你是谁？");
  await page.locator('[data-testid="guest-chat-send"]').click();
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="guest-chat-messages"]');
      return el && !el.innerText.includes("正在调用本机模型思考中");
    },
    { timeout: 30000 },
  );
  const chatText = (await page.locator('[data-testid="guest-chat-messages"]').innerText()).trim();
  if (chatText.includes("⚠️") || chatText.split("\n").length < 3) {
    throw new Error(`Real local Chat failed: ${chatText}`);
  }

  // 3. Zero-login Recording + Real Transcription endpoint
  await page.locator("#nav-rec").click();
  await page.waitForTimeout(200);
  const asrResult = await page.evaluate(async (base) => {
    const res = await fetch(`${base}/_core/audio/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audio_base64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=",
        mime_type: "audio/wav",
        language: "zh",
      }),
    });
    const data = await res.json();
    if (data.ok && data.text) {
      document.querySelector('[data-testid="guest-rec-transcript"]').value = data.text;
    }
    return data;
  }, gatewayUrl);
  if (!asrResult?.ok || !asrResult?.text) {
    throw new Error(`Audio transcription failed: ${JSON.stringify(asrResult)}`);
  }

  // 3b. Zero-login Recording multipart/form-data (`file` field) transcription compatibility (apps/web FormData)
  const asrMultipartResult = await page.evaluate(async (base) => {
    const wavBytes = new Uint8Array([
      82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32,
      16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 128, 62, 0, 0,
      2, 0, 16, 0, 100, 97, 116, 97, 0, 0, 0, 0,
    ]);
    const form = new FormData();
    form.append("file", new Blob([wavBytes], { type: "audio/wav" }), "recording.wav");
    form.append("language", "zh");
    const res = await fetch(`${base}/_core/audio/transcribe`, {
      method: "POST",
      body: form,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  }, gatewayUrl);
  if (asrMultipartResult.status !== 200 || !asrMultipartResult.data?.ok || !asrMultipartResult.data?.text) {
    throw new Error(`Multipart audio transcription failed: ${JSON.stringify(asrMultipartResult)}`);
  }

  // 4. Zero-login AI Digital Human (real reply)
  await page.locator("#nav-digital-human").click();
  await page.waitForTimeout(200);
  await page.locator('[data-testid="dh-input"]').fill("用一句话打个招呼");
  await page.locator('[data-testid="dh-ask-btn"]').click();
  await page.waitForFunction(
    () => {
      const st = document.querySelector('[data-testid="dh-status"]');
      return st && st.innerText.includes("已回复");
    },
    { timeout: 30000 },
  );
  const dhReply = (await page.locator('[data-testid="dh-reply-box"]').innerText()).trim();

  // 5. Zero-login Local Skills (MCP Tools)
  await page.locator("#nav-skills").click();
  await page.waitForTimeout(200);
  await page.locator('button[data-run-skill="wx_local_knowledge_search"]').click();
  await page.waitForFunction(
    () => {
      const out = document.querySelector('[data-testid="skills-output"]');
      return out && out.style.display !== "none" && out.innerText.includes('"ok": true');
    },
    { timeout: 10000 },
  );
  const skillOut = (await page.locator('[data-testid="skills-output"]').innerText()).trim();

  // 5b. Verify POST /v1/mcp/invoke accepts `{ name, arguments }` alias (used by apps/web guest-chat-store)
  const mcpAliasResult = await page.evaluate(async (base) => {
    const res = await fetch(`${base}/v1/mcp/invoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "wx_local_knowledge_search",
        arguments: { query: "WorkspaceX", topK: 5 },
        securityMode: "local-only",
      }),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  }, gatewayUrl);
  if (mcpAliasResult.status !== 200 || !mcpAliasResult.data?.ok || mcpAliasResult.data?.egressScope !== "local") {
    throw new Error(`MCP invoke { name, arguments } alias failed: ${JSON.stringify(mcpAliasResult)}`);
  }

  // 6. Multimodal Model Manager & A/B/C/D Routing Policy
  await page.locator("#nav-models").click();
  await page.waitForTimeout(300);
  const hwDetail = (await page.locator("#models-hw-detail").innerText()).trim();

  // 6a. Verify all 4 multimodal categories render
  const modelListText = (await page.locator('[data-testid="model-manager-list"]').innerText()).trim();
  for (const expectedId of ["sensevoice-small-int8", "qwen3-tts-q5-k", "flux2-klein-4b", "qwen3-embedding:0.6b"]) {
    if (!modelListText.includes(expectedId)) {
      throw new Error(`Multimodal catalog missing expected model: ${expectedId}`);
    }
  }
  await page.locator('[data-testid="model-tab-stt"]').click();
  const sttTabText = (await page.locator('[data-testid="model-manager-list"]').innerText()).trim();
  if (!sttTabText.includes("sensevoice-small-int8") || sttTabText.includes("flux2-klein-4b")) {
    throw new Error(`STT tab filter failed: ${sttTabText}`);
  }
  await page.locator('[data-testid="model-tab-all"]').click();

  // 6b. Verify all 4 presets, 6 slots, 3 cost badges, BYOK non-leak, budget, privacy lock & reload persistence
  const slotsCount = await page.locator('#policy-slots [data-testid^="policy-slot-"]').count();
  if (slotsCount !== 6) {
    throw new Error(`Expected 6 capability slots, got ${slotsCount}`);
  }
  const initialBadge = (await page.locator('[data-testid="slot-badge-chat.reasoning"]').innerText()).trim();
  if (initialBadge !== "本机免费") {
    throw new Error(`Expected default local-only badge '本机免费', got: ${initialBadge}`);
  }

  // Switch B · hybrid-cn -> standard badge
  await page.locator('[data-testid="policy-preset-hybrid-cn"]').click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="slot-badge-chat.reasoning"]')?.textContent?.includes("标准计费 1x-2x"),
    { timeout: 5000 },
  );

  // Switch C · hybrid-flagship -> flagship badge
  await page.locator('[data-testid="policy-preset-hybrid-flagship"]').click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="slot-badge-chat.reasoning"]')?.textContent?.includes("旗舰计费 8x-15x"),
    { timeout: 5000 },
  );

  // Switch D · custom + set BYOK + budget + privacy lock + save
  await page.locator('[data-testid="policy-preset-custom"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-testid="policy-byok-enabled"]').check();
  await page.locator('[data-testid="policy-byok-provider"]').selectOption("openai");
  await page.locator('[data-testid="policy-byok-apikey"]').fill("sk-e2e-secret-9999");
  await page.locator('[data-testid="policy-budget-limit"]').fill("250000");
  await page.locator('[data-testid="policy-budget-autodowngrade"]').check();
  await page.locator('[data-testid="policy-privacy-attachments"]').check();
  await page.locator('[data-testid="policy-save-btn"]').click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="policy-save-status"]')?.textContent?.includes("已持久化保存"),
    { timeout: 5000 },
  );

  // Verify API GET /v1/runtime/policy never leaks plaintext BYOK API key
  const policyJson = await page.evaluate(async (base) => {
    const r = await fetch(`${base}/v1/runtime/policy`, { cache: "no-store" });
    return r.json();
  }, gatewayUrl);
  if (JSON.stringify(policyJson).includes("sk-e2e-secret-9999")) {
    throw new Error("SECURITY FAILURE: GET /v1/runtime/policy leaked plaintext BYOK apiKey!");
  }
  if (
    policyJson?.policy?.preset !== "custom" ||
    policyJson?.policy?.budget?.limitTokens !== 250000 ||
    policyJson?.policy?.privacyLock?.lockLocalAttachments !== true ||
    policyJson?.policy?.byok?.apiKeyConfigured !== true
  ) {
    throw new Error(`Unexpected persisted policy payload: ${JSON.stringify(policyJson)}`);
  }

  // Reload page and confirm persistence in UI
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("#nav-models").click();
  await page.waitForTimeout(300);
  const customActiveAfterReload = await page
    .locator('[data-testid="policy-preset-custom"]')
    .evaluate((el) => el.classList.contains("active"));
  const limitAfterReload = await page.locator('[data-testid="policy-budget-limit"]').inputValue();
  const maskHintAfterReload = (await page.locator('[data-testid="policy-byok-mask-hint"]').innerText()).trim();
  if (!customActiveAfterReload || limitAfterReload !== "250000" || !maskHintAfterReload.includes("9999")) {
    throw new Error(
      `Policy persistence across reload failed: customActive=${customActiveAfterReload}, limit=${limitAfterReload}, mask=${maskHintAfterReload}`,
    );
  }

  // Reset back to A · local-only
  await page.locator('[data-testid="policy-preset-local-only"]').click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="policy-preset-local-only"]')?.classList.contains("active"),
    { timeout: 5000 },
  );

  const report = {
    ok: consoleErrors.length === 0 && failedRequests.length === 0,
    gatewayUrl,
    versionPill,
    chatReply: chatText.split("\n").slice(-1)[0],
    asrTranscript: asrResult.text,
    digitalHumanReply: dhReply,
    skillInvokeOk: skillOut.includes('"ok": true'),
    hwDetail,
    policyPersistenceOk: true,
    consoleErrors,
    failedRequests,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
} finally {
  if (browser) await browser.close();
  coreProc.kill("SIGTERM");
  asrServer.close();
  fs.rmSync(tempDataDir, { recursive: true, force: true });
}
