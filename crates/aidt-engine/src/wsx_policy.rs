//! Unified WorkspaceX model routing policy reader and gateway adapter for AIDT Engine.
//!
//! Reads WorkspaceX's unified `model-routing-policy.json` / `model-routing.json` from
//! `WORKSPACEX_DATA_DIR` (or `~/.workspacex` when not in isolated mode) and routes
//! Plan B / Plan C / Plan D LLM calls through `WSX_GATEWAY_URL` so AIDT uses
//! WorkspaceX's managed cloud models without separate API key configuration.
//! Plan A (`local-only`) stays on local Ollama (`qwen3.5:4b`), and ASR/TTS remain local-first.

use reqwest::Client;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

pub const DEFAULT_LOCAL_LLM_MODEL: &str = "qwen3.5:4b";
const GATEWAY_STREAM_TIMEOUT_SECS: u64 = 180;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceXPolicy {
    pub preset: String,
    pub canonical_preset: String,
    pub use_cloud: bool,
    pub effective_model: String,
    pub managed_by_workspacex: bool,
    pub policy_path: Option<PathBuf>,
}

impl Default for WorkspaceXPolicy {
    fn default() -> Self {
        Self {
            preset: "local-only".to_string(),
            canonical_preset: "local-only".to_string(),
            use_cloud: false,
            effective_model: DEFAULT_LOCAL_LLM_MODEL.to_string(),
            managed_by_workspacex: true,
            policy_path: None,
        }
    }
}

impl WorkspaceXPolicy {
    pub fn to_status_json(&self, gateway_url: Option<&str>) -> Value {
        json!({
            "preset": self.preset,
            "canonicalPreset": self.canonical_preset,
            "useCloud": self.use_cloud,
            "effectiveModel": self.effective_model,
            "managedByWorkspaceX": self.managed_by_workspacex,
            "gatewayConfigured": gateway_url.is_some(),
            "asrLocalFirst": true,
            "ttsLocalFirst": true,
            "policyPath": self.policy_path.as_ref().map(|p| p.to_string_lossy().to_string()),
        })
    }
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn home_workspacex_dir() -> Option<PathBuf> {
    non_empty_env("HOME")
        .or_else(|| non_empty_env("USERPROFILE"))
        .map(|home| PathBuf::from(home).join(".workspacex"))
}

/// Normalize any WorkspaceX preset alias into `(display_preset, canonical_preset, wants_cloud, default_model)`.
fn classify_preset(raw: &str) -> (&'static str, &'static str, bool, &'static str) {
    match raw.trim().to_ascii_lowercase().as_str() {
        "hybrid-cn" | "china-balanced" | "plan-b" | "b" => {
            ("china-balanced", "hybrid-cn", true, "qwen-plus")
        }
        "hybrid-flagship" | "global-flagship" | "plan-c" | "c" => {
            ("global-flagship", "hybrid-flagship", true, "gpt-4o")
        }
        "custom" | "byok" | "plan-d" | "d" => ("custom", "custom", true, "gpt-4o-mini"),
        _ => ("local-only", "local-only", false, DEFAULT_LOCAL_LLM_MODEL),
    }
}

fn pick_existing_policy_file_in_dir(dir: &Path) -> Option<PathBuf> {
    let policy_alt = dir.join("model-routing-policy.json");
    let policy_main = dir.join("model-routing.json");
    let alt_exists = policy_alt.is_file();
    let main_exists = policy_main.is_file();
    match (alt_exists, main_exists) {
        (true, true) => {
            let alt_mtime = std::fs::metadata(&policy_alt)
                .and_then(|m| m.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            let main_mtime = std::fs::metadata(&policy_main)
                .and_then(|m| m.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            if alt_mtime > main_mtime {
                Some(policy_alt)
            } else {
                Some(policy_main)
            }
        }
        (true, false) => Some(policy_alt),
        (false, true) => Some(policy_main),
        (false, false) => None,
    }
}

/// Locate the active WorkspaceX policy file, honoring isolation boundaries.
pub fn find_policy_file(isolated: bool) -> Option<PathBuf> {
    if let Some(explicit) = non_empty_env("WORKSPACEX_POLICY_PATH") {
        let path = PathBuf::from(explicit);
        if path.is_file() {
            if !isolated {
                return Some(path);
            }
            let roots = crate::isolation_guard::allowed_isolated_roots(None, None);
            if crate::isolation_guard::is_path_within_isolated_roots(&path, &roots) {
                return Some(path);
            }
        }
    }

    if let Some(data_dir) = non_empty_env("WORKSPACEX_DATA_DIR") {
        let dir = PathBuf::from(data_dir);
        if let Some(found) = pick_existing_policy_file_in_dir(&dir) {
            if !isolated {
                return Some(found);
            }
            let roots = crate::isolation_guard::allowed_isolated_roots(None, None);
            if crate::isolation_guard::is_path_within_isolated_roots(&found, &roots) {
                return Some(found);
            }
        }
    }

    if !isolated {
        if let Some(home_wsx) = home_workspacex_dir() {
            if let Some(found) = pick_existing_policy_file_in_dir(&home_wsx) {
                return Some(found);
            }
        }
    }

    None
}

fn non_empty_str<'a>(val: Option<&'a str>) -> Option<&'a str> {
    val.map(str::trim).filter(|s| !s.is_empty())
}

/// Parse a WorkspaceX routing policy JSON payload into a resolved `WorkspaceXPolicy`.
pub fn parse_policy_json(
    value: &Value,
    policy_path: Option<PathBuf>,
    isolated: bool,
) -> WorkspaceXPolicy {
    let raw_preset = non_empty_str(value.get("preset").and_then(|v| v.as_str()))
        .unwrap_or("local-only");
    let (display_preset, canonical_preset, wants_cloud, default_model) =
        classify_preset(raw_preset);

    // Isolated mode must remain fail-closed (no remote cloud routing).
    let use_cloud = wants_cloud && !isolated;

    let slot_model = |slot: &str, expected_target: Option<&str>| -> Option<String> {
        let obj = value.get("slots")?.get(slot)?;
        if let Some(target) = expected_target {
            if obj.get("target").and_then(|v| v.as_str()) != Some(target) {
                return None;
            }
        }
        non_empty_str(
            obj.get("modelId")
                .or_else(|| obj.get("model_id"))
                .and_then(|v| v.as_str()),
        )
        .map(String::from)
    };

    let byok_model = value
        .get("byok")
        .and_then(|b| {
            let enabled = b.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
            if enabled {
                non_empty_str(b.get("model").and_then(|v| v.as_str())).map(String::from)
            } else {
                None
            }
        });

    let effective_model = if !use_cloud {
        slot_model("chat.fast", Some("local"))
            .unwrap_or_else(|| DEFAULT_LOCAL_LLM_MODEL.to_string())
    } else if canonical_preset == "custom" {
        byok_model
            .or_else(|| slot_model("chat.reasoning", Some("cloud")))
            .or_else(|| slot_model("chat.fast", Some("cloud")))
            .unwrap_or_else(|| default_model.to_string())
    } else {
        slot_model("chat.reasoning", Some("cloud"))
            .or_else(|| slot_model("chat.fast", Some("cloud")))
            .unwrap_or_else(|| default_model.to_string())
    };

    WorkspaceXPolicy {
        preset: display_preset.to_string(),
        canonical_preset: canonical_preset.to_string(),
        use_cloud,
        effective_model,
        managed_by_workspacex: true,
        policy_path,
    }
}

/// Load a WorkspaceX policy directly from a specific data directory (used by tests and helpers).
pub fn load_policy_from_dir(data_dir: &Path, isolated: bool) -> WorkspaceXPolicy {
    let Some(path) = pick_existing_policy_file_in_dir(data_dir) else {
        return WorkspaceXPolicy::default();
    };
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return WorkspaceXPolicy::default();
    };
    match serde_json::from_str::<Value>(&raw) {
        Ok(val) => parse_policy_json(&val, Some(path), isolated),
        Err(_) => WorkspaceXPolicy::default(),
    }
}

/// Load the active WorkspaceX model routing policy from disk.
pub fn load_active_policy() -> WorkspaceXPolicy {
    let isolated = crate::isolation_guard::is_isolated_mode();
    let Some(path) = find_policy_file(isolated) else {
        return WorkspaceXPolicy::default();
    };
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return WorkspaceXPolicy::default();
    };
    match serde_json::from_str::<Value>(&raw) {
        Ok(val) => parse_policy_json(&val, Some(path), isolated),
        Err(_) => WorkspaceXPolicy::default(),
    }
}

/// Resolve the live loopback WorkspaceX Core gateway URL from environment variables.
pub fn resolve_wsx_gateway_url() -> Option<String> {
    let raw = non_empty_env("WSX_GATEWAY_URL")
        .or_else(|| non_empty_env("AIDT_CORE_GATEWAY_URL"))?;
    let normalized = crate::cloud_llm::validate_loopback_gateway_url(&raw).ok()?;
    let port: u16 = normalized
        .rsplit_once(':')
        .and_then(|(_, p)| p.parse::<u16>().ok())?;
    if crate::isolation_guard::ensure_isolated_gateway_port_allowed(port, true).is_err() {
        return None;
    }
    Some(normalized)
}

/// Parse an AG-UI / OpenAI-compatible SSE stream body returned by `/_core/models/chat/stream`.
pub fn parse_sse_chat_response(body: &str) -> Result<String, String> {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return Err("empty response from WorkspaceX gateway".to_string());
    }

    // Handle plain JSON response if the gateway returned a non-SSE JSON payload.
    if trimmed.starts_with('{') {
        if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
            if val.get("ok") == Some(&Value::Bool(false)) {
                let err = val
                    .get("error")
                    .or_else(|| val.get("message"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("WorkspaceX cloud chat request failed");
                return Err(err.to_string());
            }
            for ptr in [
                "/reply",
                "/text",
                "/output/text",
                "/choices/0/message/content",
            ] {
                if let Some(s) = val.pointer(ptr).and_then(|v| v.as_str()) {
                    let s = s.trim();
                    if !s.is_empty() {
                        return Ok(s.to_string());
                    }
                }
            }
        }
    }

    let mut collected = String::new();

    for line in body.lines() {
        let line = line.trim();
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let data = data.trim();
        if data.is_empty() || data == "[DONE]" {
            continue;
        }
        let Ok(ev) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        let ev_type = ev.get("type").and_then(|v| v.as_str()).unwrap_or("");
        match ev_type {
            // The chat UI displays setup notices as assistant messages. They are
            // not model output and must never become a workshop artifact.
            "CUSTOM"
                if ev.get("name").and_then(Value::as_str) == Some("model_resolved")
                    && ev.pointer("/value/target").and_then(Value::as_str)
                        == Some("cloud-unavailable") =>
            {
                return Err("WorkspaceX cloud model is unavailable".to_string());
            }
            "TEXT_MESSAGE_CONTENT" => {
                if let Some(delta) = ev.get("delta").and_then(|v| v.as_str()) {
                    collected.push_str(delta);
                }
            }
            "RUN_ERROR" => {
                let msg = ev
                    .get("message")
                    .or_else(|| ev.get("error"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("WorkspaceX gateway stream error");
                return Err(msg.to_string());
            }
            _ => {
                if let Some(delta) = ev
                    .pointer("/choices/0/delta/content")
                    .and_then(|v| v.as_str())
                {
                    collected.push_str(delta);
                }
            }
        }
    }

    let out = collected.trim().to_string();
    if out.is_empty() {
        return Err("WorkspaceX gateway returned no text content".to_string());
    }
    Ok(out)
}

/// Route an AIDT LLM chat/completion call through WorkspaceX Core's unified `/_core/models/chat/stream`.
pub async fn execute_chat_via_wsx_gateway(
    gateway_url: &str,
    policy: &WorkspaceXPolicy,
    system: &str,
    user_prompt: &str,
) -> Result<String, String> {
    let mut messages = Vec::with_capacity(2);
    if !system.trim().is_empty() {
        messages.push(json!({ "role": "system", "content": system }));
    }
    messages.push(json!({ "role": "user", "content": user_prompt }));

    // Core reserves aidt-* for one-shot workshop inference. Never let it
    // allocate a personal chat id for an engine-generated prompt.
    let payload = json!({
        "threadId": format!("aidt-{}", uuid::Uuid::new_v4()),
        "messages": messages,
        "model": policy.effective_model,
        "forwardedProps": {
            "modelRoutingPolicy": policy.canonical_preset,
            "policyPreset": policy.preset,
        }
    });

    let client = Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(GATEWAY_STREAM_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("failed to build WorkspaceX gateway client: {e}"))?;

    let url = format!("{}/_core/models/chat/stream", gateway_url.trim_end_matches('/'));
    let resp = client
        .post(&url)
        .header("x-workspacex-model-policy", &policy.canonical_preset)
        .header("x-workspacex-selected-model", &policy.effective_model)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("WorkspaceX gateway request failed: {e}"))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("failed to read WorkspaceX gateway response: {e}"))?;

    if !status.is_success() {
        return Err(format!(
            "WorkspaceX gateway HTTP {}: {}",
            status.as_u16(),
            body.chars().take(240).collect::<String>()
        ));
    }

    parse_sse_chat_response(&body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::HeaderMap, routing::post, Router};
    use std::sync::{Arc, Mutex};
    use tokio::net::TcpListener;

    #[test]
    fn unavailable_route_notices_are_not_workshop_content() {
        let body = concat!(
            "data: {\"type\":\"CUSTOM\",\"name\":\"model_resolved\",\"value\":{\"target\":\"cloud-unavailable\"}}\n\n",
            "data: {\"type\":\"TEXT_MESSAGE_CONTENT\",\"delta\":\"Sign in to continue\"}\n\n",
            "data: {\"type\":\"RUN_FINISHED\"}\n\n",
        );
        assert!(parse_sse_chat_response(body).is_err());
        let available = body.replace("cloud-unavailable", "cloud");
        assert_eq!(parse_sse_chat_response(&available).unwrap(), "Sign in to continue");
    }

    #[test]
    fn failed_runs_never_publish_partial_text() {
        let body = concat!(
            "data: {\"type\":\"TEXT_MESSAGE_CONTENT\",\"delta\":\"Incomplete\"}\n\n",
            "data: {\"type\":\"RUN_ERROR\",\"message\":\"Interrupted\"}\n\n",
        );
        assert_eq!(parse_sse_chat_response(body).unwrap_err(), "Interrupted");
    }

    #[test]
    fn reads_model_routing_policy_json_for_plan_a_b_c_d() {
        let dir = std::env::temp_dir().join(format!("wsx-policy-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let policy_file = dir.join("model-routing-policy.json");

        // Plan A (local-only) -> local Ollama qwen3.5:4b
        std::fs::write(
            &policy_file,
            r#"{"preset":"local-only","slots":{"chat.fast":{"target":"local","modelId":"qwen3.5:4b"}}}"#,
        )
        .unwrap();
        let plan_a = load_policy_from_dir(&dir, false);
        assert_eq!(plan_a.preset, "local-only");
        assert!(!plan_a.use_cloud);
        assert_eq!(plan_a.effective_model, "qwen3.5:4b");
        assert!(plan_a.managed_by_workspacex);

        // Plan B (china-balanced / hybrid-cn) -> WorkspaceX Cloud
        std::fs::write(
            &policy_file,
            r#"{"preset":"china-balanced","slots":{"chat.reasoning":{"target":"cloud","modelId":"qwen-plus"}}}"#,
        )
        .unwrap();
        let plan_b = load_policy_from_dir(&dir, false);
        assert_eq!(plan_b.preset, "china-balanced");
        assert_eq!(plan_b.canonical_preset, "hybrid-cn");
        assert!(plan_b.use_cloud);
        assert_eq!(plan_b.effective_model, "qwen-plus");

        // Plan C (global-flagship / hybrid-flagship) -> WorkspaceX Cloud
        std::fs::write(
            &policy_file,
            r#"{"preset":"hybrid-flagship","slots":{"chat.reasoning":{"target":"cloud","modelId":"claude-sonnet-4-6"}}}"#,
        )
        .unwrap();
        let plan_c = load_policy_from_dir(&dir, false);
        assert_eq!(plan_c.preset, "global-flagship");
        assert_eq!(plan_c.canonical_preset, "hybrid-flagship");
        assert!(plan_c.use_cloud);
        assert_eq!(plan_c.effective_model, "claude-sonnet-4-6");

        // Isolated mode forces use_cloud = false even when Plan C is saved
        let plan_c_iso = load_policy_from_dir(&dir, true);
        assert!(!plan_c_iso.use_cloud);
        assert_eq!(plan_c_iso.effective_model, "qwen3.5:4b");

        // Plan D (custom BYOK)
        std::fs::write(
            &policy_file,
            r#"{"preset":"custom","byok":{"enabled":true,"model":"deepseek-chat"}}"#,
        )
        .unwrap();
        let plan_d = load_policy_from_dir(&dir, false);
        assert_eq!(plan_d.preset, "custom");
        assert!(plan_d.use_cloud);
        assert_eq!(plan_d.effective_model, "deepseek-chat");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn generate_text_switches_between_plan_a_ollama_and_plan_b_wsx_gateway() {
        if crate::isolation_guard::run_env_test_in_child().await {
            return;
        }

        let dir = std::env::temp_dir().join(format!("wsx-route-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let policy_file = dir.join("model-routing-policy.json");

        // Mock WorkspaceX Core gateway serving /_core/models/chat/stream as AG-UI SSE.
        let captured_policy_header: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let hdr_clone = Arc::clone(&captured_policy_header);
        let requests = Arc::new(Mutex::new(Vec::new()));
        let captured_requests = Arc::clone(&requests);
        let gw_app = Router::new().route(
            "/_core/models/chat/stream",
            post(move |headers: HeaderMap, axum::Json(body): axum::Json<Value>| {
                let hdr_clone = Arc::clone(&hdr_clone);
                captured_requests.lock().unwrap().push(body);
                async move {
                    if let Some(v) = headers.get("x-workspacex-model-policy").and_then(|v| v.to_str().ok()) {
                        *hdr_clone.lock().unwrap() = Some(v.to_string());
                    }
                    let sse = concat!(
                        "data: {\"type\":\"RUN_STARTED\"}\n\n",
                        "data: {\"type\":\"TEXT_MESSAGE_CONTENT\",\"delta\":\"Hello from \"}\n\n",
                        "data: {\"type\":\"TEXT_MESSAGE_CONTENT\",\"delta\":\"WorkspaceX Cloud!\"}\n\n",
                        "data: {\"type\":\"RUN_FINISHED\"}\n\n",
                    );
                    ([(axum::http::header::CONTENT_TYPE, "text/event-stream")], sse)
                }
            }),
        );
        let gw_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let gw_url = format!("http://127.0.0.1:{}", gw_listener.local_addr().unwrap().port());
        let gw_task = tokio::spawn(async move {
            let _ = axum::serve(gw_listener, gw_app).await;
        });

        // Mock local Ollama server serving /api/chat.
        let ollama_app = Router::new().route(
            "/api/chat",
            post(|| async {
                axum::Json(json!({
                    "message": { "role": "assistant", "content": "Hello from local Ollama!" }
                }))
            }),
        );
        let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let ollama_port = ollama_listener.local_addr().unwrap().port();
        let ollama_task = tokio::spawn(async move {
            let _ = axum::serve(ollama_listener, ollama_app).await;
        });

        std::env::set_var("WORKSPACEX_DATA_DIR", &dir);
        std::env::set_var("WSX_GATEWAY_URL", &gw_url);

        // 1. Plan B -> routes through WorkspaceX Cloud gateway, NOT Ollama.
        std::fs::write(
            &policy_file,
            r#"{"preset":"china-balanced","slots":{"chat.reasoning":{"target":"cloud","modelId":"qwen-plus"}}}"#,
        )
        .unwrap();
        let cloud_reply = crate::ollama::generate_text(
            "qwen3.5:4b",
            ollama_port,
            "You are helpful.",
            "Say hi",
            None,
            0.2,
            64,
        )
        .await
        .expect("Plan B should route through WSX gateway");
        assert_eq!(cloud_reply, "Hello from WorkspaceX Cloud!");
        crate::ollama::generate_text(
            "qwen3.5:4b", ollama_port, "", "请为设计思维共情访谈拟定两栏访谈提纲：", None, 0.2, 64,
        ).await.unwrap();
        {
            let bodies = requests.lock().unwrap();
            assert_eq!(bodies.len(), 2);
            for body in bodies.iter() {
                let id = body["threadId"].as_str().expect("internal correlation id");
                assert!(uuid::Uuid::parse_str(id.strip_prefix("aidt-").unwrap()).is_ok());
                assert!(body["forwardedProps"].get("chatThreadId").is_none());
            }
            assert_ne!(bodies[0]["threadId"], bodies[1]["threadId"]);
            assert_eq!(bodies[0]["messages"][1]["content"], "Say hi");
        }
        assert_eq!(
            captured_policy_header.lock().unwrap().as_deref(),
            Some("hybrid-cn")
        );

        // 2. Switch to Plan A (local-only) -> routes through local Ollama.
        std::fs::write(
            &policy_file,
            r#"{"preset":"local-only","slots":{"chat.fast":{"target":"local","modelId":"qwen3.5:4b"}}}"#,
        )
        .unwrap();
        let local_reply = crate::ollama::generate_text(
            "qwen3.5:4b",
            ollama_port,
            "You are helpful.",
            "Say hi",
            None,
            0.2,
            64,
        )
        .await
        .expect("Plan A should route through local Ollama");
        assert_eq!(local_reply, "Hello from local Ollama!");

        gw_task.abort();
        ollama_task.abort();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
