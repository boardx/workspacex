use axum::extract::ws::{CloseFrame, Message as AxumMsg, WebSocket};
use futures_util::{SinkExt, StreamExt};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message as TungMsg;

#[derive(Debug, Clone, Default)]
pub struct WsForwardHeaders {
    pub protocol: Option<String>,
    pub cookie: Option<String>,
    pub authorization: Option<String>,
    pub origin: Option<String>,
}

fn http_to_ws_origin(http_origin: &str) -> String {
    if let Some(rest) = http_origin.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = http_origin.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        http_origin.to_string()
    }
}

/// Bridge an incoming Axum WebSocket (from Tauri WebView or Browser) to a local upstream
/// WebSocket server (Yjs whiteboard, Socket.IO messaging, WebRTC signaling, or local ASR),
/// preserving auth headers (`Sec-WebSocket-Protocol`, `Cookie`, `Authorization`, `Origin`).
pub async fn bridge_websocket(
    mut client_ws: WebSocket,
    upstream_http_base: &str,
    path_and_query: &str,
    forward: WsForwardHeaders,
) {
    let ws_base = http_to_ws_origin(upstream_http_base.trim_end_matches('/'));
    let target_url = format!("{ws_base}{path_and_query}");

    let mut req = match target_url.clone().into_client_request() {
        Ok(r) => r,
        Err(err) => {
            let _ = client_ws
                .send(AxumMsg::Close(Some(CloseFrame {
                    code: 1011,
                    reason: format!("invalid upstream ws url: {err}").into(),
                })))
                .await;
            return;
        }
    };

    if let Some(proto) = forward.protocol.as_deref() {
        if let Ok(v) = HeaderValue::from_str(proto) {
            req.headers_mut().insert("sec-websocket-protocol", v);
        }
    }
    if let Some(cookie) = forward.cookie.as_deref() {
        if let Ok(v) = HeaderValue::from_str(cookie) {
            req.headers_mut().insert("cookie", v);
        }
    }
    if let Some(auth) = forward.authorization.as_deref() {
        if let Ok(v) = HeaderValue::from_str(auth) {
            req.headers_mut().insert("authorization", v);
        }
    }
    if let Some(origin) = forward.origin.as_deref() {
        if let Ok(v) = HeaderValue::from_str(origin) {
            req.headers_mut().insert("origin", v);
        }
    }

    let (upstream_ws, _) = match tokio_tungstenite::connect_async(req).await {
        Ok(pair) => pair,
        Err(err) => {
            let _ = client_ws
                .send(AxumMsg::Close(Some(CloseFrame {
                    code: 1011,
                    reason: format!("upstream ws unavailable: {err}").into(),
                })))
                .await;
            return;
        }
    };

    let (mut client_tx, mut client_rx) = client_ws.split();
    let (mut up_tx, mut up_rx) = upstream_ws.split();

    let c2u = async {
        while let Some(Ok(msg)) = client_rx.next().await {
            let mapped = match msg {
                AxumMsg::Text(t) => Some(TungMsg::Text(t.to_string().into())),
                AxumMsg::Binary(b) => Some(TungMsg::Binary(b)),
                AxumMsg::Ping(p) => Some(TungMsg::Ping(p)),
                AxumMsg::Pong(p) => Some(TungMsg::Pong(p)),
                AxumMsg::Close(_) => {
                    let _ = up_tx.send(TungMsg::Close(None)).await;
                    break;
                }
            };
            if let Some(frame) = mapped {
                if up_tx.send(frame).await.is_err() {
                    break;
                }
            }
        }
    };

    let u2c = async {
        while let Some(Ok(msg)) = up_rx.next().await {
            let mapped = match msg {
                TungMsg::Text(t) => Some(AxumMsg::Text(t.to_string().into())),
                TungMsg::Binary(b) => Some(AxumMsg::Binary(b)),
                TungMsg::Ping(p) => Some(AxumMsg::Ping(p)),
                TungMsg::Pong(p) => Some(AxumMsg::Pong(p)),
                TungMsg::Close(_) => {
                    let _ = client_tx.send(AxumMsg::Close(None)).await;
                    break;
                }
                TungMsg::Frame(_) => None,
            };
            if let Some(frame) = mapped {
                if client_tx.send(frame).await.is_err() {
                    break;
                }
            }
        }
    };

    tokio::select! {
        _ = c2u => {},
        _ = u2c => {},
    }
}
