import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHELL_HTML_PATH = path.resolve(__dirname, "../shell-ui/index.html");
const SHELL_HTML = fs.readFileSync(SHELL_HTML_PATH, "utf8");

// Follow the actual build config. A regression to bundling the preview launcher
// must fail even when its own offline-only tests still pass.
const configDir = path.resolve(__dirname, "../src-tauri");
const conf = JSON.parse(fs.readFileSync(path.join(configDir, "tauri.conf.json"), "utf8"));
const production = path.resolve(configDir, conf.build.frontendDist);
const entry = fs.readFileSync(path.join(production, "index.html"), "utf8");
const start = fs.readFileSync(path.join(production, "start.js"), "utf8");

async function bootInstaller({ native = {}, health = {}, status = {}, timeout = false } = {}) {
  const gateway_url = "http://127.0.0.1:39120";
  const calls = [];
  const navigations = [];
  const retry = { hidden: true };
  let reloads = 0;
  let polls = 0;
  await vm.runInNewContext(start, {
    window: {
      location: {
        search: "?stay_launcher=1&view=chat&guest=1",
        replace(url) { navigations.push(url); },
        reload() { reloads++; },
      },
      __TAURI__: { core: { async invoke(cmd) {
        calls.push(cmd);
        return { gateway_url, isolated_mode: false, ...native };
      } } },
    },
    document: { documentElement: {}, getElementById: id => id === "retry" ? retry : {} },
    navigator: { language: "en-US" },
    fetch: async url => {
      calls.push(url.href);
      return {
        ok: true,
        json: async () => url.pathname === "/_core/health"
          ? { ok: true, gateway_url, isolated_mode: false, ...health }
          : { ok: true, gateway_url, web_mode: "upstream-proxy", web_reachable: ++polls > 1, ...status },
      };
    },
    URL, AbortController,
    setTimeout(fn, ms) { if (timeout || ms < 1000) fn(); },
    clearTimeout() {},
  });
  if (!retry.hidden) retry.onclick();
  return { calls, navigations, reloads };
}

test("installed client waits for Web and replaces the first page with login on the existing origin", async () => {
  assert.match(entry, /src="\.\/start\.js"/);
  assert.doesNotMatch(entry, /免登录|guest=1|local-web-notice/);
  const result = await bootInstaller();
  assert.deepEqual(result.calls, [
    "get_desktop_info",
    "http://127.0.0.1:39120/_core/health",
    "http://127.0.0.1:39120/_core/status",
    "http://127.0.0.1:39120/_core/status",
  ]);
  assert.deepEqual(result.navigations, ["http://localhost:39120/login"]);
  assert.equal(result.reloads, 0);
});

test("failed startup offers retry without falling back to a guest workspace or another origin", async () => {
  for (const options of [
    { native: { gateway_url: "https://app.workspacex.cn" } },
    { native: { isolated_mode: true } },
    { health: { isolated_mode: true } },
    { health: { ok: false } },
    { status: { isolated_mode: true } },
    { status: { gateway_url: "http://127.0.0.1:1234" } },
    { timeout: true },
  ]) {
    const result = await bootInstaller(options);
    assert.deepEqual(result.navigations, []);
    assert.equal(result.reloads, 1);
    if (options.native) assert.deepEqual(result.calls, ["get_desktop_info"]);
  }
});

function extractInlineScript(html) {
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match && match[1], "Expected inline <script> block in shell-ui/index.html");
  return match[1];
}

class SyntheticClassList {
  constructor() {
    this._set = new Set();
  }
  add(...names) {
    for (const n of names) this._set.add(n);
  }
  remove(...names) {
    for (const n of names) this._set.delete(n);
  }
  toggle(name, force) {
    if (force === undefined) {
      if (this._set.has(name)) {
        this._set.delete(name);
        return false;
      }
      this._set.add(name);
      return true;
    }
    if (force) this._set.add(name);
    else this._set.delete(name);
    return Boolean(force);
  }
  contains(name) {
    return this._set.has(name);
  }
}

class SyntheticElement {
  constructor(id = "", tagName = "div") {
    this.id = id;
    this.tagName = tagName.toUpperCase();
    this.textContent = "";
    this._innerHTML = "";
    this.value = "";
    this.disabled = false;
    this.checked = false;
    this.style = {};
    this.dataset = {};
    this.classList = new SyntheticClassList();
    this.children = [];
    this.onclick = null;
    this.onchange = null;
    this.oninput = null;
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this._attrs = new Map();
    this._listeners = new Map();
  }
  get innerHTML() {
    return this._innerHTML;
  }
  set innerHTML(val) {
    this._innerHTML = String(val ?? "");
    if (this._innerHTML === "") {
      this.children = [];
    }
  }
  setAttribute(name, value) {
    this._attrs.set(String(name), String(value));
  }
  getAttribute(name) {
    return this._attrs.has(String(name)) ? this._attrs.get(String(name)) : null;
  }
  addEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    list.push(fn);
    this._listeners.set(type, list);
  }
  appendChild(child) {
    this.children.push(child);
    return child;
  }
  remove() {}
  focus() {}
  querySelector() {
    return new SyntheticElement("", "button");
  }
  querySelectorAll() {
    return [];
  }
  click() {
    let result;
    if (typeof this.onclick === "function") {
      result = this.onclick({ preventDefault() {}, stopPropagation() {}, target: this });
    }
    const listeners = this._listeners.get("click") || [];
    for (const fn of listeners) {
      fn({ preventDefault() {}, stopPropagation() {}, target: this });
    }
    return result;
  }
}

function findNodeByTestId(node, testId) {
  if (!node) return null;
  if (node.dataset?.testid === testId || node.getAttribute?.("data-testid") === testId) {
    return node;
  }
  for (const child of node.children || []) {
    const found = findNodeByTestId(child, testId);
    if (found) return found;
  }
  return null;
}

async function runShellUi({
  origin = "http://127.0.0.1:41234",
  search = "",
  tauriInvoke = null,
  fetchHandler = null,
} = {}) {
  const scriptSource = extractInlineScript(SHELL_HTML);
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, new SyntheticElement(id));
    return elements.get(id);
  };

  const fetchCalls = [];
  const tauriCalls = [];
  const openCalls = [];
  const intervals = [];
  const clearedIntervals = new Set();
  const timeouts = [];
  const clearedTimeouts = new Set();
  const docListeners = new Map();
  const store = new Map();

  const locationObj = {
    origin,
    href: `${origin}/${search}`,
  };

  const windowObj = {
    location: locationObj,
    open(url, target, features) {
      openCalls.push({ url, target, features });
      return null;
    },
    speechSynthesis: {
      cancel() {},
      speak() {},
    },
    __TAURI__: tauriInvoke
      ? {
          core: {
            async invoke(cmd, args) {
              tauriCalls.push({ cmd, args });
              return tauriInvoke(cmd, args);
            },
          },
        }
      : undefined,
  };

  const docElement = new SyntheticElement("html", "html");
  docElement.lang = "zh-Hans";

  const documentObj = {
    documentElement: docElement,
    getElementById: getEl,
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    },
    createElement(tag) {
      return new SyntheticElement("", tag);
    },
    addEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      list.push(fn);
      docListeners.set(type, list);
    },
    dispatchClick(target) {
      let prevented = false;
      const ev = {
        target,
        preventDefault() {
          prevented = true;
        },
        stopPropagation() {},
      };
      for (const fn of docListeners.get("click") || []) {
        fn(ev);
      }
      return { prevented };
    },
  };

  const mockFetch = async (url, opts) => {
    fetchCalls.push({ url: String(url), opts });
    if (fetchHandler) {
      return fetchHandler(String(url), opts);
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {};
      },
      async text() {
        return "{}";
      },
    };
  };

  const context = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: { language: "zh-CN" },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        store.set(k, String(v));
      },
    },
    fetch: mockFetch,
    URL,
    Date,
    Math,
    JSON,
    Promise,
    Error,
    Number,
    Set,
    Map,
    String,
    Boolean,
    Array,
    Object,
    console,
    setInterval(fn, ms) {
      const id = intervals.length + 1;
      intervals.push({ id, fn, ms });
      return id;
    },
    clearInterval(id) {
      clearedIntervals.add(id);
    },
    setTimeout(fn, ms) {
      const id = timeouts.length + 1;
      timeouts.push({ id, fn, ms });
      return id;
    },
    clearTimeout(id) {
      clearedTimeouts.add(id);
    },
    AbortController,
    structuredClone,
  });

  const promise = vm.runInContext(scriptSource, context, {
    filename: "apps/desktop-tauri/shell-ui/index.html",
  });
  await promise;

  const findByTestId = (testId, rootId = "hw-models") => {
    if (rootId) {
      const found = findNodeByTestId(getEl(rootId), testId);
      if (found) return found;
    }
    for (const el of elements.values()) {
      const found = findNodeByTestId(el, testId);
      if (found) return found;
    }
    return null;
  };

  return {
    getEl,
    findByTestId,
    documentObj,
    locationObj,
    fetchCalls,
    tauriCalls,
    openCalls,
    intervals,
    clearedIntervals,
    timeouts,
    clearedTimeouts,
    activeIntervals: () => intervals.filter((t) => !clearedIntervals.has(t.id)),
    activeTimeouts: () => timeouts.filter((t) => !clearedTimeouts.has(t.id)),
  };
}

function makeJsonResponse(body, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

// ============================================================================
// NEGATIVE FAIL-CLOSED TESTS
// ============================================================================

test("[NEGATIVE] Test 1: get_desktop_info throws AND /_core/health fails -> fail-closed unknown, no cloud nav, 0 update/model/local-web probes", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") throw new Error("IPC bridge unavailable");
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        throw new Error("ECONNREFUSED");
      }
      throw new Error(`Unexpected fetch when identity unknown: ${url}`);
    },
  });

  // Tried get_desktop_info then fell back to /_core/health
  assert.deepEqual(
    env.tauriCalls.map((c) => c.cmd),
    ["get_desktop_info"],
  );
  assert.equal(env.fetchCalls.length, 1);
  assert.match(env.fetchCalls[0].url, /\/_core\/health$/);
  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "unknown");

  // Notice displayed
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  assert.equal(
    env.getEl("local-web-notice-text").textContent,
    "桌面运行身份未确认（get_desktop_info 与 /_core/health 均失败），已安全禁用更新检查与外部云端跳转。",
  );

  // Controls disabled with aria-disabled="true"
  for (const id of ["login-btn", "check-update-btn", "ver-pill", "install-all-default-btn"]) {
    assert.equal(env.getEl(id).disabled, true, `#${id} must be disabled`);
    assert.equal(
      env.getEl(id).getAttribute("aria-disabled"),
      "true",
      `#${id} must have aria-disabled="true"`,
    );
  }

  // Clicking #login-btn or cloud buttons does NOT navigate to cloud
  env.getEl("login-btn").click();
  assert.equal(env.locationObj.href, "http://127.0.0.1:41234/");
  env.getEl("open-cloud-3d").click();
  assert.equal(env.locationObj.href, "http://127.0.0.1:41234/");
  env.getEl("open-cloud-skills-btn").click();
  assert.equal(env.locationObj.href, "http://127.0.0.1:41234/");

  // 0 update-check fetches, 0 model/local-web probes, 0 timers
  const urls = env.fetchCalls.map((c) => c.url);
  assert.equal(urls.filter((u) => u.includes("/_core/update-check")).length, 0);
  assert.equal(urls.filter((u) => u.includes("/_core/models/status")).length, 0);
  assert.equal(urls.filter((u) => u.includes("/_core/status")).length, 0);
  assert.equal(env.tauriCalls.filter((c) => c.cmd === "check_for_update").length, 0);
  assert.equal(env.activeIntervals().length, 0);
  assert.equal(env.activeTimeouts().length, 0);
});

test("[NEGATIVE] Test 2: get_desktop_info throws AND /_core/health returns isolated_mode=true -> fallback resolves isolated, update/cloud/probes blocked", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") throw new Error("IPC timeout");
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: true, version: "0.3.22" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // Fallback hit /_core/health
  assert.ok(env.fetchCalls.some((c) => c.url.endsWith("/_core/health")));
  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "isolated");

  // Update & login remain blocked
  for (const id of ["login-btn", "check-update-btn", "ver-pill", "install-all-default-btn"]) {
    assert.equal(env.getEl(id).disabled, true, `#${id} must be disabled in isolated mode`);
    assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
  }

  env.getEl("login-btn").click();
  assert.equal(env.locationObj.href, "http://127.0.0.1:41234/");
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);

  // 0 update-check, 0 models/status, 0 voice/status, 0 /_core/status, 0 timers
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/update-check")).length, 0);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/models/status")).length, 0);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/voice/status")).length, 0);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/status")).length, 0);
  assert.equal(env.tauriCalls.filter((c) => c.cmd === "check_for_update").length, 0);
  assert.equal(env.activeIntervals().length, 0);
  assert.equal(env.activeTimeouts().length, 0);
});

test("[NEGATIVE] Test 3: get_desktop_info & /_core/health agree on isolated_mode=true -> update/cloud/probes/timers all blocked", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return { isolated_mode: true, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: true, version: "0.3.28" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // Cross-checked /_core/health
  assert.equal(env.fetchCalls.filter((c) => c.url.endsWith("/_core/health")).length, 1);
  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "isolated");

  // Update & login blocked
  for (const id of ["login-btn", "check-update-btn", "ver-pill", "install-all-default-btn"]) {
    assert.equal(env.getEl(id).disabled, true);
    assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
  }
  env.getEl("login-btn").click();
  assert.equal(env.locationObj.href, "http://127.0.0.1:41234/");

  // 0 update-check, 0 model/voice/status probes, 0 timers
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/update-check")).length, 0);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/models/status")).length, 0);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/voice/status")).length, 0);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/status")).length, 0);
  assert.equal(env.tauriCalls.filter((c) => c.cmd === "check_for_update").length, 0);
  assert.equal(env.activeIntervals().length, 0);
  assert.equal(env.activeTimeouts().length, 0);
});

test("[NEGATIVE] Test 4: get_desktop_info returns non-boolean or missing isolated_mode + health fails -> fail-closed conflict", async () => {
  const invalidPayloads = [
    { version: "0.3.22" },
    { isolated_mode: null, version: "0.3.22" },
    { isolated_mode: "false", version: "0.3.22" },
    { isolated_mode: 0, version: "0.3.22" },
  ];

  for (const payload of invalidPayloads) {
    const env = await runShellUi({
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") return payload;
        throw new Error(`Unexpected Tauri command: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) {
          throw new Error("ECONNREFUSED");
        }
        throw new Error(`Unexpected fetch for invalid get_desktop_info (${JSON.stringify(payload)}): ${url}`);
      },
    });

    assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "conflict");
    assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
    for (const id of ["login-btn", "check-update-btn", "ver-pill", "install-all-default-btn"]) {
      assert.equal(env.getEl(id).disabled, true, `#${id} must be disabled for ${JSON.stringify(payload)}`);
      assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
    }
    env.getEl("login-btn").click();
    assert.equal(env.locationObj.href, "http://127.0.0.1:41234/");
    assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/update-check")).length, 0);
    assert.equal(env.tauriCalls.filter((c) => c.cmd === "check_for_update").length, 0);
    assert.equal(env.activeIntervals().length, 0);
    assert.equal(env.activeTimeouts().length, 0);
  }
});

test("[NEGATIVE] Test 5: /_core/health returns { ok: true } (missing isolated_mode) -> fail-closed conflict", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") throw new Error("IPC error");
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true });
      }
      throw new Error(`Unexpected fetch when /_core/health missing isolated_mode: ${url}`);
    },
  });

  assert.equal(env.fetchCalls.length, 1);
  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "conflict");
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  for (const id of ["login-btn", "check-update-btn", "ver-pill", "install-all-default-btn"]) {
    assert.equal(env.getEl(id).disabled, true);
    assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
  }
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/update-check")).length, 0);
  assert.equal(env.activeIntervals().length, 0);
  assert.equal(env.activeTimeouts().length, 0);
});

test("[NEGATIVE] Test 6: /_core/health returns ok=false, non-boolean isolated_mode, or HTTP 500 -> fail-closed conflict", async () => {
  const badHealthResponses = [
    { ok: true, status: 200, body: { ok: false, isolated_mode: false } },
    { ok: true, status: 200, body: { ok: true, isolated_mode: null } },
    { ok: true, status: 200, body: { ok: true, isolated_mode: "false" } },
    { ok: false, status: 500, body: { ok: true, isolated_mode: false } },
  ];

  for (const resp of badHealthResponses) {
    const env = await runShellUi({
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") throw new Error("IPC error");
        throw new Error(`Unexpected Tauri command: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) {
          return makeJsonResponse(resp.body, { ok: resp.ok, status: resp.status });
        }
        throw new Error(`Unexpected fetch for bad health (${JSON.stringify(resp)}): ${url}`);
      },
    });

    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "conflict");
    assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
    for (const id of ["login-btn", "check-update-btn", "ver-pill", "install-all-default-btn"]) {
      assert.equal(env.getEl(id).disabled, true);
      assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
    }
    assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/update-check")).length, 0);
    assert.equal(env.activeIntervals().length, 0);
    assert.equal(env.activeTimeouts().length, 0);
  }
});

test("[NEGATIVE] Test 7: non-loopback gatewayUrl refuses /_core/health fetch (0 fetches, fail-closed)", async () => {
  const env = await runShellUi({
    origin: "https://evil.example",
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") throw new Error("IPC error");
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      throw new Error(`Should never fetch non-loopback URL: ${url}`);
    },
  });

  assert.equal(env.fetchCalls.length, 0);
  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "unknown");
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  for (const id of ["login-btn", "check-update-btn", "ver-pill", "install-all-default-btn"]) {
    assert.equal(env.getEl(id).disabled, true);
    assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
  }
  assert.equal(env.activeIntervals().length, 0);
  assert.equal(env.activeTimeouts().length, 0);
});

test("[NEGATIVE] Test 8: tauri.core.invoke('open_in_browser') rejects -> MUST NOT call window.open (0 calls, notice shown)", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return { isolated_mode: false, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
      }
      if (cmd === "check_for_update") {
        return { ok: true, update_available: false, current_version: "0.3.28" };
      }
      if (cmd === "open_in_browser") {
        throw new Error("denied by Rust isolated guard");
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: false, version: "0.3.28" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/_core/models/status")) {
        return makeJsonResponse({ models: [], ollama_running: false });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJsonResponse({ stt_ready: false, tts_ready: false });
      }
      if (url.includes("/_core/status")) {
        return makeJsonResponse({ web_mode: "embedded", web_reachable: false });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  env.getEl("models-download-ollama-btn").click();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(env.tauriCalls.filter((c) => c.cmd === "open_in_browser").length, 1);
  assert.equal(env.openCalls.length, 0, "MUST NOT downgrade to window.open when open_in_browser rejects");
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  assert.match(env.getEl("local-web-notice-text").textContent, /denied by Rust isolated guard/);
});

test("[NEGATIVE] Test 9: isolatedMode=true with non-loopback aidt_studio_url -> refuses navigation and shows notice", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return {
          isolated_mode: true,
          version: "0.3.28",
          gateway_url: "http://127.0.0.1:41234",
          aidt_studio_bundled: true,
          aidt_studio_url: "https://evil.example",
        };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: true, version: "0.3.28" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  env.getEl("open-cloud-aidt").click();
  assert.equal(env.locationObj.href, "http://127.0.0.1:41234/");
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  assert.match(env.getEl("local-web-notice-text").textContent, /非本机 AIDT/);
});

test("[NEGATIVE] Test 12: Manual probes & #install-all-default-btn blocked under unknown, isolated, and conflict states -> 0 outbound probe fetches & 0 navigation calls", async () => {
  const scenarios = [
    {
      name: "unknown",
      expectedState: "unknown",
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") throw new Error("IPC unavailable");
        throw new Error(`Unexpected Tauri command: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) throw new Error("ECONNREFUSED");
        throw new Error(`Unexpected fetch in unknown state: ${url}`);
      },
    },
    {
      name: "isolated",
      expectedState: "isolated",
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") {
          return { isolated_mode: true, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
        }
        throw new Error(`Unexpected Tauri command: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) return makeJsonResponse({ ok: true, isolated_mode: true });
        if (url.includes("/v1/runtime/policy")) return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
        if (url.includes("/v1/mcp/tools")) return makeJsonResponse({ tools: [] });
        throw new Error(`Unexpected probe fetch in isolated state: ${url}`);
      },
    },
    {
      name: "conflict",
      expectedState: "conflict",
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") {
          return { isolated_mode: false, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
        }
        throw new Error(`Unexpected Tauri command: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) return makeJsonResponse({ ok: true, isolated_mode: true });
        throw new Error(`Unexpected fetch in conflict state: ${url}`);
      },
    },
  ];

  for (const sc of scenarios) {
    const env = await runShellUi({
      tauriInvoke: sc.tauriInvoke,
      fetchHandler: sc.fetchHandler,
    });

    assert.equal(
      env.getEl("local-web-notice").getAttribute("data-identity-state"),
      sc.expectedState,
      `scenario ${sc.name} identity state`,
    );

    const baselineFetchCount = env.fetchCalls.length;
    const baselineTauriCount = env.tauriCalls.length;

    // Trigger EVERY manual probe & cloud/update/workspace/install-all-default click handler
    const manualButtons = [
      "hw-recheck-btn",
      "local-web-retry-btn",
      "home-start-ollama-btn",
      "models-start-ollama-btn",
      "models-download-ollama-btn",
      "install-all-default-btn",
      "check-update-btn",
      "ver-pill",
      "login-btn",
      "open-cloud-board",
      "open-cloud-3d",
      "open-cloud-aidt",
      "open-cloud-dh-btn",
      "open-cloud-skills-btn",
      "open-full-web-chat-btn",
    ];
    for (const id of manualButtons) {
      await env.getEl(id).click();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Also test manual chat/digital-human/policy-save/skills-refresh under unknown & conflict
    if (sc.expectedState !== "isolated") {
      env.getEl("chat-input").value = "hello";
      await env.getEl("chat-send-btn").click();
      env.getEl("dh-input").value = "hi";
      await env.getEl("dh-ask-btn").click();
      await env.getEl("policy-save-btn").click();
      await env.getEl("skills-refresh-btn").click();
    }

    assert.equal(
      env.fetchCalls.length,
      baselineFetchCount,
      `[${sc.name}] manual clicks MUST cause 0 new outbound fetches`,
    );
    assert.equal(
      env.tauriCalls.length,
      baselineTauriCount,
      `[${sc.name}] manual clicks MUST cause 0 new Tauri IPC calls`,
    );
    assert.equal(env.openCalls.length, 0, `[${sc.name}] 0 window.open calls`);
    assert.equal(env.locationObj.href, "http://127.0.0.1:41234/", `[${sc.name}] location.href must not change`);
    assert.equal(env.activeIntervals().length, 0, `[${sc.name}] 0 active intervals`);
    assert.equal(env.activeTimeouts().length, 0, `[${sc.name}] 0 active timeouts`);
    assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true, `[${sc.name}] notice visible`);
  }
});

test("[NEGATIVE] Test 13: Navigation & auto-probe residuals blocked (delayed timers, anchor clicks, window.open, location) under unknown/isolated/conflict", async () => {
  const scenarios = [
    {
      name: "unknown",
      tauriInvoke: async () => { throw new Error("IPC down"); },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) throw new Error("ECONNREFUSED");
        throw new Error(`Unexpected fetch: ${url}`);
      },
    },
    {
      name: "isolated",
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") {
          return {
            isolated_mode: true,
            version: "0.3.28",
            gateway_url: "http://127.0.0.1:41234",
            aidt_studio_bundled: true,
            aidt_studio_url: "http://127.0.0.1:41234/aidt",
          };
        }
        throw new Error(`Unexpected Tauri command: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) return makeJsonResponse({ ok: true, isolated_mode: true });
        if (url.includes("/v1/runtime/policy")) return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
        if (url.includes("/v1/mcp/tools")) return makeJsonResponse({ tools: [] });
        throw new Error(`Unexpected fetch: ${url}`);
      },
    },
    {
      name: "conflict",
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") {
          return { isolated_mode: true, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
        }
        throw new Error(`Unexpected Tauri command: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) return makeJsonResponse({ ok: true, isolated_mode: false });
        throw new Error(`Unexpected fetch: ${url}`);
      },
    },
  ];

  for (const sc of scenarios) {
    const env = await runShellUi({
      tauriInvoke: sc.tauriInvoke,
      fetchHandler: sc.fetchHandler,
    });

    // 0 timers scheduled at boot (no reconnect loops, no 30m update polling)
    assert.equal(env.intervals.length, 0, `[${sc.name}] 0 setInterval timers`);
    assert.equal(env.timeouts.length, 0, `[${sc.name}] 0 setTimeout timers`);

    // Anchor click interception blocks external <a href> navigation
    const anchor = new SyntheticElement("", "a");
    anchor.setAttribute("href", "https://app.workspacex.cn/login");
    const res = env.documentObj.dispatchClick(anchor);
    assert.equal(res.prevented, true, `[${sc.name}] external anchor click must be prevented`);

    // AIDT bundled click and external download click do not navigate or open browser
    env.getEl("open-cloud-aidt").click();
    env.getEl("models-download-ollama-btn").click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(env.locationObj.href, "http://127.0.0.1:41234/", `[${sc.name}] no location.href navigation`);
    assert.equal(env.openCalls.length, 0, `[${sc.name}] no window.open calls`);
    assert.equal(env.tauriCalls.filter((c) => c.cmd === "open_in_browser").length, 0, `[${sc.name}] no open_in_browser IPC`);
  }
});

test("[NEGATIVE] Test 14: Native vs Core identity conflict (native=true vs core=false) -> fail-closed 'conflict'", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return { isolated_mode: true, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: false, version: "0.3.28" });
      }
      throw new Error(`Unexpected fetch after conflict: ${url}`);
    },
  });

  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "conflict");
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  assert.match(env.getEl("local-web-notice-text").textContent, /身份冲突/);
  for (const id of ["login-btn", "check-update-btn", "ver-pill", "hw-recheck-btn", "local-web-retry-btn", "install-all-default-btn"]) {
    assert.equal(env.getEl(id).disabled, true, `#${id} must be disabled on conflict`);
    assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
  }
  assert.equal(env.fetchCalls.length, 1);
  assert.equal(env.tauriCalls.length, 1);
  assert.equal(env.activeIntervals().length, 0);
  assert.equal(env.activeTimeouts().length, 0);
});

test("[NEGATIVE] Test 15: Native vs Core identity conflict (native=false vs core=true) -> fail-closed 'conflict', NEVER downgraded to normal", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return { isolated_mode: false, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: true, version: "0.3.28" });
      }
      throw new Error(`Unexpected fetch after conflict: ${url}`);
    },
  });

  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "conflict");
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  assert.match(env.getEl("local-web-notice-text").textContent, /身份冲突/);
  for (const id of ["login-btn", "check-update-btn", "ver-pill", "hw-recheck-btn", "local-web-retry-btn", "install-all-default-btn"]) {
    assert.equal(env.getEl(id).disabled, true, `#${id} must be disabled on conflict`);
    assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
  }
  env.getEl("login-btn").click();
  env.getEl("check-update-btn").click();
  assert.equal(env.locationObj.href, "http://127.0.0.1:41234/");
  assert.equal(env.fetchCalls.length, 1);
  assert.equal(env.tauriCalls.length, 1);
  assert.equal(env.activeIntervals().length, 0);
  assert.equal(env.activeTimeouts().length, 0);
});

test("[NEGATIVE] Test 16: Native isolated_mode=false vs Core malformed / ok:false / HTTP 500 / unreachable -> fail-closed (never normal)", async () => {
  const cases = [
    { label: "ok:false", expectedState: "conflict", resp: () => makeJsonResponse({ ok: false, isolated_mode: false }) },
    { label: "missing isolated_mode", expectedState: "conflict", resp: () => makeJsonResponse({ ok: true }) },
    { label: "string isolated_mode", expectedState: "conflict", resp: () => makeJsonResponse({ ok: true, isolated_mode: "false" }) },
    { label: "HTTP 500", expectedState: "conflict", resp: () => makeJsonResponse({ ok: true, isolated_mode: false }, { ok: false, status: 500 }) },
    { label: "ECONNREFUSED", expectedState: "unknown", resp: () => { throw new Error("ECONNREFUSED"); } },
  ];

  for (const c of cases) {
    const env = await runShellUi({
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") {
          return { isolated_mode: false, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
        }
        throw new Error(`Unexpected Tauri command (${c.label}): ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) {
          return c.resp();
        }
        throw new Error(`Unexpected fetch (${c.label}): ${url}`);
      },
    });

    assert.equal(
      env.getEl("local-web-notice").getAttribute("data-identity-state"),
      c.expectedState,
      `[${c.label}] must stay fail-closed (${c.expectedState})`,
    );
    assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
    for (const id of ["login-btn", "check-update-btn", "ver-pill", "install-all-default-btn"]) {
      assert.equal(env.getEl(id).disabled, true, `[${c.label}] #${id} must be disabled`);
      assert.equal(env.getEl(id).getAttribute("aria-disabled"), "true");
    }
    assert.equal(env.fetchCalls.length, 1, `[${c.label}] only /_core/health attempted`);
    assert.equal(env.tauriCalls.filter((t) => t.cmd === "check_for_update").length, 0);
    assert.equal(env.activeIntervals().length, 0);
    assert.equal(env.activeTimeouts().length, 0);
  }
});

test("[NEGATIVE] Test 17: Late /_core/status response contradicting Native isolated_mode latches to 'conflict' and clears timers", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return { isolated_mode: false, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
      }
      if (cmd === "check_for_update") {
        return { ok: true, update_available: false, current_version: "0.3.28" };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: false, version: "0.3.28" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/_core/models/status")) {
        return makeJsonResponse({ models: [], ollama_running: false });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJsonResponse({ stt_ready: false, tts_ready: false });
      }
      if (url.includes("/_core/status")) {
        // Contradicts Native isolated_mode=false!
        return makeJsonResponse({ web_mode: "embedded", web_reachable: false, isolated_mode: true });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "conflict");
  assert.match(env.getEl("local-web-notice-text").textContent, /身份冲突/);
  assert.equal(env.activeIntervals().length, 0, "periodic update interval must be cleared on late conflict");
  assert.equal(env.activeTimeouts().length, 0, "local-web poll timeout must not be active on late conflict");
  assert.equal(env.getEl("login-btn").disabled, true);
  assert.equal(env.getEl("check-update-btn").disabled, true);
  assert.equal(env.getEl("install-all-default-btn").disabled, true);
});

// ============================================================================
// POSITIVE REGRESSION TESTS
// ============================================================================

test("[POSITIVE] Test 10: isolatedMode=true with isolated_models_ready=true explicitly runs model & voice startup probes", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return {
          isolated_mode: true,
          isolated_models_ready: true,
          version: "0.3.28",
          gateway_url: "http://127.0.0.1:41234",
        };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: true, version: "0.3.28" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/_core/models/status")) {
        return makeJsonResponse({ models: [], ollama_running: false });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJsonResponse({ stt_ready: false, tts_ready: false });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "isolated");
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/models/status")).length, 1);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/voice/status")).length, 1);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/update-check")).length, 0);
  assert.equal(env.fetchCalls.filter((c) => c.url.includes("/_core/status")).length, 0);
});

test("[POSITIVE] Test 11: get_desktop_info & /_core/health agree on isolated_mode=false -> normal desktop enables update button & normal startup", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return { isolated_mode: false, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
      }
      if (cmd === "check_for_update") {
        return { ok: true, update_available: false, current_version: "0.3.28" };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: false, version: "0.3.28" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "hybrid-cn" }, presets: [] });
      }
      if (url.includes("/_core/models/status")) {
        return makeJsonResponse({ models: [], ollama_running: false });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJsonResponse({ stt_ready: false, tts_ready: false });
      }
      if (url.includes("/_core/status")) {
        return makeJsonResponse({ web_mode: "embedded", web_reachable: false });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // Identity state is normal
  assert.equal(env.getEl("local-web-notice").getAttribute("data-identity-state"), "normal");

  // Version pill displays 0.3.28 and update controls are enabled
  assert.equal(env.getEl("ver").textContent, "v0.3.28");
  assert.equal(env.getEl("check-update-btn").disabled, false);
  assert.equal(env.getEl("ver-pill").disabled, false);
  assert.equal(env.getEl("login-btn").disabled, false);
  assert.equal(typeof env.getEl("check-update-btn").onclick, "function");
  assert.equal(typeof env.getEl("ver-pill").onclick, "function");

  // Startup ran check_for_update + normal local endpoints + periodic interval
  assert.equal(env.tauriCalls.filter((c) => c.cmd === "check_for_update").length, 1);
  assert.ok(env.fetchCalls.some((c) => c.url.endsWith("/_core/health")));
  assert.ok(env.fetchCalls.some((c) => c.url.includes("/_core/models/status")));
  assert.ok(env.fetchCalls.some((c) => c.url.includes("/_core/status")));
  assert.ok(env.fetchCalls.some((c) => c.url.includes("/v1/runtime/policy")));
  assert.equal(env.activeIntervals().length, 1);

  // Broken /skills link was fixed to /skill
  env.getEl("open-cloud-skills-btn").click();
  assert.equal(env.locationObj.href, "https://app.workspacex.cn/skill");
});

for (const { name, native, webMode, ready, expected } of [
  { name: "bundled desktop", native: true, webMode: "upstream-proxy", ready: true, expected: "http://localhost:41234/aidt" },
  { name: "browser launcher", native: false, webMode: "upstream-proxy", ready: true, expected: "http://localhost:41234/aidt" },
  { name: "desktop during web startup", native: true, webMode: "upstream-proxy", ready: false, expected: null },
  { name: "standalone local Studio", native: true, webMode: "api-only", ready: false, expected: "http://127.0.0.1:41234/_aidt/" },
]) {
  test(`AIDT launcher respects the workspace session in ${name}`, async () => {
    const env = await runShellUi({
      search: "?stay_launcher=1",
      tauriInvoke: native ? async (cmd) => cmd === "get_desktop_info" ? {
        isolated_mode: false,
        gateway_url: "http://127.0.0.1:41234",
        local_web_bundled: webMode === "upstream-proxy",
        aidt_studio_bundled: true,
        aidt_studio_url: "http://127.0.0.1:41234/_aidt/",
      } : { ok: true, update_available: false } : null,
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) return makeJsonResponse({ ok: true, isolated_mode: false });
        if (url.endsWith("/_core/status")) return makeJsonResponse({ web_mode: webMode, web_reachable: ready });
        return makeJsonResponse({});
      },
    });
    const launcherUrl = "http://127.0.0.1:41234/?stay_launcher=1";
    assert.equal(env.locationObj.href, launcherUrl);
    env.getEl("open-cloud-aidt").click();
    assert.equal(env.locationObj.href, expected ?? launcherUrl);
    if (!expected) assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  });
}

// ============================================================================
// ROUND 04: v0.3.22 + D5.6 + RC-03 CANCEL/DELETE + X02 DISK WARNING TESTS
// ============================================================================

test("[POSITIVE] Test 18: v0.3.28 baseline preserved (currentVer === '0.3.28', 8px progress CSS, Dec 2026 cloud labels, 5 tabs, D5.6 defaults & dynamic overview sizes)", async () => {
  assert.match(SHELL_HTML, /<span id="ver">v0\.3\.28<\/span>/);
  assert.match(SHELL_HTML, /let currentVer = "0\.3\.28";/);
  assert.match(SHELL_HTML, /\.progress-track\s*\{[\s\S]*?height:\s*8px;[\s\S]*?min-height:\s*8px;/);
  assert.match(SHELL_HTML, /\.progress-bar\s*\{[\s\S]*?height:\s*8px;[\s\S]*?min-height:\s*8px;/);
  assert.match(SHELL_HTML, /claude-opus-5-5/);
  assert.match(SHELL_HTML, /gpt-6\.3-astra/);
  assert.match(SHELL_HTML, /qwen4-max/);
  assert.match(SHELL_HTML, /id="models-overview-grid"/);
  assert.match(SHELL_HTML, /data-cat="voice"/);
  assert.match(SHELL_HTML, /data-cat="vision_ocr"/);
  assert.match(SHELL_HTML, /Qwen3-ASR \/ SenseVoice/);
  assert.doesNotMatch(SHELL_HTML, /2\.49 GB/);
  assert.doesNotMatch(SHELL_HTML, /878 MB/);
  assert.doesNotMatch(SHELL_HTML, /22 MB/);

  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        // Omit version so shell uses its built-in currentVer ("0.3.22")
        return { isolated_mode: false, gateway_url: "http://127.0.0.1:41234" };
      }
      if (cmd === "check_for_update") {
        return { ok: false, error: "offline" };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: false });
      }
      if (url.includes("/v1/runtime/policy")) {
        // Empty response triggers defaultPolicyFallback()
        return makeJsonResponse({});
      }
      if (url.includes("/_core/models/status")) {
        return makeJsonResponse({
          ok: true,
          ollama_running: true,
          models: ["qwen3.5:4b"],
          catalog: [
            { id: "qwen3.5:4b", name: "Qwen3.5 4B Q4", category: "llm", provider: "ollama", installTier: "default", sizeLabel: "3.39 GB", installed: true },
            { id: "qwen3-embedding:0.6b", name: "Qwen3-Embedding 0.6B Q8", category: "embedding", provider: "ollama", installTier: "default", sizeLabel: "639.15 MB", installed: false },
            { id: "qwen3-asr-0.6b-int8", name: "Qwen3-ASR 0.6B INT8", category: "stt", provider: "sensevoice-pack", installTier: "recommended", sizeLabel: "969.98 MB", installed: false },
            { id: "pp-ocrv5-mobile", name: "PP-OCRv5 mobile", category: "ocr", provider: "hf-repo", installTier: "recommended", sizeLabel: "21.58 MB", installed: false },
            { id: "qwen3-tts-0.6b-customvoice", name: "Qwen3-TTS 0.6B CustomVoice", category: "tts", provider: "qwen3-tts-pack", installTier: "optional", sizeLabel: "880.69 MB", installed: false },
          ],
        });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJsonResponse({ sttReady: false, ttsReady: false });
      }
      if (url.includes("/_core/status")) {
        return makeJsonResponse({ web_mode: "embedded", web_reachable: false });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // Built-in currentVer is 0.3.28
  assert.equal(env.getEl("ver").textContent, "v0.3.28");

  // Overview grid dynamically derives sizeLabel from catalog
  const overviewHtml = env.getEl("models-overview-grid").innerHTML;
  assert.match(overviewHtml, /3\.39 GB/);
  assert.match(overviewHtml, /639\.15 MB/);
  assert.match(overviewHtml, /Qwen3-ASR \/ SenseVoice \(969\.98 MB\)/);
  assert.match(overviewHtml, /PP-OCRv5 \(21\.58 MB\)/);
  assert.match(overviewHtml, /Qwen3-TTS \(880\.69 MB\)/);

  // Voice pill uses updated Qwen3-ASR / SenseVoice label
  assert.match(env.getEl("rec-engine-pill").textContent, /Qwen3-ASR \/ SenseVoice/);

  // D5.6 fallback slots rendered in policy-slots: qwen3.5:4b, qwen3-asr-0.6b-int8, qwen3-tts-0.6b-customvoice
  const slotHtml = env.getEl("policy-slots").children.map((c) => c.innerHTML).join("\n");
  assert.match(slotHtml, /value="qwen3\.5:4b"/);
  assert.doesNotMatch(slotHtml, /qwen3\.5:9b/);
  assert.match(slotHtml, /value="qwen3-asr-0\.6b-int8"/);
  assert.match(slotHtml, /value="qwen3-tts-0\.6b-customvoice"/);
  assert.match(slotHtml, /data-slot-field="modelIdSelect"/);
});

test("[NEGATIVE] Test 19: #install-all-default-btn, cancelModelPull, and deleteLocalModel are fail-closed blocked when isolated_models_ready=true renders model cards", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return {
          isolated_mode: true,
          isolated_models_ready: true,
          version: "0.3.22",
          gateway_url: "http://127.0.0.1:41234",
        };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: true, version: "0.3.22" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/_core/models/status")) {
        return makeJsonResponse({
          ok: true,
          ollama_running: true,
          models: [],
          catalog: [
            {
              id: "qwen3.5:4b",
              name: "Qwen3.5 4B Q4",
              category: "llm",
              provider: "ollama",
              installTier: "default",
              sizeLabel: "3.39 GB",
              installed: false,
              status: "idle",
            },
            {
              id: "qwen3-asr-0.6b-int8",
              name: "Qwen3-ASR 0.6B INT8",
              category: "stt",
              provider: "sensevoice-pack",
              installTier: "recommended",
              sizeLabel: "969.98 MB",
              installed: false,
              status: "paused",
              resumable: true,
              downloadedBytes: 100_000,
              totalBytes: 1_017_097_255,
            },
            {
              id: "pp-ocrv5-mobile",
              name: "PP-OCRv5 mobile",
              category: "ocr",
              provider: "hf-repo",
              installTier: "recommended",
              sizeLabel: "21.58 MB",
              installed: true,
              status: "installed",
            },
          ],
        });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJsonResponse({ sttReady: false, ttsReady: false });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected mutation fetch in isolated mode: ${url}`);
    },
  });

  const baselineFetches = env.fetchCalls.length;

  // 1. #install-all-default-btn rendered via overviewEl is disabled + aria-disabled + blocked on click
  const installAllBtn = env.getEl("install-all-default-btn");
  assert.equal(installAllBtn.disabled, true);
  assert.equal(installAllBtn.getAttribute("aria-disabled"), "true");
  await installAllBtn.click();
  assert.equal(env.fetchCalls.length, baselineFetches, "#install-all-default-btn must emit 0 fetches in fail-closed mode");
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);

  // 2. cancelModelPull button on paused card is disabled + aria-disabled + blocked on click
  const cancelBtn = env.findByTestId("model-cancel-qwen3-asr-0.6b-int8");
  assert.ok(cancelBtn, "Expected cancel button on paused card");
  assert.equal(cancelBtn.disabled, true);
  assert.equal(cancelBtn.getAttribute("aria-disabled"), "true");
  await cancelBtn.click();
  assert.equal(env.fetchCalls.length, baselineFetches, "cancelModelPull must emit 0 fetches in fail-closed mode");

  // 3. deleteLocalModel button on non-Ollama installed & paused cards is disabled + aria-disabled + blocked on click
  const deleteInstalledBtn = env.findByTestId("model-delete-pp-ocrv5-mobile");
  const deletePausedBtn = env.findByTestId("model-delete-qwen3-asr-0.6b-int8");
  assert.ok(deleteInstalledBtn, "Expected delete button on installed non-Ollama card");
  assert.ok(deletePausedBtn, "Expected delete button on paused non-Ollama card");
  assert.equal(deleteInstalledBtn.disabled, true);
  assert.equal(deleteInstalledBtn.getAttribute("aria-disabled"), "true");
  await deleteInstalledBtn.click();
  await deletePausedBtn.click();
  assert.equal(env.fetchCalls.length, baselineFetches, "deleteLocalModel must emit 0 fetches in fail-closed mode");
});

test("[POSITIVE] Test 20: Normal mode cancelModelPull, deleteLocalModel receipt validation & X02 INSUFFICIENT_DISK_SPACE red banner", async () => {
  let cancelReceiptMode = "valid";
  let deleteReceiptMode = "valid";

  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return { isolated_mode: false, version: "0.3.22", gateway_url: "http://127.0.0.1:41234" };
      }
      if (cmd === "check_for_update") {
        return { ok: true, update_available: false, current_version: "0.3.22" };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url, opts) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: false, version: "0.3.22" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/_core/models/status")) {
        return makeJsonResponse({
          ok: true,
          ollama_running: true,
          models: ["qwen3.5:4b"],
          catalog: [
            {
              id: "qwen3.5:4b",
              name: "Qwen3.5 4B Q4",
              category: "llm",
              provider: "ollama",
              installTier: "default",
              sizeLabel: "3.39 GB",
              installed: true,
              status: "installed",
            },
            {
              id: "qwen3-asr-0.6b-int8",
              name: "Qwen3-ASR 0.6B INT8",
              category: "stt",
              provider: "sensevoice-pack",
              installTier: "recommended",
              sizeLabel: "969.98 MB",
              installed: false,
              status: "paused",
              resumable: true,
              downloadedBytes: 256_000_000,
              totalBytes: 1_017_097_255,
              percent: 25,
            },
            {
              id: "pp-ocrv5-mobile",
              name: "PP-OCRv5 mobile",
              category: "ocr",
              provider: "hf-repo",
              installTier: "recommended",
              sizeLabel: "21.58 MB",
              installed: true,
              status: "installed",
            },
            {
              id: "flux2-klein-4b",
              name: "FLUX.2 Klein 4B Q4",
              category: "image",
              provider: "flux2-klein-pack",
              installTier: "optional",
              sizeLabel: "5.06 GB",
              installed: false,
              status: "error",
              errorCode: "INSUFFICIENT_DISK_SPACE",
              requiredBytes: 6_000_000_000,
              availableBytes: 2_000_000_000,
              shortfallBytes: 4_000_000_000,
            },
          ],
          pulls: {
            "qwen3-asr-0.6b-int8": {
              model: "qwen3-asr-0.6b-int8",
              status: "paused",
              resumable: true,
              downloaded_bytes: 256_000_000,
              total_bytes: 1_017_097_255,
              percent: 25,
            },
          },
        });
      }
      if (url.endsWith("/_core/models/pull/cancel") && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        if (cancelReceiptMode === "mismatch") {
          return makeJsonResponse({ ok: true, modelId: "wrong-model-id", status: "cancelled" });
        }
        return makeJsonResponse({
          ok: true,
          modelId: body.modelId,
          status: "cancelled",
          cancelled: true,
          removedPartFiles: 2,
        });
      }
      if (url.endsWith("/_core/models/delete") && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        if (deleteReceiptMode === "mismatch") {
          return makeJsonResponse({ ok: true, modelId: "wrong-model-id", status: "deleted" });
        }
        return makeJsonResponse({
          ok: true,
          modelId: body.modelId,
          status: "deleted",
          deleted: true,
          removedBytes: 21_584_560,
        });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJsonResponse({ sttReady: false, ttsReady: false });
      }
      if (url.includes("/_core/status")) {
        return makeJsonResponse({ web_mode: "embedded", web_reachable: false });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // 1. Ollama installed model does NOT render delete button
  assert.equal(env.findByTestId("model-delete-qwen3.5:4b"), null);

  // 2. X02 red disk-space banner rendered on flux2-klein-4b showing shortfallBytes / requiredBytes / availableBytes
  const diskBanner = env.findByTestId("model-disk-warning-flux2-klein-4b");
  assert.ok(diskBanner, "Expected disk-space warning banner on flux2-klein-4b card");
  assert.equal(diskBanner.className, "disk-space-banner");
  assert.equal(diskBanner.getAttribute("role"), "alert");
  assert.match(diskBanner.textContent, /INSUFFICIENT_DISK_SPACE/);
  assert.match(diskBanner.textContent, /4000000000 B/);
  assert.match(diskBanner.textContent, /6000000000 B/);
  assert.match(diskBanner.textContent, /2000000000 B/);

  // 3. Mismatched cancel receipt is rejected and keeps paused state intact
  cancelReceiptMode = "mismatch";
  const cancelBtn1 = env.findByTestId("model-cancel-qwen3-asr-0.6b-int8");
  assert.ok(cancelBtn1);
  assert.equal(cancelBtn1.disabled, false);
  await cancelBtn1.click();
  assert.equal(env.getEl("local-web-notice").classList.contains("visible"), true);
  assert.match(env.getEl("local-web-notice-text").textContent, /取消模型下载失败/);
  assert.ok(env.findByTestId("model-resume-qwen3-asr-0.6b-int8"), "Paused resume button must remain after invalid cancel receipt");

  // 4. Valid cancel receipt resets card from paused back to idle download button
  cancelReceiptMode = "valid";
  await env.findByTestId("model-cancel-qwen3-asr-0.6b-int8").click();
  const cancelCalls = env.fetchCalls.filter((c) => c.url.endsWith("/_core/models/pull/cancel"));
  assert.equal(cancelCalls.length, 2);
  assert.equal(JSON.parse(cancelCalls[1].opts.body).modelId, "qwen3-asr-0.6b-int8");
  assert.equal(env.findByTestId("model-resume-qwen3-asr-0.6b-int8"), null);
  assert.ok(env.findByTestId("model-pull-qwen3-asr-0.6b-int8"), "Card must return to downloadable idle state after cancel receipt");

  // 5. Mismatched delete receipt is rejected and keeps non-Ollama model installed
  deleteReceiptMode = "mismatch";
  const delBtn1 = env.findByTestId("model-delete-pp-ocrv5-mobile");
  assert.ok(delBtn1);
  assert.equal(delBtn1.disabled, false);
  await delBtn1.click();
  assert.match(env.getEl("local-web-notice-text").textContent, /删除本地模型失败/);
  assert.ok(env.findByTestId("model-delete-pp-ocrv5-mobile"), "Delete button must remain when delete receipt fails validation");

  // 6. Valid delete receipt transitions pp-ocrv5-mobile from installed to downloadable idle
  deleteReceiptMode = "valid";
  await env.findByTestId("model-delete-pp-ocrv5-mobile").click();
  const deleteCalls = env.fetchCalls.filter((c) => c.url.endsWith("/_core/models/delete"));
  assert.equal(deleteCalls.length, 2);
  assert.equal(JSON.parse(deleteCalls[1].opts.body).modelId, "pp-ocrv5-mobile");
  assert.equal(env.findByTestId("model-delete-pp-ocrv5-mobile"), null);
  assert.ok(env.findByTestId("model-pull-pp-ocrv5-mobile"), "Deleted non-Ollama model must transition back to downloadable state");
});

test("[POSITIVE] Test 21: Normal mode #install-all-default-btn pulls missing defaults, downloading cancel stops poll timer, and HTTP 507 pull renders disk banner", async () => {
  const env = await runShellUi({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return { isolated_mode: false, version: "0.3.22", gateway_url: "http://127.0.0.1:41234" };
      }
      if (cmd === "check_for_update") {
        return { ok: true, update_available: false, current_version: "0.3.22" };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url, opts) => {
      if (url.endsWith("/_core/health")) {
        return makeJsonResponse({ ok: true, isolated_mode: false, version: "0.3.22" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJsonResponse({ policy: { preset: "local-only" }, presets: [] });
      }
      if (url.includes("/_core/models/status")) {
        return makeJsonResponse({
          ok: true,
          ollama_running: true,
          models: [],
          catalog: [
            {
              id: "qwen3.5:4b",
              name: "Qwen3.5 4B Q4",
              category: "llm",
              provider: "ollama",
              installTier: "default",
              sizeLabel: "3.39 GB",
              installed: false,
              status: "idle",
            },
            {
              id: "qwen3-tts-0.6b-customvoice",
              name: "Qwen3-TTS 0.6B CustomVoice",
              category: "tts",
              provider: "qwen3-tts-pack",
              installTier: "optional",
              sizeLabel: "880.69 MB",
              installed: false,
              status: "idle",
            },
          ],
          pulls: {},
        });
      }
      if (url.endsWith("/_core/models/pull") && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        if (body.model === "qwen3-tts-0.6b-customvoice") {
          return makeJsonResponse(
            {
              ok: false,
              model: body.model,
              modelId: body.model,
              errorCode: "INSUFFICIENT_DISK_SPACE",
              error: "Insufficient disk space",
              requiredBytes: 1_000_000_000,
              availableBytes: 300_000_000,
              shortfallBytes: 700_000_000,
            },
            { ok: false, status: 507 },
          );
        }
        return makeJsonResponse({
          ok: true,
          model: body.model,
          pull: {
            model: body.model,
            status: "downloading",
            downloaded_bytes: 1024,
            total_bytes: 3_640_000_000,
            percent: 1,
            resumable: true,
          },
        });
      }
      if (url.endsWith("/_core/models/pull/cancel") && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        return makeJsonResponse({
          ok: true,
          modelId: body.modelId,
          status: "not_running",
          cancelled: false,
          removedPartFiles: 0,
        });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJsonResponse({ sttReady: false, ttsReady: false });
      }
      if (url.includes("/_core/status")) {
        return makeJsonResponse({ web_mode: "embedded", web_reachable: false });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJsonResponse({ tools: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // 1. Clicking #install-all-default-btn in normal mode triggers pull & starts poll timer
  const installAllBtn = env.getEl("install-all-default-btn");
  assert.equal(installAllBtn.disabled, false);
  await installAllBtn.click();
  assert.equal(env.activeIntervals().length, 2, "periodic update timer + active model pull poll timer");

  // 2. Cancelling active download with 'not_running' receipt clears pull and stops pull poll timer
  const cancelBtn = env.findByTestId("model-cancel-qwen3.5:4b");
  assert.ok(cancelBtn, "Downloading card must render cancel button");
  await cancelBtn.click();
  assert.equal(env.activeIntervals().length, 1, "model pull poll timer must be cleared once no downloads active");

  // 3. Pulling qwen3-tts-0.6b-customvoice when disk is full (HTTP 507) renders red disk-space banner without starting poll timer
  const pullTtsBtn = env.findByTestId("model-pull-qwen3-tts-0.6b-customvoice");
  assert.ok(pullTtsBtn);
  await pullTtsBtn.click();
  assert.equal(env.activeIntervals().length, 1, "HTTP 507 error pull must not start active download poll timer");
  const ttsDiskBanner = env.findByTestId("model-disk-warning-qwen3-tts-0.6b-customvoice");
  assert.ok(ttsDiskBanner, "HTTP 507 INSUFFICIENT_DISK_SPACE must render red disk banner");
  assert.match(ttsDiskBanner.textContent, /700000000 B/);
  assert.match(ttsDiskBanner.textContent, /1000000000 B/);
  assert.match(ttsDiskBanner.textContent, /300000000 B/);
});
