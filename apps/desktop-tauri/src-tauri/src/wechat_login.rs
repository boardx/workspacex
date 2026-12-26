//! WeChat's registered redirect is an HTTPS page. Intercept the navigation before
//! it leaves the scan window, then let the existing login form exchange the code.
use super::AppCoreState;
use reqwest::Url;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{
    webview::NewWindowResponse, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tokio::sync::oneshot;

const CN_ORIGIN: &str = "https://app.workspacex.cn";
const QR_ENDPOINT: &str = "https://open.weixin.qq.com/connect/qrconnect";
// Public identifier of the CN web application. The secret stays on the API server.
const APP_ID: &str = "wx7b9c396cfe495af5";
const INVALID: &str = "wechat_login_invalid";
const UNAVAILABLE: &str = "wechat_login_unavailable";
type ScanResult = Result<Option<String>, String>;

fn login_page(label: &str, url: &Url, gateway: &str, isolated: bool) -> bool {
    !isolated
        && label == "main"
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("127.0.0.1" | "localhost"))
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/login"
        && url
            .port()
            .is_some_and(|p| gateway == format!("http://127.0.0.1:{p}"))
}

fn china_service(mode: &serde_json::Value) -> bool {
    mode["ok"] == true
        && mode["cloud_region_selectable"] == true
        && mode["cloud_region"] == "cn"
        && mode["cloud_origin"] == CN_ORIGIN
        && mode["regions"]["cn"] == CN_ORIGIN
}

async fn verify(window: &WebviewWindow, state: &AppCoreState) -> Result<(), String> {
    let page = window.url().map_err(|_| INVALID)?;
    if !login_page(
        window.label(),
        &page,
        &state.gateway_url,
        state.isolated_mode,
    ) {
        return Err(INVALID.into());
    }
    let mode = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|_| UNAVAILABLE)?
        .get(format!("{}/_core/mode", state.gateway_url))
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    if !mode.status().is_success() || !china_service(&mode.json().await.map_err(|_| UNAVAILABLE)?) {
        return Err(INVALID.into());
    }
    Ok(())
}

fn qr_url(nonce: &str) -> Url {
    let mut url = Url::parse(QR_ENDPOINT).expect("fixed WeChat endpoint");
    url.query_pairs_mut()
        .append_pair("appid", APP_ID)
        .append_pair("redirect_uri", &format!("{CN_ORIGIN}/login"))
        .append_pair("response_type", "code")
        .append_pair("scope", "snsapi_login")
        .append_pair("state", nonce);
    url.set_fragment(Some("wechat_redirect"));
    url
}

fn callback(url: &Url, nonce: &str) -> ScanResult {
    if url.origin().ascii_serialization() != CN_ORIGIN
        || url.path() != "/login"
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(INVALID.into());
    }
    let mut code = None;
    let mut matched = false;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "state" if !matched && value == nonce => matched = true,
            "code"
                if code.is_none()
                    && !value.is_empty()
                    && value.len() <= 512
                    && !value.chars().any(char::is_control) =>
            {
                code = Some(value.into_owned())
            }
            "code" | "state" | "error" => return Err(INVALID.into()),
            _ => {}
        }
    }
    if !matched {
        return Err(INVALID.into());
    }
    // A refused scan returns the state alone.
    Ok(code)
}

#[derive(Clone)]
struct Pending(Arc<Mutex<Option<oneshot::Sender<ScanResult>>>>);

impl Pending {
    fn new() -> (Self, oneshot::Receiver<ScanResult>) {
        let (sender, receiver) = oneshot::channel();
        (Self(Arc::new(Mutex::new(Some(sender)))), receiver)
    }

    fn finish(&self, value: ScanResult) {
        if let Ok(mut guard) = self.0.lock() {
            if let Some(sender) = guard.take() {
                let _ = sender.send(value);
            }
        }
    }

    fn navigate(&self, url: &Url, qr: &Url, nonce: &str) -> bool {
        // WKWebView may omit the #wechat_redirect fragment.
        if url.as_str().split('#').next() == qr.as_str().split('#').next() {
            return true;
        }
        if url.origin().ascii_serialization() == CN_ORIGIN {
            self.finish(callback(url, nonce));
        }
        false
    }
}

#[tauri::command]
pub(crate) async fn wechat_login_code(
    window: WebviewWindow,
    state: State<'_, AppCoreState>,
) -> ScanResult {
    verify(&window, &state).await?;
    let nonce = uuid::Uuid::new_v4().simple().to_string();
    let qr = qr_url(&nonce);
    let (closed, receiver) = Pending::new();
    let completed = closed.clone();
    // This separate label has no IPC capability. No token, invite or return
    // address is included in the QR request, and the callback is never loaded.
    let popup = WebviewWindowBuilder::new(&window, "wechat-scan", WebviewUrl::External(qr.clone()))
        .parent(&window)
        .map_err(|_| UNAVAILABLE)?
        .title("微信扫码登录 · WorkspaceX")
        .inner_size(480.0, 600.0)
        .center()
        .incognito(true)
        .disable_drag_drop_handler()
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false)
        .on_navigation(move |url| completed.navigate(url, &qr, &nonce))
        .build()
        .map_err(|_| UNAVAILABLE)?;
    popup.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            closed.finish(Ok(None));
        }
    });

    let outcome = tokio::time::timeout(Duration::from_secs(600), receiver).await;
    let _ = popup.destroy();
    let code = outcome
        .map_err(|_| "wechat_login_timeout")?
        .map_err(|_| UNAVAILABLE)??;
    if code.is_some() {
        verify(&window, &state).await?;
    }
    Ok(code)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn restricts_caller_to_the_login_page_at_our_gateway() {
        let gateway = "http://127.0.0.1:42421";
        let allowed =
            |label, raw, isolated| login_page(label, &Url::parse(raw).unwrap(), gateway, isolated);
        let local = "http://localhost:42421/login?next=%2Fhome";
        assert!(allowed("main", local, false));
        assert!(allowed("main", "http://127.0.0.1:42421/login", false));
        assert!(!allowed("main", local, true));
        assert!(!allowed("wechat-scan", local, false));
        for denied in [
            "http://localhost:39120/login",
            "http://localhost:42421/home",
            "http://user@127.0.0.1:42421/login",
            "http://localhost.example:42421/login",
            "https://app.workspacex.cn/login",
        ] {
            assert!(!allowed("main", denied, false));
        }
    }

    #[test]
    fn requires_the_verified_selectable_cn_region() {
        let mode = json!({"ok": true, "cloud_region_selectable": true, "cloud_region": "cn",
            "cloud_origin": CN_ORIGIN, "regions": { "cn": CN_ORIGIN }});
        assert!(china_service(&mode));
        assert!(!china_service(&json!({})));
        for (key, value) in [
            ("ok", json!(false)),
            ("cloud_region_selectable", json!(false)),
            ("cloud_region", json!("us")),
            ("cloud_region", json!("devapp")),
            ("cloud_origin", json!("https://app.workspacex.us")),
            ("regions", json!({"cn": "https://other.example"})),
        ] {
            let mut changed = mode.clone();
            changed[key] = value;
            assert!(!china_service(&changed));
        }
    }

    #[test]
    fn scan_only_loads_the_original_wechat_url_and_never_loads_or_replays_callback() {
        let mut qr = qr_url("once");
        let (scan, mut result) = Pending::new();
        assert!(qr
            .as_str()
            .starts_with("https://open.weixin.qq.com/connect/qrconnect?"));
        assert!(qr
            .query_pairs()
            .any(|(k, v)| k == "redirect_uri" && v == "https://app.workspacex.cn/login"));
        assert!(scan.navigate(&qr, &qr, "once"));
        qr.set_fragment(None);
        assert!(scan.navigate(&qr, &qr_url("once"), "once"));
        assert!(!scan.navigate(&qr_url("other"), &qr, "once"));
        assert!(!scan.navigate(
            &Url::parse("https://example.com/login").unwrap(),
            &qr,
            "once"
        ));
        let redirect =
            |code| Url::parse(&format!("{CN_ORIGIN}/login?code={code}&state=once")).unwrap();
        assert!(!scan.navigate(&redirect("first"), &qr, "once"));
        assert!(!scan.navigate(&redirect("second"), &qr, "once"));
        scan.finish(Ok(None));
        assert_eq!(result.try_recv().unwrap(), Ok(Some("first".into())));
    }

    #[test]
    fn ignores_late_success_after_close_or_refusal() {
        let (scan, mut result) = Pending::new();
        scan.finish(Ok(None));
        scan.finish(Ok(Some("late".into())));
        assert_eq!(result.try_recv().unwrap(), Ok(None));
        let denied = Url::parse(&format!("{CN_ORIGIN}/login?state=one")).unwrap();
        assert_eq!(callback(&denied, "one"), Ok(None));
    }

    #[test]
    fn rejects_untrusted_redirects_stale_state_and_ambiguous_codes() {
        for raw in [
            "https://app.workspacex.cn.example/login?state=one&code=ok",
            "http://app.workspacex.cn/login?state=one&code=ok",
            "https://app.workspacex.cn:8080/login?state=one&code=ok",
            "https://user@app.workspacex.cn/login?state=one&code=ok",
            "https://app.workspacex.cn/login/other?state=one&code=ok",
            "https://app.workspacex.cn/login?code=ok",
            "https://app.workspacex.cn/login?state=stale&code=ok",
            "https://app.workspacex.cn/login?state=one&code=ok&state=one",
            "https://app.workspacex.cn/login?state=one&code=ok&code=other",
            "https://app.workspacex.cn/login?state=one&code=ok&error=cancel",
            "https://app.workspacex.cn/login?state=one&code=",
        ] {
            assert!(callback(&Url::parse(raw).unwrap(), "one").is_err());
        }
    }
}
