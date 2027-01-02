//! True token-by-token SSE streaming and Plan A/B/C/D model routing for
//! `/api/copilotkit`, `/_core/models/chat/stream`, and local-first thread title generation.

use axum::body::Body;
use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use bytes::Bytes;
use futures_util::stream::{self, StreamExt};
use rusqlite::params;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::gateway::{has_real_cloud_bearer_token, GatewayState};
use crate::local_api::now_iso8601;
use crate::local_api_modules::local_chat_threads::{self, AccessError};
use crate::models::RECOMMENDED_LOCAL_MODEL;
use crate::policy::{ByokConfig, RoutingPolicy};

#[path = "attachment_extract.rs"]
pub(crate) mod attachment_extract;

const PLAN_BC_CLOUD_NOTICE: &str = "当前已选择套餐 B/C（WorkspaceX 云端模型）。请先登录 WorkspaceX 账号以使用官方云端模型，或切回套餐 A 使用本地模型 qwen3.5:4b。\n\nPlan B/C (WorkspaceX Cloud) is active. Please sign in to your WorkspaceX account to use official cloud models, or switch back to Plan A to use the local model qwen3.5:4b.";

const PLAN_D_BYOK_NOTICE: &str = "当前已选择套餐 D（自定义 BYOK 模型），但尚未配置云端 API Key。请在右上角「模型管理」中填入 API Key（BYOK），或切回套餐 A 使用本地模型 qwen3.5:4b。\n\nPlan D (Custom BYOK) is active, but no cloud API key is configured. Please enter your API key in Model Settings, or switch back to Plan A to use the local model qwen3.5:4b.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanPreset {
    LocalOnly,
    ChinaBalanced,
    GlobalFlagship,
    Custom,
}

impl PlanPreset {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "local-only" | "local" | "plan-a" | "a" => Some(Self::LocalOnly),
            "hybrid-cn" | "china-balanced" | "plan-b" | "b" => Some(Self::ChinaBalanced),
            "hybrid-flagship" | "global-flagship" | "plan-c" | "c" => Some(Self::GlobalFlagship),
            "custom" | "byok" | "plan-d" | "d" => Some(Self::Custom),
            _ => None,
        }
    }

    pub fn canonical_policy_preset(self) -> &'static str {
        match self {
            Self::LocalOnly => "local-only",
            Self::ChinaBalanced => "hybrid-cn",
            Self::GlobalFlagship => "hybrid-flagship",
            Self::Custom => "custom",
        }
    }

    pub fn display_key(self) -> &'static str {
        match self {
            Self::LocalOnly => "local-only",
            Self::ChinaBalanced => "china-balanced",
            Self::GlobalFlagship => "global-flagship",
            Self::Custom => "custom",
        }
    }

    pub fn default_cloud_model(self) -> &'static str {
        match self {
            Self::ChinaBalanced => "qwen-plus",
            Self::GlobalFlagship => "gpt-4o",
            Self::Custom => "gpt-4o-mini",
            Self::LocalOnly => RECOMMENDED_LOCAL_MODEL,
        }
    }
}

/// Normalize preset aliases (such as `china-balanced` / `global-flagship`) into
/// canonical policy preset names stored by `PolicyStore`.
pub fn normalize_preset_alias(raw: &str) -> Option<&'static str> {
    PlanPreset::parse(raw).map(PlanPreset::canonical_policy_preset)
}

#[derive(Debug, Clone)]
enum StreamRouteTarget {
    LocalOllama {
        model: String,
        preset: PlanPreset,
    },
    OpenAiCompatCloud {
        base_url: String,
        api_key: Option<String>,
        model: String,
        provider: String,
        preset: PlanPreset,
    },
    WorkspaceXCloudAgui {
        agui_url: String,
        bearer: Option<String>,
        model: String,
        provider: String,
        preset: PlanPreset,
    },
    CloudUnavailableNotice {
        message: String,
        provider: String,
        model: String,
        preset: PlanPreset,
    },
}

fn non_empty_trimmed(val: Option<&str>) -> Option<String> {
    val.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn default_endpoint_for_provider(provider: &str) -> &'static str {
    match provider.trim().to_ascii_lowercase().as_str() {
        "dashscope" | "aliyun" | "qwen" => "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "deepseek" => "https://api.deepseek.com/v1",
        "openrouter" => "https://openrouter.ai/api/v1",
        _ => "https://api.openai.com/v1",
    }
}

fn format_openai_chat_completions_url(base_url: &str) -> String {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.ends_with("/chat/completions") {
        trimmed.to_string()
    } else if trimmed.ends_with("/v1") || trimmed.ends_with("/compatible-mode/v1") {
        format!("{trimmed}/chat/completions")
    } else {
        format!("{trimmed}/v1/chat/completions")
    }
}

fn read_alt_policy_file(data_root_dir: &Path) -> Option<Value> {
    let alt_path = data_root_dir.join("model-routing-policy.json");
    let raw = std::fs::read_to_string(alt_path).ok()?;
    serde_json::from_str::<Value>(&raw).ok()
}

fn extract_alt_byok(alt: &Value) -> Option<ByokConfig> {
    let byok = alt.get("byok")?;
    let api_key = non_empty_trimmed(byok.get("apiKey").and_then(|v| v.as_str()));
    let endpoint = non_empty_trimmed(byok.get("endpoint").and_then(|v| v.as_str()));
    let model = non_empty_trimmed(byok.get("model").and_then(|v| v.as_str()));
    let provider = non_empty_trimmed(byok.get("provider").and_then(|v| v.as_str()))
        .unwrap_or_else(|| "openai".to_string());
    let enabled = byok
        .get("enabled")
        .and_then(|v| v.as_bool())
        .unwrap_or(api_key.is_some());
    Some(ByokConfig {
        enabled,
        provider,
        endpoint,
        model,
        api_key,
    })
}

fn resolve_env_cloud_credentials(preset: PlanPreset) -> Option<(String, String, String, String)> {
    let candidates: &[(&str, &str, &str, &str)] = match preset {
        PlanPreset::ChinaBalanced => &[
            (
                "DASHSCOPE_API_KEY",
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
                "qwen-plus",
                "dashscope",
            ),
            (
                "DEEPSEEK_API_KEY",
                "https://api.deepseek.com/v1",
                "deepseek-chat",
                "deepseek",
            ),
            (
                "OPENROUTER_API_KEY",
                "https://openrouter.ai/api/v1",
                "qwen/qwen-plus",
                "openrouter",
            ),
            (
                "OPENAI_API_KEY",
                "https://api.openai.com/v1",
                "gpt-4o-mini",
                "openai",
            ),
        ],
        PlanPreset::GlobalFlagship | PlanPreset::Custom | PlanPreset::LocalOnly => &[
            (
                "OPENAI_API_KEY",
                "https://api.openai.com/v1",
                "gpt-4o",
                "openai",
            ),
            (
                "OPENROUTER_API_KEY",
                "https://openrouter.ai/api/v1",
                "openai/gpt-4o",
                "openrouter",
            ),
            (
                "DASHSCOPE_API_KEY",
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
                "qwen-plus",
                "dashscope",
            ),
            (
                "DEEPSEEK_API_KEY",
                "https://api.deepseek.com/v1",
                "deepseek-chat",
                "deepseek",
            ),
        ],
    };

    for &(env_key, base_url, model, provider) in candidates {
        if let Some(key) = non_empty_env(env_key) {
            return Some((
                base_url.to_string(),
                key,
                model.to_string(),
                provider.to_string(),
            ));
        }
    }
    None
}

async fn resolve_route_target(
    state: &GatewayState,
    headers: &HeaderMap,
    policy: &RoutingPolicy,
    active_preset: PlanPreset,
    alt_byok: Option<&ByokConfig>,
    requested_model: Option<&str>,
    privacy_locked: bool,
) -> StreamRouteTarget {
    let local_model = requested_model
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .filter(|m| {
            !m.starts_with("claude-")
                && !m.starts_with("gpt-")
                && !m.starts_with("gemini-")
                && !m.starts_with("qwen-plus")
                && !m.starts_with("qwen-max")
                && !m.starts_with("deepseek-")
        })
        .map(String::from)
        .or_else(|| {
            policy
                .slots
                .get("chat.fast")
                .filter(|s| s.target == "local")
                .map(|s| s.model_id.clone())
        })
        .unwrap_or_else(|| RECOMMENDED_LOCAL_MODEL.to_string());

    if active_preset == PlanPreset::LocalOnly || privacy_locked {
        return StreamRouteTarget::LocalOllama {
            model: local_model,
            preset: if privacy_locked {
                PlanPreset::LocalOnly
            } else {
                active_preset
            },
        };
    }

    let isolated = state.is_isolated();
    if isolated {
        let notice = if active_preset == PlanPreset::Custom {
            PLAN_D_BYOK_NOTICE
        } else {
            PLAN_BC_CLOUD_NOTICE
        };
        return StreamRouteTarget::CloudUnavailableNotice {
            message: notice.to_string(),
            provider: if active_preset == PlanPreset::Custom {
                "byok".to_string()
            } else {
                "workspacex-cloud".to_string()
            },
            model: active_preset.default_cloud_model().to_string(),
            preset: active_preset,
        };
    }

    if state.is_strict_offline() {
        return StreamRouteTarget::CloudUnavailableNotice {
            message: "当前处于严格离线模式，已禁止外发及云端模型回退。请切回套餐 A 使用本机模型，或打开「本机模型管理」导入离线模型包。".to_string(),
            provider: "strict-offline".to_string(),
            model: active_preset.default_cloud_model().to_string(),
            preset: active_preset,
        };
    }

    let effective_byok = if policy.byok.api_key.as_deref().map(str::trim).is_some_and(|s| !s.is_empty()) {
        Some(&policy.byok)
    } else {
        alt_byok
    };

    let explicit_byok_ready = effective_byok
        .filter(|b| b.enabled)
        .and_then(|b| non_empty_trimmed(b.api_key.as_deref()).map(|k| (b, k)));

    match active_preset {
        PlanPreset::ChinaBalanced | PlanPreset::GlobalFlagship => {
            // Only use user BYOK when explicitly enabled with a non-empty key.
            if let Some((byok, key)) = explicit_byok_ready {
                let base_url = non_empty_trimmed(byok.endpoint.as_deref())
                    .unwrap_or_else(|| default_endpoint_for_provider(&byok.provider).to_string());
                let model = non_empty_trimmed(requested_model)
                    .or_else(|| non_empty_trimmed(byok.model.as_deref()))
                    .unwrap_or_else(|| active_preset.default_cloud_model().to_string());
                return StreamRouteTarget::OpenAiCompatCloud {
                    base_url,
                    api_key: Some(key),
                    model,
                    provider: byok.provider.clone(),
                    preset: active_preset,
                };
            }

            let bearer = headers
                .get(header::AUTHORIZATION)
                .and_then(|v| v.to_str().ok())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from);
            let has_real_session = has_real_cloud_bearer_token(headers);

            // WorkspaceX managed cloud OpenAI-compatible endpoint configured on the gateway.
            if let Some(base_url) = non_empty_trimmed(state.config.cloud_base_url.as_deref()) {
                let key = non_empty_trimmed(state.config.cloud_api_key.as_deref()).or_else(|| {
                    if has_real_session {
                        bearer
                            .as_deref()
                            .and_then(|h| h.strip_prefix("Bearer ").or_else(|| h.strip_prefix("bearer ")))
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty())
                    } else {
                        None
                    }
                });
                let model = non_empty_trimmed(requested_model)
                    .unwrap_or_else(|| active_preset.default_cloud_model().to_string());
                return StreamRouteTarget::OpenAiCompatCloud {
                    base_url,
                    api_key: key,
                    model,
                    provider: "workspacex-cloud".to_string(),
                    preset: active_preset,
                };
            }

            // WorkspaceX Cloud Server via configured api_upstream (when explicitly configured and reachable).
            let trimmed_api = state.config.api_upstream.trim().trim_end_matches('/');
            let has_explicit_api = !trimmed_api.is_empty()
                && (trimmed_api != "http://127.0.0.1:3200"
                    || state.is_default_local_api_3200_listening().await);
            if has_explicit_api {
                let model = non_empty_trimmed(requested_model)
                    .unwrap_or_else(|| active_preset.default_cloud_model().to_string());
                return StreamRouteTarget::WorkspaceXCloudAgui {
                    agui_url: format!("{trimmed_api}/copilotkit/agui"),
                    bearer,
                    model,
                    provider: "workspacex-cloud".to_string(),
                    preset: active_preset,
                };
            }

            // WorkspaceX Cloud Server via signed-in user's cloud origin session.
            // Public cloud ingress routes `/api/copilotkit/*` to the CopilotRuntime handler
            // (`/api/copilotkit/agent/default/run`), which bridges internally to `/copilotkit/agui`.
            if has_real_session {
                let account = state.runtime_mode.read().await;
                if !account.permits_session(headers) {
                    return StreamRouteTarget::CloudUnavailableNotice {
                        message: PLAN_BC_CLOUD_NOTICE.to_string(),
                        provider: "workspacex-cloud".to_string(),
                        model: active_preset.default_cloud_model().to_string(),
                        preset: active_preset,
                    };
                }
                let origin = account.cloud_origin.trim().trim_end_matches('/');
                if !origin.is_empty() {
                    let model = non_empty_trimmed(requested_model)
                        .unwrap_or_else(|| active_preset.default_cloud_model().to_string());
                    return StreamRouteTarget::WorkspaceXCloudAgui {
                        agui_url: format!("{origin}/api/copilotkit/agent/default/run"),
                        bearer,
                        model,
                        provider: "workspacex-cloud".to_string(),
                        preset: active_preset,
                    };
                }
            }

            // Server-side managed cloud provider key in process environment.
            if let Some((base_url, key, default_model, provider)) =
                resolve_env_cloud_credentials(active_preset)
            {
                let model = non_empty_trimmed(requested_model).unwrap_or(default_model);
                return StreamRouteTarget::OpenAiCompatCloud {
                    base_url,
                    api_key: Some(key),
                    model,
                    provider,
                    preset: active_preset,
                };
            }

            // Do NOT silently fall back to local qwen3.5:4b and do NOT ask for BYOK on Plan B/C.
            StreamRouteTarget::CloudUnavailableNotice {
                message: PLAN_BC_CLOUD_NOTICE.to_string(),
                provider: "workspacex-cloud".to_string(),
                model: active_preset.default_cloud_model().to_string(),
                preset: active_preset,
            }
        }
        PlanPreset::Custom => {
            // Plan D uses user BYOK first, then configured cloud credentials.
            if let Some(byok) = effective_byok {
                if let Some(key) = non_empty_trimmed(byok.api_key.as_deref()) {
                    let base_url = non_empty_trimmed(byok.endpoint.as_deref())
                        .or_else(|| non_empty_trimmed(state.config.cloud_base_url.as_deref()))
                        .unwrap_or_else(|| default_endpoint_for_provider(&byok.provider).to_string());
                    let model = non_empty_trimmed(requested_model)
                        .or_else(|| non_empty_trimmed(byok.model.as_deref()))
                        .unwrap_or_else(|| active_preset.default_cloud_model().to_string());
                    return StreamRouteTarget::OpenAiCompatCloud {
                        base_url,
                        api_key: Some(key),
                        model,
                        provider: byok.provider.clone(),
                        preset: active_preset,
                    };
                }
            }

            if let (Some(base_url), Some(key)) = (
                non_empty_trimmed(state.config.cloud_base_url.as_deref()),
                non_empty_trimmed(state.config.cloud_api_key.as_deref()),
            ) {
                let model = non_empty_trimmed(requested_model)
                    .unwrap_or_else(|| active_preset.default_cloud_model().to_string());
                return StreamRouteTarget::OpenAiCompatCloud {
                    base_url,
                    api_key: Some(key),
                    model,
                    provider: "custom-cloud".to_string(),
                    preset: active_preset,
                };
            }

            if let Some((base_url, key, default_model, provider)) =
                resolve_env_cloud_credentials(active_preset)
            {
                let model = non_empty_trimmed(requested_model).unwrap_or(default_model);
                return StreamRouteTarget::OpenAiCompatCloud {
                    base_url,
                    api_key: Some(key),
                    model,
                    provider,
                    preset: active_preset,
                };
            }

            StreamRouteTarget::CloudUnavailableNotice {
                message: PLAN_D_BYOK_NOTICE.to_string(),
                provider: "byok".to_string(),
                model: active_preset.default_cloud_model().to_string(),
                preset: active_preset,
            }
        }
        PlanPreset::LocalOnly => StreamRouteTarget::LocalOllama {
            model: local_model,
            preset: PlanPreset::LocalOnly,
        },
    }
}

fn encode_sse(event: &Value) -> Bytes {
    let line = format!(
        "data: {}\n\n",
        serde_json::to_string(event).unwrap_or_else(|_| "{}".to_string())
    );
    Bytes::from(line)
}

async fn send_sse(tx: &mpsc::Sender<Result<Bytes, std::io::Error>>, event: &Value) -> bool {
    tx.send(Ok(encode_sse(event))).await.is_ok()
}

/// Incrementally strips `<think>...</think>` blocks from streamed token deltas
/// while forwarding visible tokens immediately.
#[derive(Default)]
struct ThinkTagFilter {
    in_think: bool,
    pending: String,
}

impl ThinkTagFilter {
    fn push(&mut self, chunk: &str) -> String {
        self.pending.push_str(chunk);
        let mut out = String::new();
        loop {
            if self.in_think {
                if let Some(end_idx) = self.pending.find("</think>") {
                    self.pending.drain(..end_idx + "</think>".len());
                    self.in_think = false;
                } else {
                    // Keep only enough tail to match a split `</think>` tag.
                    if self.pending.len() > 8 {
                        let keep_from = self.pending.len() - 8;
                        let safe = self.pending.floor_char_boundary(keep_from);
                        self.pending.drain(..safe);
                    }
                    break;
                }
            } else if let Some(start_idx) = self.pending.find("<think>") {
                out.push_str(&self.pending[..start_idx]);
                self.pending.drain(..start_idx + "<think>".len());
                self.in_think = true;
            } else {
                // Hold back a potential partial `<think>` prefix at the tail.
                let hold = "<think>".len().saturating_sub(1);
                if let Some(lt_pos) = self.pending.rfind('<') {
                    if self.pending.len() - lt_pos <= hold {
                        out.push_str(&self.pending[..lt_pos]);
                        self.pending.drain(..lt_pos);
                        break;
                    }
                }
                out.push_str(&self.pending);
                self.pending.clear();
                break;
            }
        }
        out
    }

    fn finish(&mut self) -> String {
        if self.in_think {
            self.pending.clear();
            return String::new();
        }
        std::mem::take(&mut self.pending)
    }
}

pub(crate) fn sanitize_fallback_thread_title(raw: &str) -> String {
    let without_att = raw
        .split("【附件内容")
        .next()
        .unwrap_or(raw)
        .split("【本会话已上传参考资料")
        .next()
        .unwrap_or(raw);
    let first_line = without_att
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    first_line.chars().take(40).collect()
}

fn persist_assistant_reply_sqlite(
    state: &GatewayState,
    owner_id: &str,
    thread_id: &str,
    run_id: &str,
    message_id: &str,
    assistant_text: &str,
    reply_to: Option<&str>,
) -> Result<(), AccessError> {
    let trimmed = assistant_text.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let now = now_iso8601();
    let record = json!({
        "id": message_id,
        "authorKind": "agent",
        "authorId": "workspacex-assistant",
        "agentId": "default",
        "text": trimmed,
        "clientMessageId": null,
        "agentRunId": run_id,
        "replyToMessageId": reply_to,
        "createdAt": now,
    });
    // A thread may have been archived, deleted, or replaced during inference.
    let mut conn = state.local_workspace.conn.lock().map_err(|_| AccessError::Unavailable)?;
    let tx = conn.transaction()?;
    local_chat_threads::lookup(&tx, thread_id, owner_id)?
        .ok_or(AccessError::Hidden)?
        .writable()?;
    tx.execute(
        "INSERT INTO local_chat_messages VALUES (?1,?2,?3,?4)",
        params![message_id, thread_id, record.to_string(), now],
    )?;
    tx.execute(
        "UPDATE local_chat_threads SET updated_at = ?1 WHERE thread_id = ?2",
        params![now, thread_id],
    )?;
    tx.commit()?;
    Ok(())
}

// Ollama's model card is not the context allocated by a running daemon.
// Match the desktop runtime's 8K default, respecting explicitly configured slots.
fn local_chat_context() -> u64 {
    std::env::var("OLLAMA_CONTEXT_LENGTH")
        .ok()
        .and_then(|raw| raw.parse().ok())
        .filter(|n| *n > 0)
        .unwrap_or(8192)
}

const LOCAL_CHAT_IDLE_TIMEOUT: Duration = Duration::from_secs(180);

async fn stream_from_ollama(
    state: &GatewayState,
    model: &str,
    messages: &[Value],
    message_id: &str,
    tx: &mpsc::Sender<Result<Bytes, std::io::Error>>,
) -> Result<String, crate::gateway::ollama_chat::StreamFailure> {
    use crate::gateway::ollama_chat::StreamFailure;
    let ollama_base = state
        .resolve_ollama_base_url()
        .map_err(|reason| StreamFailure::Runtime(format!("Ollama endpoint unavailable: {reason}")))?;
    let payload = json!({
        "model": model,
        "messages": messages,
        "stream": true,
        "think": false,
        "options": { "num_ctx": local_chat_context(), "num_predict": 4096 }
    });
    let mut resp = tokio::select! {
        biased;
        _ = tx.closed() => return Err(StreamFailure::Interrupted),
        response = crate::gateway::ollama_chat::post(
            state, &ollama_base, &payload, LOCAL_CHAT_IDLE_TIMEOUT,
        ) => response?,
    };

    if resp.status() == StatusCode::NOT_FOUND
        && cfg!(all(target_os = "macos", target_arch = "aarch64"))
        && !model.ends_with("-mlx")
    {
        let mlx_payload = json!({
            "model": format!("{model}-mlx"),
            "messages": messages,
            "stream": true,
            "think": false,
            "options": { "num_ctx": local_chat_context(), "num_predict": 4096 }
        });
        if let Ok(mlx_resp) = tokio::select! {
            biased;
            _ = tx.closed() => return Err(StreamFailure::Interrupted),
            response = crate::gateway::ollama_chat::post(
                state, &ollama_base, &mlx_payload, LOCAL_CHAT_IDLE_TIMEOUT,
            ) => response,
        } {
            if mlx_resp.status().is_success() {
                resp = mlx_resp;
            }
        }
    }

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(StreamFailure::ModelUnavailable);
    }
    if !resp.status().is_success() {
        return Err(StreamFailure::Runtime(format!("本地模型返回 HTTP {}", resp.status().as_u16())));
    }

    let mut accumulated = String::new();
    let mut filter = ThinkTagFilter::default();
    let mut buf = Vec::<u8>::new();
    let mut byte_stream = resp.bytes_stream();

    // Do not commit a partial response as a successful turn. A final NDJSON
    // record may contain visible text and may lack a trailing newline.
    'stream: loop {
        let chunk = tokio::select! {
            biased;
            _ = tx.closed() => return Err(StreamFailure::Interrupted),
            next = tokio::time::timeout(LOCAL_CHAT_IDLE_TIMEOUT, byte_stream.next()) =>
                next.map_err(|_| StreamFailure::Interrupted)?,
        };
        let eof = chunk.is_none();
        match chunk {
            Some(bytes) => buf.extend_from_slice(&bytes.map_err(|_| StreamFailure::Interrupted)?),
            None => buf.push(b'\n'),
        }
        while let Some(nl_pos) = buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = buf.drain(..=nl_pos).collect();
            if line.iter().all(u8::is_ascii_whitespace) {
                continue;
            }
            let event: Value = serde_json::from_slice(&line).map_err(|_| StreamFailure::Interrupted)?;
            if !event["error"].is_null() {
                return Err("本地模型响应中断，请检查模型状态后重试。".into());
            }
            let content = event["message"]["content"].as_str()
                .or_else(|| event["response"].as_str())
                .unwrap_or_default();
            let done = event["done"] == true;
            let mut clean = filter.push(content);
            if done {
                clean.push_str(&filter.finish());
            }
            if !clean.is_empty() {
                accumulated.push_str(&clean);
                if !send_sse(tx, &json!({
                    "type": "TEXT_MESSAGE_CONTENT",
                    "messageId": message_id,
                    "delta": clean,
                })).await {
                    return Err(StreamFailure::Interrupted);
                }
            }
            if done {
                match event["done_reason"].as_str() {
                    Some("length") => return Err(StreamFailure::OutputLimit),
                    Some("stop") | None => break 'stream,
                    _ => return Err(StreamFailure::Interrupted),
                }
            }
        }
        if eof {
            return Err(StreamFailure::Interrupted);
        }
    }

    if accumulated.trim().is_empty() {
        return Err("本地模型未返回内容，请检查模型状态。".into());
    }
    Ok(accumulated)
}

async fn stream_from_openai_compat(
    state: &GatewayState,
    base_url: &str,
    api_key: Option<&str>,
    model: &str,
    messages: &[Value],
    message_id: &str,
    tx: &mpsc::Sender<Result<Bytes, std::io::Error>>,
) -> Result<String, String> {
    let chat_url = format_openai_chat_completions_url(base_url);
    let mut req = state
        .client
        .post(&chat_url)
        .timeout(Duration::from_secs(210))
        .json(&json!({
            "model": model,
            "messages": messages,
            "stream": true,
        }));
    if let Some(key) = api_key.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.bearer_auth(key);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Failed to reach cloud endpoint: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Cloud endpoint returned HTTP {}", resp.status().as_u16()));
    }

    let mut accumulated = String::new();
    let mut filter = ThinkTagFilter::default();
    let mut buf = Vec::<u8>::new();
    let mut byte_stream = resp.bytes_stream();

    while let Some(chunk_res) = byte_stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Cloud stream read error: {e}"))?;
        buf.extend_from_slice(&chunk);
        while let Some(nl_pos) = buf.iter().position(|&b| b == b'\n') {
            let line_bytes: Vec<u8> = buf.drain(..=nl_pos).collect();
            let line = String::from_utf8_lossy(&line_bytes);
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with(':') {
                continue;
            }
            let payload_str = trimmed
                .strip_prefix("data:")
                .map(str::trim)
                .unwrap_or(trimmed);
            if payload_str == "[DONE]" {
                break;
            }
            if let Ok(parsed) = serde_json::from_str::<Value>(payload_str) {
                let delta_opt = parsed
                    .get("choices")
                    .and_then(|c| c.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|first| {
                        first
                            .get("delta")
                            .and_then(|d| d.get("content"))
                            .and_then(|c| c.as_str())
                            .or_else(|| {
                                first
                                    .get("message")
                                    .and_then(|m| m.get("content"))
                                    .and_then(|c| c.as_str())
                            })
                    });
                if let Some(delta) = delta_opt {
                    let clean = filter.push(delta);
                    if !clean.is_empty() {
                        accumulated.push_str(&clean);
                        if !send_sse(
                            tx,
                            &json!({
                                "type": "TEXT_MESSAGE_CONTENT",
                                "messageId": message_id,
                                "delta": clean,
                            }),
                        )
                        .await
                        {
                            return Ok(accumulated);
                        }
                    }
                }
            }
        }
    }

    let rem = filter.finish();
    if !rem.is_empty() {
        accumulated.push_str(&rem);
        let _ = send_sse(
            tx,
            &json!({
                "type": "TEXT_MESSAGE_CONTENT",
                "messageId": message_id,
                "delta": rem,
            }),
        )
        .await;
    }

    Ok(accumulated)
}

/// Both the regular chat UI and explicit studio model requests use the
/// signed-in account's CopilotRuntime ingress and the same redirect policy.
pub(crate) async fn post_cloud_agui(
    client: &reqwest::Client,
    agui_url: &str,
    bearer: Option<&str>,
    raw_payload: &Value,
) -> Result<reqwest::Response, String> {
    let mut req = client
        .post(agui_url)
        .timeout(Duration::from_secs(210))
        .header(header::ACCEPT, "text/event-stream")
        .json(raw_payload);
    if let Some(auth) = bearer.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.header(header::AUTHORIZATION, auth);
    }

    let mut resp = req
        .send()
        .await
        .map_err(|e| format!("Failed to reach WorkspaceX Cloud Server: {e}"))?;
    if resp.status() == StatusCode::NOT_FOUND && agui_url.ends_with("/api/copilotkit/agent/default/run") {
        let fallback_url = format!(
            "{}/copilotkit/agui",
            agui_url.trim_end_matches("/api/copilotkit/agent/default/run")
        );
        let mut retry_req = client
            .post(&fallback_url)
            .timeout(Duration::from_secs(210))
            .header(header::ACCEPT, "text/event-stream")
            .json(raw_payload);
        if let Some(auth) = bearer.map(str::trim).filter(|s| !s.is_empty()) {
            retry_req = retry_req.header(header::AUTHORIZATION, auth);
        }
        resp = retry_req
            .send()
            .await
            .map_err(|e| format!("Failed to reach WorkspaceX Cloud Server: {e}"))?;
    }
    if !resp.status().is_success() {
        return Err(format!(
            "WorkspaceX Cloud Server returned HTTP {}",
            resp.status().as_u16()
        ));
    }

    Ok(resp)
}

async fn stream_from_workspacex_cloud_agui(
    state: &GatewayState,
    agui_url: &str,
    bearer: Option<&str>,
    raw_payload: &Value,
    message_id: &str,
    tx: &mpsc::Sender<Result<Bytes, std::io::Error>>,
) -> Result<String, String> {
    let resp = post_cloud_agui(&state.client, agui_url, bearer, raw_payload).await?;
    let mut accumulated = String::new();
    let mut buf = Vec::<u8>::new();
    let mut byte_stream = resp.bytes_stream();

    while let Some(chunk_res) = byte_stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("WorkspaceX Cloud stream read error: {e}"))?;
        buf.extend_from_slice(&chunk);
        while let Some(nl_pos) = buf.iter().position(|&b| b == b'\n') {
            let line_bytes: Vec<u8> = buf.drain(..=nl_pos).collect();
            let line = String::from_utf8_lossy(&line_bytes);
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with(':') {
                continue;
            }
            let Some(payload_str) = trimmed.strip_prefix("data:").map(str::trim) else {
                continue;
            };
            if payload_str == "[DONE]" {
                break;
            }
            if let Ok(parsed) = serde_json::from_str::<Value>(payload_str) {
                let ev_type = parsed.get("type").and_then(|v| v.as_str()).unwrap_or("");
                if ev_type == "RUN_ERROR" {
                    let code = parsed
                        .get("code")
                        .or_else(|| parsed.get("message"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("CLOUD_RUN_ERROR");
                    return Err(format!("Cloud run error ({code})"));
                } else if ev_type == "TEXT_MESSAGE_CONTENT" {
                    if let Some(delta) = parsed.get("delta").and_then(|v| v.as_str()) {
                        if !delta.is_empty() {
                            accumulated.push_str(delta);
                            if !send_sse(
                                tx,
                                &json!({
                                    "type": "TEXT_MESSAGE_CONTENT",
                                    "messageId": message_id,
                                    "delta": delta,
                                }),
                            )
                            .await
                            {
                                return Ok(accumulated);
                            }
                        }
                    }
                } else if let Some(delta) = parsed
                    .get("choices")
                    .and_then(|c| c.as_array())
                    .and_then(|a| a.first())
                    .and_then(|f| f.get("delta"))
                    .and_then(|d| d.get("content"))
                    .and_then(|c| c.as_str())
                {
                    if !delta.is_empty() {
                        accumulated.push_str(delta);
                        if !send_sse(
                            tx,
                            &json!({
                                "type": "TEXT_MESSAGE_CONTENT",
                                "messageId": message_id,
                                "delta": delta,
                            }),
                        )
                        .await
                        {
                            return Ok(accumulated);
                        }
                    }
                }
            }
        }
    }

    Ok(accumulated)
}

fn normalize_messages(raw_messages: Option<&Value>) -> Vec<Value> {
    let Some(arr) = raw_messages.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|m| {
            let role = match m.get("role").and_then(|v| v.as_str()).unwrap_or("user") {
                "assistant" => "assistant",
                "system" => "system",
                _ => "user",
            };
            let content = match m.get("content") {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Null) | None => String::new(),
                Some(other) => other.to_string(),
            };
            if content.trim().is_empty() {
                None
            } else {
                Some(json!({ "role": role, "content": content }))
            }
        })
        .collect()
}

/// Unified streaming SSE handler for `POST /api/copilotkit`.
pub(crate) async fn core_copilotkit_stream(
    State(state): State<Arc<GatewayState>>,
    headers: HeaderMap,
    Json(raw_body): Json<Value>,
) -> Response {
    // Support CopilotKit v2 single-endpoint discovery (`method: "info"`).
    if raw_body.get("method").and_then(|v| v.as_str()) == Some("info") {
        return Json(json!({
            "version": state.config.app_version,
            "agents": {
                "default": {
                    "description": "WorkspaceX Core Streaming Agent"
                }
            }
        }))
        .into_response();
    }

    if let Some(error) = state.chat_auth_error(&headers).await {
        return error;
    }
    run_copilot_agent(state, headers, raw_body).await
}

async fn run_copilot_agent(
    state: Arc<GatewayState>,
    headers: HeaderMap,
    raw_body: Value,
) -> Response {
    // Unwrap CopilotKit v2 single-endpoint envelope (`{ method: "agent/run", body: { ... } }`).
    let payload = if raw_body.get("method").and_then(|v| v.as_str()) == Some("agent/run") {
        raw_body.get("body").cloned().unwrap_or(raw_body)
    } else {
        raw_body
    };

    let thread_id = non_empty_trimmed(payload.get("threadId").and_then(|v| v.as_str()))
        .unwrap_or_else(|| format!("local-thr-{}", Uuid::new_v4().simple()));
    let run_id = non_empty_trimmed(payload.get("runId").and_then(|v| v.as_str()))
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let forwarded = payload
        .get("forwardedProps")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();

    let chat_thread_id = non_empty_trimmed(
        forwarded
            .get("chatThreadId")
            .and_then(|v| v.as_str()),
    )
    .unwrap_or_else(|| thread_id.clone());

    let messages = normalize_messages(payload.get("messages"));
    let question = local_chat_threads::question(
        &messages, forwarded.get("localOriginalUserText").and_then(Value::as_str),
    );
    let user_text = question.unwrap_or_default().to_owned();
    // A workshop correlation id is not a personal chat. User-authored text,
    // including a pasted workshop prompt, must never decide persistence.
    let chat_owner_id = crate::local_api_modules::resolve_chat_owner_id(&headers);
    let save_thread = !thread_id.starts_with("aidt-") && !chat_thread_id.starts_with("aidt-");
    let access = state.local_workspace.conn.lock()
        .map_err(|_| AccessError::Unavailable)
        .and_then(|mut conn| {
            if !save_thread {
                if let Some(thread) = local_chat_threads::lookup(&conn, &chat_thread_id, &chat_owner_id)? {
                    thread.writable()?;
                }
                return Ok(None);
            }
            let tx = conn.transaction()?;
            let title = sanitize_fallback_thread_title(&user_text);
            let now = now_iso8601();
            local_chat_threads::open_for_send(&tx, &chat_thread_id, &chat_owner_id, &title, &now)?;
            // The UI forwards a stable client id on retries. Save only the current
            // human turn, before adding any model-only attachment or KG context.
            let client_id = forwarded.get("clientMessageId").and_then(Value::as_str)
                .and_then(|id| Uuid::parse_str(id).ok());
            let reply_to = match (client_id, question) {
                (Some(id), Some(text)) => Some(local_chat_threads::save_question(
                    &tx, &chat_thread_id, &chat_owner_id, id, text, &now,
                )?),
                _ => None,
            };
            tx.commit()?;
            Ok(reply_to)
        });
    let reply_to = match access {
        Ok(id) => id,
        Err(err) => return err.into_response(),
    };
    let (mut llm_messages, mut has_extracted_attachments) =
        attachment_extract::augment_messages_with_attachments(
            &messages,
            &forwarded,
            payload.get("attachments"),
        );

    // R02-03: Also ground from SQLite `local_chat_attachments` (`forwardedProps.attachmentIds` or direct right-panel materials)
    // Loading a thread's grounding also claims the current personal draft.
    if save_thread && !has_extracted_attachments {
        let server_att_ids: Vec<String> = forwarded
            .get("attachmentIds")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        if let Ok(conn) = state.local_workspace.conn.lock() {
            let db_docs = crate::local_api_modules::local_api_attachments::load_thread_attachment_grounding(
                &conn,
                &chat_thread_id,
                &server_att_ids,
            );
            if !db_docs.is_empty() {
                let mut ctx_block = String::from("\n\n【本会话已上传参考资料转录文本】\n");
                for (fname, txt) in &db_docs {
                    let snippet: String = txt.chars().take(6000).collect();
                    ctx_block.push_str(&format!("--- 文件：{fname} ---\n{snippet}\n"));
                }
                if let Some(last_user) = llm_messages
                    .iter_mut()
                    .rev()
                    .find(|m| m.get("role").and_then(|v| v.as_str()) == Some("user"))
                {
                    if let Some(obj) = last_user.as_object_mut() {
                        let prev = obj
                            .get("content")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        obj.insert("content".to_string(), json!(format!("{prev}{ctx_block}")));
                        has_extracted_attachments = true;
                    }
                }
            }
            let (kg_ctx_opt, recalled_items) = crate::local_kg_engine::build_chat_turn_kg_grounding(
                &conn,
                &chat_thread_id,
                &user_text,
            );
            if let Some(kg_ctx) = kg_ctx_opt {
                if let Some(sys_msg) = llm_messages
                    .iter_mut()
                    .find(|m| m.get("role").and_then(|v| v.as_str()) == Some("system"))
                {
                    if let Some(obj) = sys_msg.as_object_mut() {
                        let prev = obj.get("content").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        obj.insert("content".to_string(), json!(format!("{prev}{kg_ctx}")));
                    }
                }
            }
            drop(conn);
            if !recalled_items.is_empty() {
                let _ = state.local_workspace.set_kv(
                    &format!("kg.turn_recall_pending.{chat_thread_id}"),
                    &json!(recalled_items),
                );
            }
        }
    }

    let policy = state.policy.get_policy().await;
    let alt_policy_json = read_alt_policy_file(&state.data_root_dir);
    let alt_byok = alt_policy_json.as_ref().and_then(extract_alt_byok);

    let header_preset = headers
        .get("x-workspacex-model-policy")
        .and_then(|v| v.to_str().ok())
        .and_then(PlanPreset::parse);
    let forwarded_preset = forwarded
        .get("modelRoutingPolicy")
        .and_then(|v| {
            v.as_str()
                .or_else(|| v.get("preset").and_then(|p| p.as_str()))
        })
        .or_else(|| forwarded.get("policyPreset").and_then(|v| v.as_str()))
        .and_then(PlanPreset::parse);
    let alt_file_preset = alt_policy_json
        .as_ref()
        .and_then(|v| v.get("preset").and_then(|p| p.as_str()))
        .and_then(PlanPreset::parse);

    // A forwarded UI snapshot may be empty or stale after a port change or restart.
    let saved_preset = state.policy.path().is_file().then(|| PlanPreset::parse(&policy.preset)).flatten();
    let active_preset = header_preset
        .or(saved_preset)
        .or(forwarded_preset)
        .or_else(|| PlanPreset::parse(&policy.preset))
        .or(alt_file_preset)
        .unwrap_or(PlanPreset::LocalOnly);

    let requested_model = non_empty_trimmed(
        headers
            .get("x-workspacex-selected-model")
            .or_else(|| headers.get("x-workspacex-model"))
            .and_then(|v| v.to_str().ok()),
    )
    .or_else(|| non_empty_trimmed(payload.get("model").and_then(|v| v.as_str())))
    .or_else(|| non_empty_trimmed(forwarded.get("model").and_then(|v| v.as_str())));

    let has_local_attachment = forwarded
        .get("hasLocalAttachment")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let is_sensitive = forwarded
        .get("sensitive")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let privacy_locked = (policy.privacy_lock.lock_local_attachments && has_local_attachment)
        || (policy.privacy_lock.block_cloud_for_sensitive_docs && is_sensitive);

    let route = resolve_route_target(
        &state,
        &headers,
        &policy,
        active_preset,
        alt_byok.as_ref(),
        requested_model.as_deref(),
        privacy_locked,
    )
    .await;

    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(64);
    let state_clone = Arc::clone(&state);
    let payload_clone = payload.clone();

    tokio::spawn(async move {
        let message_id = format!("msg-{}", Uuid::new_v4().simple());
        if save_thread {
            let key = format!("kg.turn_recall_pending.{chat_thread_id}");
            if let Some(pending_recall) = state_clone.local_workspace.get_kv(&key)
                .filter(|items| items.as_array().is_some_and(|a| !a.is_empty()))
            {
                let _ = state_clone.local_workspace.set_kv(
                    &format!("kg.turn_recall.{message_id}"),
                    &pending_recall,
                );
                let _ = state_clone.local_workspace.set_kv(&key, &json!([]));
            }
        }

        if !send_sse(
            &tx,
            &json!({
                "type": "RUN_STARTED",
                "threadId": thread_id,
                "runId": run_id,
            }),
        )
        .await
        {
            return;
        }

        if save_thread {
            let _ = send_sse(
                &tx,
                &json!({
                    "type": "CUSTOM",
                    "name": "chat_thread_id",
                    "value": chat_thread_id,
                }),
            )
            .await;
        }

        let (provider_name, model_name, preset_key, target_label) = match &route {
            StreamRouteTarget::LocalOllama { model, preset } => {
                ("ollama", model.as_str(), preset.display_key(), "local")
            }
            StreamRouteTarget::OpenAiCompatCloud {
                provider,
                model,
                preset,
                ..
            } => (
                provider.as_str(),
                model.as_str(),
                preset.display_key(),
                "cloud",
            ),
            StreamRouteTarget::WorkspaceXCloudAgui {
                provider,
                model,
                preset,
                ..
            } => (
                provider.as_str(),
                model.as_str(),
                preset.display_key(),
                "cloud",
            ),
            StreamRouteTarget::CloudUnavailableNotice {
                provider,
                model,
                preset,
                ..
            } => (
                provider.as_str(),
                model.as_str(),
                preset.display_key(),
                "cloud-unavailable",
            ),
        };

        let _ = send_sse(
            &tx,
            &json!({
                "type": "CUSTOM",
                "name": "model_resolved",
                "value": {
                    "provider": provider_name,
                    "model": model_name,
                    "preset": preset_key,
                    "target": target_label,
                },
            }),
        )
        .await;

        if !send_sse(
            &tx,
            &json!({
                "type": "TEXT_MESSAGE_START",
                "messageId": message_id,
                "role": "assistant",
            }),
        )
        .await
        {
            return;
        }

        let mut cloud_payload = payload_clone;
        if has_extracted_attachments {
            let has_server_att_ids = cloud_payload
                .get("forwardedProps")
                .and_then(|fp| fp.get("attachmentIds"))
                .and_then(|ids| ids.as_array())
                .is_some_and(|arr| !arr.is_empty());
            if !has_server_att_ids {
                if let Some(obj) = cloud_payload.as_object_mut() {
                    obj.insert("messages".to_string(), Value::Array(llm_messages.clone()));
                }
            }
        }

        let accumulated = match route {
            StreamRouteTarget::LocalOllama { model, .. } => {
                match stream_from_ollama(&state_clone, &model, &llm_messages, &message_id, &tx).await {
                    Ok(text) => text,
                    Err(err) => {
                        let _ = send_sse(&tx, &json!({
                            "type": "TEXT_MESSAGE_END",
                            "messageId": message_id,
                        })).await;
                        let _ = send_sse(&tx, &err.into_event()).await;
                        return;
                    }
                }
            }
            StreamRouteTarget::OpenAiCompatCloud {
                base_url,
                api_key,
                model,
                preset,
                ..
            } => {
                match stream_from_openai_compat(
                    &state_clone,
                    &base_url,
                    api_key.as_deref(),
                    &model,
                    &llm_messages,
                    &message_id,
                    &tx,
                )
                .await
                {
                    Ok(text) => text,
                    Err(_) => {
                        // Never silently fall back to local qwen3.5:4b on Plan B/C/D.
                        let notice = if preset == PlanPreset::Custom {
                            PLAN_D_BYOK_NOTICE
                        } else {
                            PLAN_BC_CLOUD_NOTICE
                        };
                        let _ = send_sse(
                            &tx,
                            &json!({
                                "type": "TEXT_MESSAGE_CONTENT",
                                "messageId": message_id,
                                "delta": notice,
                            }),
                        )
                        .await;
                        notice.to_string()
                    }
                }
            }
            StreamRouteTarget::WorkspaceXCloudAgui {
                agui_url,
                bearer,
                ..
            } => {
                match stream_from_workspacex_cloud_agui(
                    &state_clone,
                    &agui_url,
                    bearer.as_deref(),
                    &cloud_payload,
                    &message_id,
                    &tx,
                )
                .await
                {
                    Ok(text) if !text.is_empty() => text,
                    Ok(_) => {
                        let msg = "云端模型已完成调用，但未返回文本内容，请检查附件是否包含可提取的文字层后重试。".to_string();
                        let _ = send_sse(&tx, &json!({ "type": "TEXT_MESSAGE_CONTENT", "messageId": message_id, "delta": &msg })).await;
                        msg
                    }
                    Err(err) => {
                        let msg = if bearer.is_some() {
                            format!("云端模型服务暂时未能完成本次分析（{err}）。请稍后点击重试，或切回套餐 A 使用本地模型。")
                        } else {
                            PLAN_BC_CLOUD_NOTICE.to_string()
                        };
                        let _ = send_sse(&tx, &json!({ "type": "TEXT_MESSAGE_CONTENT", "messageId": message_id, "delta": &msg })).await;
                        msg
                    }
                }
            }
            StreamRouteTarget::CloudUnavailableNotice { message, .. } => {
                let _ = send_sse(
                    &tx,
                    &json!({
                        "type": "TEXT_MESSAGE_CONTENT",
                        "messageId": message_id,
                        "delta": message,
                    }),
                )
                .await;
                message
            }
        };

        let _ = send_sse(
            &tx,
            &json!({
                "type": "TEXT_MESSAGE_END",
                "messageId": message_id,
            }),
        )
        .await;

        if save_thread && persist_assistant_reply_sqlite(
            &state_clone,
            &chat_owner_id,
            &chat_thread_id,
            &run_id,
            &message_id,
            &accumulated,
            reply_to.as_deref(),
        ).is_err() {
            let _ = send_sse(&tx, &json!({
                "type": "RUN_ERROR", "code": "LOCAL_CHAT_SAVE_FAILED",
                "message": "无法保存对话，请刷新后重试。",
            })).await;
            return;
        }

        // R02-10 / R06-02: Automatically distill real completed user/assistant turns into L0 Session KG & L1 Personal Brain
        if save_thread && !tx.is_closed() && !user_text.trim().is_empty() {
            let kg_state = Arc::clone(&state_clone);
            let kg_tid = chat_thread_id.clone();
            let kg_mid = message_id.clone();
            let kg_turn_text = user_text;
            tokio::spawn(async move {
                let _ = crate::local_kg_governor::ingest_text_into_local_kg(
                    &kg_state,
                    "chat_session",
                    &kg_tid,
                    "chat_message",
                    &kg_mid,
                    "",
                    &kg_turn_text,
                    false,
                    false,
                )
                .await;
            });
        }

        let _ = send_sse(
            &tx,
            &json!({
                "type": "RUN_FINISHED",
                "threadId": thread_id,
                "runId": run_id,
            }),
        )
        .await;
    });

    let body_stream = stream::unfold(rx, |mut rx| async move {
        rx.recv().await.map(|item| (item, rx))
    });

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/event-stream; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-cache")
        .header("x-accel-buffering", "no")
        .body(Body::from_stream(body_stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

/// Streaming alias for `POST /_core/models/chat/stream`.
pub(crate) async fn core_models_chat_stream(
    State(state): State<Arc<GatewayState>>,
    headers: HeaderMap,
    Json(mut raw_body): Json<Value>,
) -> Response {
    // The 0.3.47 engine sent both routing presets but no chat or run ids.
    // Support that model-only envelope during a mixed-version desktop update.
    let props = &raw_body["forwardedProps"];
    if raw_body.get("threadId").is_none() && raw_body.get("runId").is_none()
        && props.get("chatThreadId").is_none() && props.get("clientMessageId").is_none()
        && raw_body["model"].is_string()
        && props["modelRoutingPolicy"].is_string() && props["policyPreset"].is_string()
    {
        raw_body["threadId"] = json!(format!("aidt-{}", Uuid::new_v4()));
    }
    // The AIDT sidecar submits one-shot model prompts without an account
    // header. Never let that path select or create a personal thread.
    if !headers.contains_key(header::AUTHORIZATION)
        && raw_body.get("method").is_none()
        && raw_body["threadId"].as_str().is_some_and(|id| id.starts_with("aidt-"))
        && raw_body["model"].is_string()
        && raw_body["forwardedProps"]["modelRoutingPolicy"].is_string()
        && raw_body["forwardedProps"]["policyPreset"].is_string()
        && raw_body["forwardedProps"].get("chatThreadId").is_none()
        && raw_body["forwardedProps"].get("clientMessageId").is_none()
    {
        raw_body["threadId"] = json!(format!("aidt-{}", Uuid::new_v4()));
        return run_copilot_agent(state, headers, raw_body).await;
    }
    core_copilotkit_stream(State(state), headers, Json(raw_body)).await
}

fn clean_generated_title(raw: &str) -> Option<String> {
    let mut filter = ThinkTagFilter::default();
    let mut stripped = filter.push(raw);
    stripped.push_str(&filter.finish());
    let cleaned = stripped
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("")
        .trim_start_matches(|c: char| c == '#' || c == '-' || c == '*' || c.is_whitespace())
        .trim_start_matches("标题：")
        .trim_start_matches("标题:")
        .trim_start_matches("Title:")
        .trim()
        .trim_matches(|c| {
            c == '"' || c == '\'' || c == '「' || c == '」' || c == '《' || c == '》' || c == '`'
        })
        .trim_end_matches(|c| c == '。' || c == '.' || c == '！' || c == '!' || c == '？' || c == '?')
        .trim()
        .to_string();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned.chars().take(48).collect())
    }
}

/// Local-first thread title generation across ALL routing plans (A/B/C/D).
/// Always tries the local Ollama model first; when local inference fails or is unavailable
/// (and not in strict isolated mode), falls back to a configured cloud model (BYOK / DashScope / OpenAI)
/// before finally falling back to a deterministic local heuristic.
pub(crate) async fn core_generate_thread_title(
    State(state): State<Arc<GatewayState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    if let Some(error) = state.chat_auth_error(&headers).await {
        return error;
    }
    let seed_text = non_empty_trimmed(body.get("text").and_then(|v| v.as_str()))
        .or_else(|| non_empty_trimmed(body.get("prompt").and_then(|v| v.as_str())))
        .or_else(|| {
            body.get("messages")
                .and_then(|v| v.as_array())
                .and_then(|arr| {
                    arr.iter()
                        .find(|m| m.get("role").and_then(|r| r.as_str()) == Some("user"))
                        .and_then(|m| m.get("content").and_then(|c| c.as_str()))
                })
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_default();

    let assistant_hint = body
        .get("assistantText")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or_else(|| {
            body.get("messages")
                .and_then(|v| v.as_array())
                .and_then(|arr| {
                    arr.iter()
                        .find(|m| m.get("role").and_then(|r| r.as_str()) == Some("assistant"))
                        .and_then(|m| m.get("content").and_then(|c| c.as_str()))
                })
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });

    if seed_text.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "text, prompt, or messages is required" })),
        )
            .into_response();
    }

    let summary_input = match assistant_hint {
        Some(reply) => format!(
            "用户消息：{}\n助手回复摘要：{}",
            seed_text.chars().take(320).collect::<String>(),
            reply.chars().take(240).collect::<String>()
        ),
        None => seed_text.chars().take(400).collect::<String>(),
    };

    let system_prompt = "请为这段对话生成一个简短精准的标题（中文不超过14个字，英文不超过8个词；不要复述整句原话，不要引号，不要末尾标点，不要任何解释，只输出标题本身）。";

    let policy = state.policy.get_policy().await;
    let alt_policy_json = read_alt_policy_file(&state.data_root_dir);
    let alt_byok = alt_policy_json.as_ref().and_then(extract_alt_byok);
    let local_model = policy
        .slots
        .get("chat.fast")
        .filter(|s| s.target == "local")
        .map(|s| s.model_id.clone())
        .unwrap_or_else(|| RECOMMENDED_LOCAL_MODEL.to_string());

    let mut generated_title: Option<String> = None;
    let mut used_model = local_model.clone();
    let mut provider = "local-heuristic";
    let mut target = "local";

    // 1. Always try local Ollama first.
    if let Ok(ollama_base) = state.resolve_ollama_base_url() {
        let url = format!("{ollama_base}/api/chat");
        let resp = state
            .client
            .post(&url)
            .timeout(Duration::from_secs(12))
            .json(&json!({
                "model": local_model,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": summary_input }
                ],
                "stream": false,
                "think": false,
                "options": { "num_predict": 64 }
            }))
            .send()
            .await;

        if let Ok(r) = resp {
            if r.status().is_success() {
                if let Ok(parsed) = r.json::<Value>().await {
                    let raw = parsed
                        .get("message")
                        .and_then(|m| m.get("content"))
                        .and_then(|c| c.as_str())
                        .unwrap_or("");
                    if let Some(cleaned) = clean_generated_title(raw) {
                        generated_title = Some(cleaned);
                        provider = "ollama";
                        target = "local";
                    }
                }
            }
        }
    }

    // 2. Fallback to cloud model when local model is unavailable (unless isolated mode is active).
    if generated_title.is_none() && !state.config.isolated_mode {
        let mut cloud_candidate: Option<(String, String, String, &'static str)> = None;

        if policy.byok.enabled {
            if let Some(key) = non_empty_trimmed(policy.byok.api_key.as_deref()) {
                let base = non_empty_trimmed(policy.byok.endpoint.as_deref())
                    .unwrap_or_else(|| "https://api.openai.com/v1".to_string());
                let model = non_empty_trimmed(policy.byok.model.as_deref())
                    .unwrap_or_else(|| "gpt-4o-mini".to_string());
                cloud_candidate = Some((base, key, model, "byok"));
            }
        }
        if cloud_candidate.is_none() {
            if let Some(alt) = alt_byok.as_ref().filter(|b| b.enabled) {
                if let Some(key) = non_empty_trimmed(alt.api_key.as_deref()) {
                    let base = non_empty_trimmed(alt.endpoint.as_deref())
                        .unwrap_or_else(|| "https://api.openai.com/v1".to_string());
                    let model = non_empty_trimmed(alt.model.as_deref())
                        .unwrap_or_else(|| "gpt-4o-mini".to_string());
                    cloud_candidate = Some((base, key, model, "byok"));
                }
            }
        }
        if cloud_candidate.is_none() {
            if let Some(key) = std::env::var("DASHSCOPE_API_KEY")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            {
                let base = std::env::var("DASHSCOPE_BASE_URL")
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "https://dashscope.aliyuncs.com/compatible-mode/v1".to_string());
                let model = std::env::var("DASHSCOPE_TITLE_MODEL")
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "qwen-turbo".to_string());
                cloud_candidate = Some((base, key, model, "dashscope"));
            }
        }
        if cloud_candidate.is_none() {
            if let Some(key) = std::env::var("OPENAI_API_KEY")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            {
                let base = std::env::var("OPENAI_BASE_URL")
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "https://api.openai.com/v1".to_string());
                cloud_candidate = Some((base, key, "gpt-4o-mini".to_string(), "openai"));
            }
        }

        if let Some((base_url, api_key, cloud_model, cloud_provider)) = cloud_candidate {
            let chat_url = format_openai_chat_completions_url(&base_url);
            let resp = state
                .client
                .post(&chat_url)
                .bearer_auth(&api_key)
                .timeout(Duration::from_secs(12))
                .json(&json!({
                    "model": cloud_model,
                    "messages": [
                        { "role": "system", "content": system_prompt },
                        { "role": "user", "content": summary_input }
                    ],
                    "stream": false,
                    "temperature": 0.2,
                    "max_tokens": 48
                }))
                .send()
                .await;

            if let Ok(r) = resp {
                if r.status().is_success() {
                    if let Ok(parsed) = r.json::<Value>().await {
                        let raw = parsed
                            .get("choices")
                            .and_then(|c| c.as_array())
                            .and_then(|arr| arr.first())
                            .and_then(|first| first.get("message"))
                            .and_then(|m| m.get("content"))
                            .and_then(|c| c.as_str())
                            .unwrap_or("");
                        if let Some(cleaned) = clean_generated_title(raw) {
                            generated_title = Some(cleaned);
                            used_model = cloud_model;
                            provider = cloud_provider;
                            target = "cloud";
                        }
                    }
                }
            }
        }
    }

    let summarized = generated_title.is_some();
    let final_title = generated_title.unwrap_or_else(|| {
        sanitize_fallback_thread_title(&seed_text)
            .chars()
            .take(32)
            .collect()
    });

    if let Some(thread_id) = non_empty_trimmed(body.get("threadId").and_then(|v| v.as_str())) {
        if let Ok(conn) = state.local_workspace.conn.lock() {
            let _ = conn.execute(
                "UPDATE local_chat_threads SET title = ?1, updated_at = ?2 WHERE thread_id = ?3 AND owner_id = ?4 AND archived = 0",
                params![final_title, now_iso8601(), thread_id, crate::local_api_modules::resolve_chat_owner_id(&headers)],
            );
        }
    }

    Json(json!({
        "ok": true,
        "title": final_title,
        "model": used_model,
        "provider": provider,
        "target": target,
        "summarized": summarized,
    }))
    .into_response()
}

#[cfg(test)]
#[path = "copilot_stream_tests.rs"]
mod tests;
