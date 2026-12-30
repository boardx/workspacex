const origin = "https://workspacex-models.invalid"; // egress-allowed: RFC 2606 .invalid 合成动作源，由主进程 will-navigate 拦截，绝不出网

export function modelActionFromUrl(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  return url.origin === origin && !url.username && !url.password && !url.search && !url.hash
    ? url.pathname.slice(1)
    : null;
}

export const modelPage = "data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>本机模型管理 · WorkspaceX</title>
<style>
  :root { --ink: #252238; --muted: #625e73; --border: #e5e0ef; --card: #fff; --background: #f9f8fc;
    --accent: #5339b5; --tint: #f1ecff; --success: #166750; --success-bg: #e9f7f0; }
  @media (prefers-color-scheme: dark) {
    :root { --ink: #f4efff; --muted: #c1bad2; --border: #3f3853; --card: #211b30; --background: #191523;
      --accent: #cbb8ff; --tint: #34274e; --success: #a6e4cc; --success-bg: #263d37; }
  }
  body { color: var(--ink); background: var(--background); font: 14px/1.55 system-ui, sans-serif;
    max-width: 1040px; margin: 28px auto; padding: 0 26px 28px; }
  h1 { font-size: 28px; letter-spacing: -.025em; margin: 0; }
  h2 { font-size: 16px; margin: 24px 0 8px; }
  p { margin: 4px 0; } header { display: flex; align-items: start; justify-content: space-between; gap: 16px; }
  .detail { color: var(--muted); overflow-wrap: anywhere; }
  #status { margin: 12px 0; color: var(--accent); }
  #status:empty { margin: 0; }
  ul { padding: 0; margin: 0; list-style: none; }
  #installed, #catalog { display: grid; gap: 10px; }
  @media (min-width: 790px) { #catalog { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  li { min-width: 0; border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; background: var(--card); }
  li strong { display: inline-block; overflow-wrap: anywhere; }
  dl { margin: 16px 0; padding: 0 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--card); }
  dl div { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 12px; padding: 10px 0; }
  dl div + div { border-block-start: 1px solid var(--border); }
  dt { font-weight: 600; } dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
  a { display: inline-block; color: var(--accent); padding: 6px 10px; border: 1px solid var(--border);
    border-radius: 8px; background: var(--card); text-decoration: none; white-space: nowrap; font-weight: 600; }
  a:hover { background: var(--tint); } a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  a.primary { background: var(--accent); color: var(--background); border-color: transparent; }
  .links, .row-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .links { margin-top: 8px; } .links:empty { display: none; }
  .badge { font-size: 12px; font-weight: 600; border-radius: 20px; padding: 2px 8px; color: var(--muted); background: var(--background); }
  .badge[data-active="true"] { color: var(--success); background: var(--success-bg); }
  .recommendation, #activation { margin: 16px 0; padding: 12px 14px; border-radius: 12px; background: var(--tint); }
  .recommendation h2 { margin: 0 0 4px; }
  .recommendation li { border: 0; padding: 6px 0; background: transparent; }
  .recommendation strong { font-size: 17px; }
  #activation p { margin: 0 0 8px; overflow-wrap: anywhere; }
  [hidden] { display: none !important; }
</style>
<header><div><h1>本机模型管理</h1><p id="device" class="detail">正在读取设备信息…</p></div>
<a href="${origin}/refresh">刷新</a></header>
<dl>
  <div><dt>本机对话</dt><dd id="active">正在读取模型…</dd></div>
  <div><dt>语音转文字</dt><dd id="speech-input">正在检查本机转写…</dd></div>
  <div><dt>语音播报</dt><dd id="speech-output">正在检查本机语音播报…</dd></div>
  <div><dt>本机语音对话</dt><dd id="voice-dialogue">正在检查…</dd></div>
</dl>
<section id="activation" hidden aria-label="待启用的模型">
<p id="pending-model"></p>
<a class="primary" id="restart" href="${origin}/restart" hidden>重启并启用</a>
</section>
<section class="recommendation" aria-labelledby="recommended-title">
<h2 id="recommended-title">推荐给这台电脑</h2>
<ul id="recommended"></ul>
<p class="detail" id="recommendation-note">正在比较模型和设备容量…</p>
</section>
<div class="links">
<a id="import" href="${origin}/import" hidden>导入离线模型包</a>
</div>
<p id="status" role="status"></p>
<h2>已安装的模型</h2><ul id="installed"></ul>
<h2>文本模型目录</h2><ul id="catalog"></ul>
</html>`);

export interface ModelRow {
  name: string;
  detail: string;
  state?: string;
  active?: boolean;
  action?: { path: string; label: string };
  secondaryAction?: { path: string; label: string };
}

export interface ModelPanelState {
  device: string;
  active: string;
  speechInput: string;
  speechOutput: string;
  voiceDialogue: string;
  status: string;
  canImport: boolean;
  canRestart: boolean;
  pendingModel?: string;
  recommendationNote: string;
  recommended: ModelRow[];
  installed: ModelRow[];
  catalog: ModelRow[];
}

export function modelPanelScript(state: ModelPanelState): string {
  return `(() => {
    const state = ${JSON.stringify(state)};
    document.getElementById("device").textContent = state.device;
    document.getElementById("active").textContent = state.active;
    document.getElementById("speech-input").textContent = state.speechInput;
    document.getElementById("speech-output").textContent = state.speechOutput;
    document.getElementById("voice-dialogue").textContent = state.voiceDialogue;
    document.getElementById("status").textContent = state.status;
    document.getElementById("recommendation-note").textContent = state.recommendationNote;
    document.getElementById("import").hidden = !state.canImport;
    document.getElementById("restart").hidden = !state.canRestart;
    document.getElementById("activation").hidden = !state.pendingModel;
    document.getElementById("pending-model").textContent = state.pendingModel ? "待重启启用 · " + state.pendingModel : "";
    const focused = document.activeElement;
    const focusedHref = focused?.closest("#recommended, #installed, #catalog") ? focused.href : null;
    let restoreFocus;
    for (const [id, fallback] of [["recommended", ""], ["installed", "还没有可用的本机模型。"], ["catalog", "本机 Ollama 就绪后可以下载。"]]) {
      const list = document.getElementById(id);
      list.replaceChildren();
      if (!state[id].length && fallback) list.append(Object.assign(document.createElement("li"), { textContent: fallback }));
      for (const row of state[id]) {
        const item = document.createElement("li");
        const title = Object.assign(document.createElement("div"), { className: "row-title" });
        title.append(Object.assign(document.createElement("strong"), { textContent: row.name }));
        if (row.state) {
          const badge = Object.assign(document.createElement("span"), { textContent: row.state, className: "badge" });
          badge.dataset.active = String(Boolean(row.active));
          title.append(badge);
        }
        item.append(title, Object.assign(document.createElement("p"), { textContent: row.detail, className: "detail" }));
        const links = Object.assign(document.createElement("div"), { className: "links" });
        for (const [action, primary] of [[row.action, true], [row.secondaryAction, false]]) {
          if (!action) continue;
          const link = document.createElement("a");
          link.href = ${JSON.stringify(origin)} + "/" + action.path;
          link.textContent = action.label;
          link.classList.toggle("primary", primary);
          links.append(link);
          if (link.href === focusedHref) restoreFocus = link;
        }
        item.append(links);
        list.append(item);
      }
    }
    if (restoreFocus) requestAnimationFrame(() => restoreFocus.focus({ preventScroll: true }));
  })()`;
}
