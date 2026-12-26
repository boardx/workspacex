import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHELL_HTML_PATH = path.resolve(__dirname, "../shell-ui/index.html");
const SHELL_HTML = fs.readFileSync(SHELL_HTML_PATH, "utf8");
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

function decodeEntities(str) {
  return String(str ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function camelDataKey(kebab) {
  return kebab.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

class DomClassList {
  constructor(initial = "", owner = null) {
    this._owner = owner;
    this._set = new Set(String(initial).split(/\s+/).filter(Boolean));
  }
  _sync() {
    if (this._owner) {
      this._owner._className = [...this._set].join(" ");
    }
  }
  add(...names) {
    for (const n of names) if (n) this._set.add(n);
    this._sync();
  }
  remove(...names) {
    for (const n of names) this._set.delete(n);
    this._sync();
  }
  toggle(name, force) {
    const next = force === undefined ? !this._set.has(name) : Boolean(force);
    if (next) this._set.add(name);
    else this._set.delete(name);
    this._sync();
    return next;
  }
  contains(name) {
    return this._set.has(name);
  }
}

class DomNode {
  constructor(tagName = "div") {
    this.tagName = tagName.toUpperCase();
    this.id = "";
    this._className = "";
    this.classList = new DomClassList("", this);
    this.dataset = {};
    this.style = {};
    this.disabled = false;
    this.checked = false;
    this.value = "";
    this.placeholder = "";
    this.title = "";
    this.children = [];
    this.parentNode = null;
    this._text = "";
    this._attrs = new Map();
    this._listeners = new Map();
    this.onclick = null;
    this.onchange = null;
    this.oninput = null;
    this.scrollTop = 0;
    this.scrollHeight = 0;
  }

  get className() {
    return this._className;
  }
  set className(val) {
    this._className = String(val ?? "");
    this.classList = new DomClassList(this._className, this);
  }

  get textContent() {
    if (this.children.length === 0) return this._text;
    return this.children.map((c) => c.textContent).join("");
  }
  set textContent(val) {
    this.children = [];
    this._text = String(val ?? "");
  }

  get innerHTML() {
    if (this.children.length === 0) return this._text;
    return this.children.map((c) => c.outerHTML).join("");
  }
  set innerHTML(html) {
    this.children = [];
    this._text = "";
    const raw = String(html ?? "");
    if (!raw) return;
    const parsed = parseHtmlFragment(raw, this._doc);
    for (const child of parsed) {
      this.appendChild(child);
    }
  }

  get outerHTML() {
    if (this.tagName === "#TEXT") return this._text;
    return `<${this.tagName.toLowerCase()}>${this.innerHTML}</${this.tagName.toLowerCase()}>`;
  }

  setAttribute(name, value) {
    const k = String(name);
    const v = String(value);
    this._attrs.set(k, v);
    if (k === "id") {
      this.id = v;
      if (this._doc) this._doc._byId.set(v, this);
    } else if (k === "class") {
      this.className = v;
    } else if (k === "placeholder") {
      this.placeholder = v;
    } else if (k === "title") {
      this.title = v;
    } else if (k === "value") {
      this.value = v;
    } else if (k === "disabled") {
      this.disabled = true;
    } else if (k === "checked") {
      this.checked = true;
    } else if (k === "style") {
      for (const decl of v.split(";")) {
        const idx = decl.indexOf(":");
        if (idx > 0) {
          const prop = camelDataKey(decl.slice(0, idx).trim());
          const sval = decl.slice(idx + 1).trim();
          this.style[prop] = sval;
        }
      }
    } else if (k.startsWith("data-")) {
      this.dataset[camelDataKey(k.slice(5))] = v;
    }
  }

  getAttribute(name) {
    const k = String(name);
    if (k === "id") return this.id || null;
    if (k === "placeholder") return this.placeholder || this._attrs.get("placeholder") || null;
    if (k === "title") return this.title || this._attrs.get("title") || null;
    return this._attrs.has(k) ? this._attrs.get(k) : null;
  }

  appendChild(child) {
    child.parentNode = this;
    child._bindDoc(this._doc);
    this.children.push(child);
    return child;
  }

  prepend(child) {
    child.parentNode = this;
    child._bindDoc(this._doc);
    this.children.unshift(child);
  }

  _bindDoc(doc) {
    this._doc = doc;
    if (doc && this.id) doc._byId.set(this.id, this);
    for (const c of this.children) c._bindDoc(doc);
  }

  addEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    list.push(fn);
    this._listeners.set(type, list);
  }

  click() {
    const ev = { preventDefault() {}, stopPropagation() {}, target: this };
    let res;
    if (typeof this.onclick === "function") res = this.onclick(ev);
    for (const fn of this._listeners.get("click") || []) fn(ev);
    return res;
  }

  matchesSimpleSelector(sel) {
    if (this.tagName === "#TEXT") return false;
    const s = sel.trim();
    if (s.startsWith("#")) {
      const spaceIdx = s.indexOf(" ");
      if (spaceIdx > 0) {
        const ancId = s.slice(1, spaceIdx);
        const rest = s.slice(spaceIdx + 1);
        let p = this.parentNode;
        while (p) {
          if (p.id === ancId) return this.matchesSimpleSelector(rest);
          p = p.parentNode;
        }
        return false;
      }
      return this.id === s.slice(1);
    }
    // Parse optional tag/class + optional [attr] or [attr="val"]
    let rem = s;
    const attrMatches = [...rem.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)];
    rem = rem.replace(/\[[^\]]+\]/g, "");
    const parts = rem.split(".").filter(Boolean);
    if (rem.startsWith(".")) {
      for (const cls of parts) {
        if (!this.classList.contains(cls)) return false;
      }
    } else if (parts.length > 0) {
      const [first, ...classes] = parts;
      if (first && this.tagName !== first.toUpperCase()) return false;
      for (const cls of classes) {
        if (!this.classList.contains(cls)) return false;
      }
    }
    for (const m of attrMatches) {
      const attrName = m[1];
      const attrVal = m[2];
      const hasIt =
        this._attrs.has(attrName) ||
        (attrName.startsWith("data-") && this.dataset[camelDataKey(attrName.slice(5))] !== undefined);
      if (!hasIt) return false;
      if (attrVal !== undefined) {
        const cur = this.getAttribute(attrName) ?? this.dataset[camelDataKey(attrName.slice(5))];
        if (cur !== attrVal) return false;
      }
    }
    return true;
  }

  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matchesSimpleSelector(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function parseAttributes(attrStr, el) {
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = attrRe.exec(attrStr)) !== null) {
    const name = m[1];
    const val = m[2] ?? m[3] ?? m[4] ?? "";
    el.setAttribute(name, decodeEntities(val));
  }
}

function parseHtmlFragment(html, doc = null) {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");

  const root = new DomNode("fragment");
  root._doc = doc;
  const stack = [root];
  const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(cleaned)) !== null) {
    const full = m[0];
    if (m[3] !== undefined) {
      const txt = decodeEntities(m[3]);
      if (txt.trim().length > 0 || txt.includes(" ")) {
        const tnode = new DomNode("#text");
        tnode._text = txt;
        stack[stack.length - 1].appendChild(tnode);
      }
      continue;
    }
    const tag = m[1].toLowerCase();
    const attrs = m[2] || "";
    const isClosing = full.startsWith("</");
    const isSelfClosing = full.endsWith("/>") || VOID_TAGS.has(tag);
    if (isClosing) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tagName.toLowerCase() === tag) {
          stack.length = i;
          break;
        }
      }
    } else {
      const el = new DomNode(tag);
      el._doc = doc;
      parseAttributes(attrs, el);
      stack[stack.length - 1].appendChild(el);
      if (!isSelfClosing) {
        stack.push(el);
      }
    }
  }
  return root.children;
}

function collectCjkViolations(rootNode) {
  const violations = [];
  const walk = (node, pathParts) => {
    if (!node) return;
    if (node.tagName === "#TEXT") {
      const txt = node._text.trim();
      if (txt && CJK_RE.test(txt)) {
        violations.push({ where: `${pathParts.join(" > ")} [text]`, value: txt });
      }
      return;
    }
    const label = node.tagName.toLowerCase() + (node.id ? `#${node.id}` : "");
    const nextPath = [...pathParts, label];

    for (const attr of ["placeholder", "title", "aria-label"]) {
      const v = node.getAttribute(attr);
      if (v && CJK_RE.test(v)) {
        violations.push({ where: `${nextPath.join(" > ")} [${attr}]`, value: v });
      }
    }
    for (const child of node.children) {
      walk(child, nextPath);
    }
  };
  walk(rootNode, []);
  return violations;
}

async function bootRealDomShell({
  initialLang = null,
  systemLanguage = "zh-CN",
  initialRegion = null,
  tauriInvoke = null,
  fetchHandler = null,
} = {}) {
  const bodyMatch = SHELL_HTML.match(/<body>([\s\S]*?)<\/body>/i);
  assert.ok(bodyMatch, "Expected <body> in shell-ui/index.html");
  const scriptMatch = SHELL_HTML.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch, "Expected <script> in shell-ui/index.html");

  const docElement = new DomNode("html");
  docElement.lang = "zh-Hans";

  const bodyNode = new DomNode("body");
  const documentObj = {
    documentElement: docElement,
    body: bodyNode,
    cookie: "",
    _byId: new Map(),
    getElementById(id) {
      if (!this._byId.has(id)) {
        const fallback = new DomNode("div");
        fallback.id = id;
        fallback._doc = this;
        this._byId.set(id, fallback);
      }
      return this._byId.get(id);
    },
    querySelectorAll(sel) {
      return bodyNode.querySelectorAll(sel);
    },
    querySelector(sel) {
      return bodyNode.querySelector(sel);
    },
    createElement(tag) {
      const n = new DomNode(tag);
      n._doc = this;
      return n;
    },
    addEventListener() {},
  };
  bodyNode._doc = documentObj;
  for (const child of parseHtmlFragment(bodyMatch[1], documentObj)) {
    bodyNode.appendChild(child);
  }

  const store = new Map();
  if (initialLang) store.set("wsx_shell_lang", initialLang);
  if (initialRegion) store.set("wsx_cloud_region", initialRegion);

  const windowObj = {
    location: { origin: "http://127.0.0.1:41234", href: "http://127.0.0.1:41234/", search: "?stay_launcher=1" },
    open() { return null; },
    speechSynthesis: { cancel() {}, speak() {} },
    __TAURI__: tauriInvoke
      ? {
          core: {
            async invoke(cmd, args) {
              return tauriInvoke(cmd, args);
            },
          },
        }
      : undefined,
  };

  const context = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: { language: systemLanguage },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    fetch: async (url, opts) => {
      if (fetchHandler) return fetchHandler(String(url), opts);
      return { ok: true, status: 200, async json() { return {}; }, async text() { return "{}"; } };
    },
    URL,
    URLSearchParams,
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
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    AbortController,
    structuredClone,
  });

  await vm.runInContext(scriptMatch[1], context, {
    filename: "apps/desktop-tauri/shell-ui/index.html",
  });

  return { documentObj, bodyNode, store };
}

test("First launch matches the gateway's CN default independent of UI language and preserves explicit regions", async () => {
  const first = await bootRealDomShell({ systemLanguage: "en-US", initialLang: "zh-CN" });
  const region = first.documentObj.getElementById("region-btn");
  assert.equal(region.textContent, "中国区 CN");
  first.documentObj.getElementById("lang-btn").click();
  assert.equal(region.textContent, "Region: CN");
  region.click();
  assert.equal(first.store.get("wsx_cloud_region"), "us");
  const next = await bootRealDomShell({ initialRegion: first.store.get("wsx_cloud_region") });
  assert.equal(next.documentObj.getElementById("region-btn").textContent, "国际区 US");
});

function makeJson(body, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    async json() { return body; },
    async text() { return JSON.stringify(body); },
  };
}

test("R18 Shell Bilingual Test 1: #lang-btn toggle (zh-CN ⇄ en) leaves ZERO CJK across all 6 views, model states, update banner & policy cards, and writes workspacex-locale cookie", async () => {
  const { documentObj, bodyNode, store } = await bootRealDomShell({
    tauriInvoke: async (cmd) => {
      if (cmd === "get_desktop_info") {
        return {
          isolated_mode: false,
          version: "0.3.28",
          gateway_url: "http://127.0.0.1:41234",
          aidt_studio_bundled: true,
          aidt_version: "1.2.0",
          aidt_studio_url: "http://127.0.0.1:41234/_aidt/",
        };
      }
      if (cmd === "check_for_update") {
        return {
          ok: true,
          update_available: true,
          current_version: "0.3.28",
          latest_version: "0.3.28",
          notes: "Multimodal runtime improvements",
          download_url: "https://workspacex.cn/WorkspaceX-0.3.28.dmg",
          sha256: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
          download_state: {
            status: "ready",
            downloaded_bytes: 42_000_000,
            total_bytes: 42_000_000,
            percent: 100,
            sha256: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
          },
        };
      }
      throw new Error(`Unexpected Tauri command: ${cmd}`);
    },
    fetchHandler: async (url) => {
      if (url.endsWith("/_core/health")) {
        return makeJson({ ok: true, isolated_mode: false, version: "0.3.28" });
      }
      if (url.includes("/v1/runtime/policy")) {
        return makeJson({
          ok: true,
          policy: {
            preset: "hybrid-cn",
            slots: {
              "chat.fast": { target: "local", modelId: "qwen3.5:4b", costTier: "free", costBadge: "本机免费" },
              "chat.reasoning": { target: "cloud", modelId: "qwen4-max", costTier: "standard", costBadge: "标准计费 1x-2x" },
              "audio.asr": { target: "local", modelId: "qwen3-asr-0.6b-int8", costTier: "free", costBadge: "本机免费", ttsModel: "qwen3-tts-0.6b-customvoice" },
              embedding: { target: "local", modelId: "qwen3-embedding:0.6b", costTier: "free", costBadge: "本机免费" },
              "vision.ocr": { target: "local", modelId: "pp-ocrv5-mobile", costTier: "free", costBadge: "本机免费" },
              "image.generate": { target: "cloud", modelId: "gpt-image-2.6", costTier: "flagship", costBadge: "旗舰计费 8x-15x" },
            },
            byok: { enabled: true, provider: "openai", endpoint: "https://api.openai.com/v1", model: "gpt-6.3-astra", apiKeyConfigured: true, apiKeyMasked: "sk-****99" },
            budget: { limitTokens: 500000, usedTokens: 125000, resetMonth: "2026-12", autoDowngradeToLocal: true },
            privacyLock: { lockLocalAttachments: true, blockCloudForSensitiveDocs: true },
            fallbackRules: { onLocalUnavailable: "fail", onCloudUnavailable: "fallback-local", requireCloudAuthorization: true },
          },
        });
      }
      if (url.includes("/_core/models/status")) {
        return makeJson({
          ok: true,
          ollama_running: false,
          models: ["qwen3.5:4b"],
          hardware: { chip: "Apple M4 Max", ram_gb: 64, recommended_models: [] },
          catalog: [
            { id: "qwen3.5:4b", name: "Qwen3.5 4B Q4", category: "llm", categoryLabel: "中文对话、纪要与设计问题", provider: "ollama", installTier: "default", installTierLabel: "基础包（提示安装）", description: "基础包，沿用 Ollama 实测构建。", sizeLabel: "3.39 GB", hardwareRecommended: true, installed: true, status: "installed", currentFile: "已安装就绪" },
            { id: "qwen3-embedding:0.6b", name: "Qwen3-Embedding 0.6B Q8", category: "embedding", categoryLabel: "中英语义检索及引文定位", provider: "ollama", installTier: "default", installTierLabel: "基础包（提示安装）", description: "基础包，语义与关键词联合召回", sizeLabel: "639.15 MB", hardwareRecommended: false, installed: false, status: "idle" },
            { id: "qwen3-asr-0.6b-int8", name: "Qwen3-ASR 0.6B INT8", category: "stt", categoryLabel: "录后复转", provider: "sensevoice-pack", installTier: "recommended", installTierLabel: "中文增强", description: "中文增强，sherpa-onnx 压缩包。", sizeLabel: "969.98 MB", hardwareRecommended: true, installed: false, status: "paused", resumable: true, downloadedBytes: 256_000_000, totalBytes: 1_017_097_255, percent: 25, currentFile: "已暂停 · 支持断点续传" },
            { id: "pp-ocrv5-mobile", name: "PP-OCRv5 mobile", category: "ocr", categoryLabel: "扫描件与便利贴入库", provider: "hf-repo", installTier: "recommended", installTierLabel: "中文增强", description: "中文增强，包含检测、识别及配置。", sizeLabel: "21.58 MB", installed: true, status: "installed" },
            { id: "u2netp", name: "U²-NetP", category: "vision", categoryLabel: "一键去背景", provider: "hf-repo", installTier: "recommended", installTierLabel: "图像增强", description: "ONNX Runtime，保留原图和可撤销掩膜", sizeLabel: "4.58 MB", installed: false, status: "downloading", downloadedBytes: 1_000_000, totalBytes: 4_575_687, percent: 22 },
            { id: "flux2-klein-4b", name: "FLUX.2 Klein 4B Q4", category: "image", categoryLabel: "手绘分镜及参考图修改", provider: "flux2-klein-pack", installTier: "optional", installTierLabel: "按设备选装", description: "按设备选装，包含扩散模型", sizeLabel: "5.06 GB", installed: false, status: "error", errorCode: "INSUFFICIENT_DISK_SPACE", requiredBytes: 6_000_000_000, availableBytes: 2_000_000_000, shortfallBytes: 4_000_000_000 },
            { id: "qwen3-tts-0.6b-customvoice", name: "Qwen3-TTS 0.6B CustomVoice", category: "tts", categoryLabel: "中文朗读与原型配音", provider: "qwen3-tts-pack", installTier: "optional", installTierLabel: "按需下载", description: "按需下载，包含主模型和语音 tokenizer", sizeLabel: "880.69 MB", installed: false, status: "idle" },
            { id: "depth-anything-v2-small", name: "Depth Anything V2 Small", category: "vision", categoryLabel: "单图空间分层草图", provider: "hf-repo", installTier: "optional", installTierLabel: "按需下载", description: "按需下载，推断相对深度", sizeLabel: "99.06 MB", installed: false, status: "idle" },
          ],
          pulls: {
            "qwen3-asr-0.6b-int8": { model: "qwen3-asr-0.6b-int8", status: "paused", message: "已暂停 · 支持断点续传", downloaded_bytes: 256_000_000, total_bytes: 1_017_097_255, percent: 25, resumable: true },
          },
        });
      }
      if (url.includes("/_core/voice/status")) {
        return makeJson({ sttReady: false, ttsReady: false });
      }
      if (url.includes("/_core/status")) {
        return makeJson({ web_mode: "embedded", web_reachable: false, isolated_mode: false });
      }
      if (url.includes("/v1/mcp/tools")) {
        return makeJson({
          tools: [
            { name: "wx_local_knowledge_search", description: "Search local SQLite/LanceDB multimodal evidence and notes (zero egress)." },
          ],
        });
      }
      if (url.endsWith("/_core/mode")) {
        return makeJson({ ok: true });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // Trigger a local-web notice before toggling so notice translation is also verified
  documentObj.getElementById("open-cloud-board").click();
  assert.equal(documentObj.getElementById("local-web-notice").classList.contains("visible"), true);
  assert.match(documentObj.getElementById("local-web-notice-text").textContent, /尚未就绪/);

  // Toggle to English via #lang-btn
  documentObj.getElementById("lang-btn").click();

  assert.equal(documentObj.documentElement.lang, "en");
  assert.equal(store.get("wsx_shell_lang"), "en");
  assert.equal(
    documentObj.cookie,
    "workspacex-locale=en; Path=/; SameSite=Lax; Max-Age=31536000",
  );

  // Switch across all 6 views and verify topbar titles + ZERO CJK across the entire DOM
  for (const viewId of ["nav-home", "nav-chat", "nav-rec", "nav-digital-human", "nav-skills", "nav-models"]) {
    documentObj.getElementById(viewId).click();
    assert.doesNotMatch(documentObj.getElementById("topbar-title").textContent, CJK_RE);
  }

  // Cycle region button in English mode
  assert.equal(documentObj.getElementById("region-btn").textContent, "Region: CN");
  documentObj.getElementById("region-btn").click();
  assert.equal(documentObj.getElementById("region-btn").textContent, "Region: US");
  documentObj.getElementById("region-btn").click();
  assert.equal(documentObj.getElementById("region-btn").textContent, "Region: DEV");

  const violations = collectCjkViolations(bodyNode);
  assert.deepEqual(
    violations,
    [],
    `Expected ZERO CJK characters in launcher DOM after #lang-btn English toggle, found:\n${JSON.stringify(violations, null, 2)}`,
  );

  // Toggle back to Chinese and verify cookie + localStorage + Chinese restoration
  documentObj.getElementById("lang-btn").click();
  assert.equal(documentObj.documentElement.lang, "zh-Hans");
  assert.equal(store.get("wsx_shell_lang"), "zh-CN");
  assert.equal(
    documentObj.cookie,
    "workspacex-locale=zh-CN; Path=/; SameSite=Lax; Max-Age=31536000",
  );
  assert.match(documentObj.getElementById("hero-title").textContent, /打开即用/);
  assert.equal(documentObj.getElementById("region-btn").textContent, "测试区 DEV");
});

test("R18 Shell Bilingual Test 2: Fail-closed banners & disabled controls render 100% English with zero CJK when toggled", async () => {
  const scenarios = [
    {
      name: "unknown",
      tauriInvoke: async () => { throw new Error("IPC unavailable"); },
      fetchHandler: async () => { throw new Error("ECONNREFUSED"); },
    },
    {
      name: "conflict",
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") return { isolated_mode: false, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
        throw new Error(`Unexpected: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) return makeJson({ ok: true, isolated_mode: true, version: "0.3.28" });
        throw new Error(`Unexpected: ${url}`);
      },
    },
    {
      name: "isolated",
      tauriInvoke: async (cmd) => {
        if (cmd === "get_desktop_info") return { isolated_mode: true, version: "0.3.28", gateway_url: "http://127.0.0.1:41234" };
        throw new Error(`Unexpected: ${cmd}`);
      },
      fetchHandler: async (url) => {
        if (url.endsWith("/_core/health")) return makeJson({ ok: true, isolated_mode: true, version: "0.3.28" });
        if (url.includes("/v1/runtime/policy")) return makeJson({ policy: { preset: "local-only" }, presets: [] });
        if (url.includes("/v1/mcp/tools")) return makeJson({ tools: [] });
        throw new Error(`Unexpected: ${url}`);
      },
    },
  ];

  for (const sc of scenarios) {
    const { documentObj, bodyNode } = await bootRealDomShell({
      tauriInvoke: sc.tauriInvoke,
      fetchHandler: sc.fetchHandler,
    });

    documentObj.getElementById("lang-btn").click();
    documentObj.getElementById("login-btn").click();
    assert.equal(
      documentObj.cookie,
      "workspacex-locale=en; Path=/; SameSite=Lax; Max-Age=31536000",
      `[${sc.name}] cookie must be written on #lang-btn toggle`,
    );

    const violations = collectCjkViolations(bodyNode);
    assert.deepEqual(
      violations,
      [],
      `[${sc.name}] fail-closed UI must have zero CJK in English mode, found:\n${JSON.stringify(violations, null, 2)}`,
    );
  }
});
