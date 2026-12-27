// Only the isolated preview bundles the local workspace launcher. In the
// installed client the login page on the existing WebView origin owns session
// restoration, including upgrades with a saved cloud account.
(async () => {
  const zh = navigator.language.toLowerCase().startsWith("zh");
  document.documentElement.lang = zh ? "zh-CN" : "en";
  const status = document.getElementById("status");
  const retry = document.getElementById("retry");
  status.textContent = zh ? "正在启动…" : "Starting…";
  retry.textContent = zh ? "重试" : "Retry";
  retry.onclick = () => window.location.reload();
  const fail = () => {
    status.textContent = zh ? "登录页未能启动，请重试。" : "Unable to open sign-in. Please try again.";
    retry.hidden = false;
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
    fail();
  }, 45000);
  try {
    const info = await window.__TAURI__.core.invoke("get_desktop_info");
    const gateway = new URL(info.gateway_url);
    if (info.isolated_mode !== false || gateway.protocol !== "http:" ||
        !["127.0.0.1", "localhost", "[::1]"].includes(gateway.hostname) ||
        !gateway.port || gateway.username || gateway.password) {
      return fail();
    }
    const probe = async (path) => {
      const res = await fetch(new URL(path, gateway), {
        cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal,
      });
      if (!res.ok) throw new Error("Gateway unavailable");
      return res.json();
    };
    const health = await probe("/_core/health");
    if (health.ok !== true || health.isolated_mode !== false || health.gateway_url !== info.gateway_url) {
      return fail();
    }
    while (!controller.signal.aborted) {
      const state = await probe("/_core/status");
      if (state.ok !== true || state.gateway_url !== info.gateway_url ||
          (state.isolated_mode !== undefined && state.isolated_mode !== false)) return fail();
      if (state.web_mode === "upstream-proxy" && state.web_reachable === true) {
        // Keep the same storage origin as earlier desktop releases.
        if (gateway.hostname === "127.0.0.1") gateway.hostname = "localhost";
        if (!controller.signal.aborted) window.location.replace(new URL("/login", gateway).href);
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  } catch {
    fail();
  } finally {
    clearTimeout(timeout);
  }
})();
