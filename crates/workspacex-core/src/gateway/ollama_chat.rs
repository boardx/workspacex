//! Local chat transport shared by the streaming and JSON endpoints.
use super::GatewayState;
use std::time::Duration;

/// A live daemon can list a model but fail to load it for inference.
pub(crate) enum StreamFailure {
    ModelUnavailable,
    Interrupted,
    OutputLimit,
    Runtime(String),
}

impl StreamFailure {
    pub(crate) fn into_event(self) -> serde_json::Value {
        let (code, message) = match self {
            Self::ModelUnavailable => (
                "LOCAL_CHAT_MODEL_UNAVAILABLE",
                "本机模型尚未安装或无法加载。请打开「本机模型管理」导入离线模型包后重试；当前仍可正常离线查阅已有对话、项目与大脑资料。".to_owned(),
            ),
            Self::Interrupted => (
                "LOCAL_STREAM_INTERRUPTED",
                "本地模型响应中断，你可以发送“继续”或重试。".to_owned(),
            ),
            Self::OutputLimit => (
                "LOCAL_CHAT_OUTPUT_LIMIT",
                "本次回答达到本地模型的长度上限，你可以发送“继续”获取剩余内容。".to_owned(),
            ),
            Self::Runtime(reason) => ("LOCAL_RUNTIME_UNAVAILABLE", reason),
        };
        serde_json::json!({ "type": "RUN_ERROR", "code": code, "message": message })
    }
}

impl From<&str> for StreamFailure {
    fn from(message: &str) -> Self {
        Self::Runtime(message.to_owned())
    }
}

pub(crate) fn is_default_daemon(base: &str) -> bool {
    matches!(
        base.trim_end_matches('/'),
        "http://127.0.0.1:11434" | "http://localhost:11434"
    )
}

/// A connection failure happens before the server receives the prompt. Never
/// replay a response, a timeout or part of a token stream. A custom endpoint
/// (including an allowlisted isolated instance) has its own lifecycle.
pub(crate) async fn post(
    state: &GatewayState,
    base: &str,
    payload: &serde_json::Value,
    timeout: Duration,
) -> Result<reqwest::Response, &'static str> {
    let url = format!("{base}/api/chat");
    let send = || async {
        let req = state.client.post(&url).json(payload);
        // A reqwest request timeout also expires during a healthy stream.
        // Bound the wait for headers here and each body read in the consumer.
        let req = if payload["stream"] == true { req } else { req.timeout(timeout) };
        tokio::time::timeout(timeout, req.send())
            .await
            .map_err(|_| "等待本地模型响应超时，请稍后重试。")
    };
    match send().await? {
        Ok(response) => return Ok(response),
        Err(e)
            if e.is_connect()
                && !e.is_timeout()
                && is_default_daemon(base)
                && !state.is_isolated() => {}
        Err(_) => return Err("无法连接本地 AI 运行时，请检查模型管理中的引擎状态。"),
    }

    // Join the normal desktop warm-up. Chat itself never installs software.
    tokio::time::timeout(Duration::from_secs(12), async {
        let _guard = super::OLLAMA_BOOTSTRAP_LOCK.lock().await;
        if state.is_isolated() {
            return Err("隔离模式禁止启动宿主机上的 Ollama。");
        }
        super::ensure_ollama_running_silent(&state.client, base, 40)
            .await
            .map_err(|_| "无法启动 Ollama，请在模型管理中检查本地引擎。")
    })
    .await
    .map_err(|_| "本地引擎尚未就绪，请稍后重试。")??;
    if state.is_isolated() {
        return Err("隔离模式禁止连接宿主机上的 Ollama。");
    }
    send().await?.map_err(|_| "无法连接本地 AI 运行时，请重试。")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_default_loopback_is_managed() {
        assert!(is_default_daemon("http://127.0.0.1:11434"));
        assert!(is_default_daemon("http://localhost:11434/"));
        for url in [
            "https://localhost:11434",
            "http://127.0.0.1:42001",
            "http://host:11434",
            "http://localhost:11434/proxy",
        ] {
            assert!(!is_default_daemon(url));
        }
    }
}
