const origin = "https://workspacex-models.invalid";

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
  body { font: 14px/1.5 system-ui, sans-serif; max-width: 660px; margin: 30px auto; padding: 0 24px; }
  h1 { font-size: 26px; margin: 0; } h2 { font-size: 15px; margin: 24px 0 8px; }
  p { margin: 4px 0; } header, li { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .detail { opacity: .74; }
  #status { min-height: 22px; margin: 12px 0; }
  #status:empty { min-height: 0; margin: 0; }
  ul { padding: 0; margin: 0; list-style: none; }
  li { border-block-start: 1px solid color-mix(in srgb, CanvasText 17%, Canvas); padding: 12px 0; }
  dl { margin: 18px 0; padding: 0 14px; border: 1px solid color-mix(in srgb, CanvasText 17%, Canvas); border-radius: 10px; }
  dl div { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 12px; padding: 10px 0; }
  dl div + div { border-block-start: 1px solid color-mix(in srgb, CanvasText 17%, Canvas); }
  dt { font-weight: 600; } dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
  a { color: LinkText; padding: 5px 10px; border: 1px solid; border-radius: 8px; text-decoration: none; white-space: nowrap; }
  a:focus-visible { outline: 2px solid LinkText; outline-offset: 3px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0; }
  .recommendation { margin: 20px 0; padding: 2px 14px 12px; border-inline-start: 3px solid LinkText;
    background: color-mix(in srgb, LinkText 7%, Canvas); }
  .recommendation h2 { margin: 8px 0 4px; }
  .recommendation li { border: 0; padding: 6px 0; }
  .recommendation strong { font-size: 18px; }
</style>
<header><div><h1>本机模型管理</h1><p id="device" class="detail">正在读取设备信息…</p></div>
<a href="${origin}/refresh">刷新</a></header>
<dl>
  <div><dt>本机对话</dt><dd id="active">正在读取模型…</dd></div>
  <div><dt>语音转文字</dt><dd id="speech-input">正在检查本机转写…</dd></div>
  <div><dt>双向语音</dt><dd id="voice-dialogue">正在检查…</dd></div>
</dl>
<section class="recommendation" aria-labelledby="recommended-title">
<h2 id="recommended-title">推荐给这台电脑</h2>
<ul id="recommended"></ul>
<p class="detail" id="recommendation-note">正在比较模型和设备容量…</p>
</section>
<div class="actions">
<a id="import" href="${origin}/import" hidden>导入离线模型包</a>
<a id="restart" href="${origin}/restart" hidden>重启并应用</a>
</div>
<p id="status" role="status"></p>
<h2>已安装</h2><ul id="installed"></ul>
<h2>其他 AIDT 文本模型</h2><ul id="catalog"></ul>
</html>`);

export interface ModelRow {
  name: string;
  detail: string;
  action?: { path: string; label: string };
}

export interface ModelPanelState {
  device: string;
  active: string;
  speechInput: string;
  voiceDialogue: string;
  status: string;
  canImport: boolean;
  canRestart: boolean;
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
    document.getElementById("voice-dialogue").textContent = state.voiceDialogue;
    document.getElementById("status").textContent = state.status;
    document.getElementById("recommendation-note").textContent = state.recommendationNote;
    document.getElementById("import").hidden = !state.canImport;
    document.getElementById("restart").hidden = !state.canRestart;
    const focused = document.activeElement;
    const focusedHref = focused?.closest("#recommended, #installed, #catalog") ? focused.href : null;
    let restoreFocus;
    for (const [id, fallback] of [["recommended", ""], ["installed", "还没有可用的本机模型。"], ["catalog", "本机 Ollama 就绪后可以下载。"]]) {
      const list = document.getElementById(id);
      list.replaceChildren();
      if (!state[id].length && fallback) list.append(Object.assign(document.createElement("li"), { textContent: fallback }));
      for (const row of state[id]) {
        const item = document.createElement("li");
        const copy = document.createElement("div");
        copy.append(Object.assign(document.createElement("strong"), { textContent: row.name }));
        copy.append(Object.assign(document.createElement("p"), { textContent: row.detail, className: "detail" }));
        item.append(copy);
        if (row.action) {
          const link = document.createElement("a");
          link.href = ${JSON.stringify(origin)} + "/" + row.action.path;
          link.textContent = row.action.label;
          item.append(link);
          if (link.href === focusedHref) restoreFocus = link;
        }
        list.append(item);
      }
    }
    if (restoreFocus) requestAnimationFrame(() => restoreFocus.focus({ preventScroll: true }));
  })()`;
}
