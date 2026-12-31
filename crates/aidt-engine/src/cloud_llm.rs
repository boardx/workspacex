use axum::http::{HeaderMap, StatusCode};
use reqwest::Client;
use serde_json::{json, Map, Value};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub const CORE_GATEWAY_HEADER: &str = "x-workspacex-core-gateway";
pub const CORE_GATEWAY_EXECUTE_TIMEOUT_SECS: u64 = 240;
const VALID_PRESETS: &[&str] = &["local-only", "hybrid-cn", "hybrid-flagship", "custom"];
const VALID_SLOTS: &[&str] = &[
    "chat.fast", "chat.reasoning", "audio.asr", "embedding", "vision.ocr", "image.generate",
];

tokio::task_local! {
    pub static ACTIVE_CLOUD_LLM: Option<AuthorizedCloudLlmContext>;
}

#[derive(Debug, Clone)]
pub struct AuthorizedCloudLlmContext {
    pub core_gateway_url: String,
    pub preset: String,
    pub slot_id: String,
    pub model_id: String,
    pub provider: String,
    pub explicit_user_cloud_consent: bool,
    pub explicit_privacy_override: bool,
    pub user_id: String,
    pub has_local_attachment: bool,
    // Request-scoped only. This secret never enters JSON, a workshop, or a model prompt.
    managed_authorization: Option<axum::http::HeaderValue>,
    blocked_error: Arc<Mutex<Option<String>>>,
}

impl AuthorizedCloudLlmContext {
    pub fn record_block(&self, err: &str) {
        if let Ok(mut g) = self.blocked_error.lock() {
            if g.is_none() { *g = Some(err.to_string()); }
        }
    }
    pub fn blocked_error(&self) -> Option<String> {
        self.blocked_error.lock().ok().and_then(|g| g.clone())
    }
}

pub fn active_context() -> Option<AuthorizedCloudLlmContext> {
    ACTIVE_CLOUD_LLM.try_with(|c| c.clone()).ok().flatten()
}
pub fn active_block_error() -> Option<String> {
    active_context().and_then(|c| c.blocked_error())
}

pub fn is_known_local_model_id(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    if ["ollama:", "local:", "mlx:", "llama.cpp:", "gguf:", "qwen3.5:", "qwen3-embedding:", "qwen3-asr:", "qwen3-tts:"]
        .iter()
        .any(|p| lower.starts_with(p))
    {
        return true;
    }
    matches!(
        lower.as_str(),
        "qwen3.5:4b" | "qwen3.5:9b" | "qwen3-embedding:0.6b" | "qwen3-asr-0.6b-int8"
            | "pp-ocrv5-mobile" | "u2netp" | "flux2-klein-4b" | "flux-2-klein-4b"
            | "qwen3-tts-0.6b-customvoice" | "qwen3-tts-q5-k" | "depth-anything-v2-small"
            | "sensevoice-small-int8" | "forma-3d-engine" | "minicpm-o-4_5"
    )
}

pub fn validate_loopback_gateway_url(raw: &str) -> Result<String, &'static str> {
    let rest = raw.trim().strip_prefix("http://").ok_or("non_http_or_non_loopback_gateway_url")?;
    let (host, port_str) = if let Some(p) = rest.strip_prefix("127.0.0.1:") {
        ("127.0.0.1", p)
    } else if rest.len() > 10 && rest[..10].eq_ignore_ascii_case("localhost:") {
        ("localhost", &rest[10..])
    } else {
        return Err("non_loopback_gateway_url");
    };
    if port_str.is_empty() || !port_str.bytes().all(|b| b.is_ascii_digit()) {
        return Err("invalid_gateway_port_or_path");
    }
    let port: u16 = port_str.parse().ok().filter(|&p| p > 0).ok_or("invalid_gateway_port")?;
    Ok(format!("http://{host}:{port}"))
}

fn resolve_core_gateway_url(env_gw: Option<&str>, headers: &HeaderMap) -> Result<String, &'static str> {
    let explicit_env = env_gw.map(str::trim).filter(|s| !s.is_empty());
    let raw = if let Some(ev) = explicit_env {
        ev
    } else {
        let mut vals = headers.get_all(CORE_GATEWAY_HEADER).iter();
        let first = vals.next().ok_or("missing_core_gateway_url")?;
        if vals.next().is_some() {
            return Err("ambiguous_core_gateway_header");
        }
        first.to_str().map_err(|_| "invalid_core_gateway_header")?.trim()
    };
    let normalized = validate_loopback_gateway_url(raw)?;
    let port: u16 = normalized
        .rsplit_once(':')
        .and_then(|(_, p)| p.parse::<u16>().ok())
        .ok_or("invalid_gateway_port")?;
    crate::isolation_guard::ensure_isolated_gateway_port_allowed(port, explicit_env.is_some())?;
    Ok(normalized)
}

fn pick_str<'a>(obj: &'a Map<String, Value>, keys: &[&str]) -> Option<&'a str> {
    keys.iter().find_map(|k| obj.get(*k).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()))
}

fn blocked(reason: &str) -> (StatusCode, String) {
    (StatusCode::FORBIDDEN, format!("cloud_execution_blocked: {reason}"))
}

pub fn parse_cloud_context_from_request(
    headers: &HeaderMap,
    body: &Value,
) -> Result<Option<AuthorizedCloudLlmContext>, (StatusCode, String)> {
    let env_gw = std::env::var("AIDT_CORE_GATEWAY_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            std::env::var("WSX_GATEWAY_URL")
                .ok()
                .filter(|s| !s.trim().is_empty())
        });
    parse_cloud_context_with_env(env_gw.as_deref(), headers, body)
}

fn parse_cloud_context_with_env(
    env_gw: Option<&str>,
    headers: &HeaderMap,
    body: &Value,
) -> Result<Option<AuthorizedCloudLlmContext>, (StatusCode, String)> {
    let Some(cloud_val) = body.get("cloud") else { return Ok(None) };
    if cloud_val.is_null() { return Ok(None); }
    let Some(cloud) = cloud_val.as_object() else { return Err(blocked("invalid_cloud_payload")) };
    match cloud.get("enabled") {
        Some(Value::Bool(false)) => return Ok(None),
        None | Some(Value::Bool(true)) => {}
        Some(_) => return Err(blocked("invalid_cloud_enabled_flag")),
    }
    match pick_str(cloud, &["selectionMode", "selection_mode"]) {
        Some("explicit-user") => {}
        Some("silent-fallback") => return Err(blocked("SILENT_FALLBACK_FORBIDDEN")),
        _ => return Err(blocked("EXPLICIT_SELECTION_MODE_REQUIRED")),
    }
    if cloud.get("explicitUserCloudConsent").or_else(|| cloud.get("explicit_user_cloud_consent")).and_then(|v| v.as_bool()) != Some(true) {
        return Err(blocked("EXPLICIT_CONSENT_REQUIRED"));
    }
    if cloud.get("cloudAuthorized") == Some(&Value::Bool(false)) {
        return Err(blocked("CLOUD_AUTH_REQUIRED"));
    }
    let preset = pick_str(cloud, &["preset", "policyPreset"])
        .filter(|p| VALID_PRESETS.contains(p))
        .ok_or_else(|| blocked("INVALID_PRESET"))?;
    let slot_id = match pick_str(cloud, &["slotId", "slot_id"]) {
        None => "chat.reasoning",
        Some(s) if VALID_SLOTS.contains(&s) => s,
        Some(_) => return Err(blocked("INVALID_SLOT_ID")),
    };
    let model_id = pick_str(cloud, &["modelId", "requestedCloudModelId", "cloudModel"])
        .ok_or_else(|| blocked("EXPLICIT_CLOUD_MODEL_REQUIRED"))?;
    if is_known_local_model_id(model_id) {
        return Err(blocked("LOCAL_MODEL_ID_REJECTED_FOR_CLOUD"));
    }

    let binding = cloud
        .get("authorizationBinding")
        .and_then(|v| v.as_object())
        .ok_or_else(|| blocked("AUTHORIZATION_BINDING_REQUIRED"))?;
    let user_id = pick_str(binding, &["userId"]).ok_or_else(|| blocked("AUTHORIZATION_BINDING_USER_REQUIRED"))?;
    if let Some(actor) = pick_str(cloud, &["userId", "actorUserId"]) {
        if actor != user_id {
            return Err(blocked("AUTHORIZATION_BINDING_USER_MISMATCH"));
        }
    }
    if pick_str(binding, &["modelId"]) != Some(model_id) {
        return Err(blocked("AUTHORIZATION_BINDING_MODEL_MISMATCH"));
    }
    let binding_provider = pick_str(binding, &["provider"])
        .ok_or_else(|| blocked("AUTHORIZATION_BINDING_PROVIDER_REQUIRED"))?;
    let provider = match pick_str(cloud, &["provider", "requestedCloudProvider", "cloudProvider"]) {
        Some(p) if p != binding_provider => return Err(blocked("AUTHORIZATION_BINDING_PROVIDER_MISMATCH")),
        Some(p) => p,
        None => binding_provider,
    };
    let core_gateway_url = resolve_core_gateway_url(env_gw, headers).map_err(blocked)?;
    let managed_authorization = if model_id == "workspacex-cloud" {
        // A caller-supplied loopback port must never receive a session credential.
        if env_gw.is_none() || provider != "WorkspaceX" || binding.get("endpoint").is_some() {
            return Err(blocked("MANAGED_GATEWAY_REQUIRED"));
        }
        let mut value = headers.get(axum::http::header::AUTHORIZATION)
            .filter(|v| v.to_str().ok().and_then(|s| s.strip_prefix("Bearer "))
                .is_some_and(|s| !s.trim().is_empty() && s != "guest-local-offline" && !s.starts_with("local-")))
            .cloned().ok_or_else(|| blocked("SIGN_IN_REQUIRED"))?;
        value.set_sensitive(true);
        Some(value)
    } else {
        None
    };
    Ok(Some(AuthorizedCloudLlmContext {
        managed_authorization,
        core_gateway_url, preset: preset.to_string(), slot_id: slot_id.to_string(),
        model_id: model_id.to_string(), provider: provider.to_string(), explicit_user_cloud_consent: true,
        explicit_privacy_override: cloud.get("explicitPrivacyOverride").and_then(|v| v.as_bool()).unwrap_or(false),
        user_id: user_id.to_string(),
        has_local_attachment: cloud.get("hasLocalAttachment").and_then(|v| v.as_bool()).unwrap_or(false),
        blocked_error: Arc::new(Mutex::new(None)),
    }))
}

pub async fn execute_chat_via_core_gateway(ctx: &AuthorizedCloudLlmContext, system: Option<&str>, prompt: &str, json_mode: bool) -> Result<String, String> {
    execute_via_core_gateway(ctx, "text.generate", system, prompt, json_mode, None).await
}

pub async fn execute_vision_via_core_gateway(ctx: &AuthorizedCloudLlmContext, system: Option<&str>, prompt: &str, images: &[String]) -> Result<String, String> {
    execute_via_core_gateway(ctx, "vision.analyze", system, prompt, false, Some(images)).await
}

async fn execute_via_core_gateway(
    ctx: &AuthorizedCloudLlmContext,
    capability: &str,
    system: Option<&str>,
    prompt: &str,
    json_mode: bool,
    images: Option<&[String]>,
) -> Result<String, String> {
    // A block is terminal for this request, including cloned background contexts.
    if let Some(first_error) = ctx.blocked_error() {
        return Err(first_error);
    }
    let mut messages = Vec::with_capacity(2);
    if let Some(sys) = system.map(str::trim).filter(|s| !s.is_empty()) {
        messages.push(json!({ "role": "system", "content": sys }));
    }
    messages.push(json!({ "role": "user", "content": prompt }));
    let mut input = json!({ "system": system.unwrap_or(""), "prompt": prompt, "jsonMode": json_mode, "messages": messages });
    if let Some(imgs) = images {
        input["images"] = json!(imgs);
    }
    let payload = json!({
        "capability": capability,
        "preset": ctx.preset,
        "slotId": ctx.slot_id,
        "executionMode": "cloud-only",
        "selectionMode": "explicit-user",
        "explicitUserCloudConsent": ctx.explicit_user_cloud_consent,
        "cloudAuthorized": true,
        "cloudModel": ctx.model_id,
        "cloudProvider": ctx.provider,
        "actorUserId": ctx.user_id,
        "hasLocalAttachment": ctx.has_local_attachment || (images.is_some() && !ctx.explicit_privacy_override),
        "sensitive": false,
        "input": input,
    });
    let fail = |msg: String| { ctx.record_block(&msg); msg };
    let client = Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(CORE_GATEWAY_EXECUTE_TIMEOUT_SECS))
        .build()
        .map_err(|e| fail(format!("cloud_execution_blocked: client_init_failed: {e}")))?;
    let mut request = client.post(format!("{}/v1/runtime/execute", ctx.core_gateway_url));
    if let Some(auth) = &ctx.managed_authorization {
        request = request.header(reqwest::header::AUTHORIZATION, auth.clone());
    }
    let resp = request.json(&payload)
        .send()
        .await
        .map_err(|e| fail(format!("cloud_execution_blocked: gateway_request_failed: {e}")))?;

    let status = resp.status();
    let body: Value = resp.json().await.unwrap_or_else(|_| json!({}));
    let priv_lock = body.pointer("/provenance/privacyLocked") == Some(&Value::Bool(true));
    let bud_down = body.pointer("/provenance/budgetDowngraded") == Some(&Value::Bool(true));
    let non_cloud = body.pointer("/provenance/actualTarget").and_then(|v| v.as_str()).is_some_and(|t| t == "local" || t == "blocked");
    if !status.is_success() || body.get("ok") == Some(&Value::Bool(false)) || body.get("blocked") == Some(&Value::Bool(true)) || priv_lock || bud_down || non_cloud {
        let fallback_code = if priv_lock { "PRIVACY_LOCK_ACTIVE" } else if bud_down { "BUDGET_EXCEEDED" } else { "RUNTIME_POLICY_BLOCKED" };
        let reason = body.as_object().and_then(|o| pick_str(o, &["errorCode", "reason", "error", "errorMessage", "message"])).unwrap_or(fallback_code);
        return Err(fail(format!("cloud_execution_blocked: status={} reason={reason}", status.as_u16())));
    }
    if ctx.managed_authorization.is_some() &&
        (body.pointer("/provenance/actualTarget").and_then(Value::as_str) != Some("cloud")
        || body.pointer("/provenance/backend").and_then(Value::as_str) != Some("workspacex-agui")
        || body.pointer("/provenance/simulated") != Some(&Value::Bool(false))) {
        return Err(fail("cloud_execution_blocked: CLOUD_RESULT_UNVERIFIED".into()));
    }
    let text = ["/output/text", "/result/text", "/text", "/choices/0/message/content"]
        .iter()
        .find_map(|p| body.pointer(p).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()));
    match text {
        Some(t) => Ok(t.to_string()),
        None => Err(fail("cloud_execution_blocked: empty_cloud_output".to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::HeaderValue, routing::post, Json, Router};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::net::TcpListener;

    fn gw_headers(url: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(CORE_GATEWAY_HEADER, HeaderValue::from_str(url).unwrap());
        h
    }

    fn cloud_req(preset: &str, model: &str, provider: &str) -> Value {
        json!({
            "cloud": {
                "enabled": true, "preset": preset, "slotId": "chat.reasoning", "selectionMode": "explicit-user",
                "modelId": model, "provider": provider, "explicitUserCloudConsent": true,
                "authorizationBinding": { "userId": "u-101", "modelId": model, "provider": provider }
            }
        })
    }

    #[test]
    fn managed_cloud_credentials_are_scoped_to_explicit_selection_and_trusted_gateway() {
        let url = "http://127.0.0.1:39120";
        let managed = cloud_req("hybrid-cn", "workspacex-cloud", "WorkspaceX");
        let mut headers = gw_headers(url);
        assert!(parse_cloud_context_with_env(Some(url), &headers, &managed).is_err());
        headers.insert("authorization", HeaderValue::from_static("Bearer guest-local-offline"));
        assert!(parse_cloud_context_with_env(Some(url), &headers, &managed).is_err());
        headers.insert("authorization", HeaderValue::from_static("Bearer test-session"));
        assert!(parse_cloud_context_with_env(None, &headers, &managed).is_err());
        let ctx = parse_cloud_context_with_env(Some(url), &headers, &managed).unwrap().unwrap();
        assert!(ctx.managed_authorization.as_ref().unwrap().is_sensitive());
        assert!(!format!("{ctx:?}").contains("test-session"));
        let byok = cloud_req("custom", "qwen-max", "Alibaba Cloud");
        assert!(parse_cloud_context_with_env(Some(url), &headers, &byok)
            .unwrap().unwrap().managed_authorization.is_none());
    }

    fn sample_workshop() -> Value {
        json!({
            "title": "无障碍校园导览", "teamName": "先锋组", "members": "陈星、林悦",
            "steps": [
                { "chosen": "视障学生跨楼寻路", "fields": { "目标用户": "视障学生", "具体场景": "课间换楼", "遇到的问题": "电梯标识不清" } },
                { "fields": { "访谈对象": "小周", "一句原话": "每次换楼都要问路", "当时情境": "早八走廊" } },
                { "hmwChoice": "如何帮助视障学生独立找到电梯？", "fields": { "画像名称": "小周", "核心需求": "独立寻路", "核心阻碍": "无触觉锚点", "期望结果": "5分钟到达" } },
                { "fields": { "一句话点子": "触觉震动导览手环", "使用过程": "语音输入教室号" } },
                { "fields": { "原型用途": "验证震动辨识度", "展示图说明": "手环三档震动卡" } },
                { "fields": { "测试目标": "验证寻路准确率", "现场反馈": "方向感清晰", "本轮改进": "增加到达双震确认" } }
            ],
            "report": { "facts": { "2.1": "跨学科分工", "2.2": "访谈与硬件原型" } }
        })
    }

    async fn spawn_ollama_trap() -> (u16, Arc<AtomicUsize>, tokio::task::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let hits = Arc::new(AtomicUsize::new(0));
        let hb = Arc::clone(&hits);
        let task = tokio::spawn(async move { while listener.accept().await.is_ok() { hb.fetch_add(1, Ordering::SeqCst); } });
        (port, hits, task)
    }

    async fn spawn_mock_gateway(status: StatusCode, reply: Value) -> (String, Arc<AtomicUsize>, Arc<Mutex<Vec<Value>>>, tokio::task::JoinHandle<()>) {
        let (hits, captured) = (Arc::new(AtomicUsize::new(0)), Arc::new(Mutex::new(Vec::new())));
        let (hc, cc) = (Arc::clone(&hits), Arc::clone(&captured));
        let app = Router::new().route("/v1/runtime/execute", post(move |Json(req): Json<Value>| {
            let (h, c, rb) = (Arc::clone(&hc), Arc::clone(&cc), reply.clone());
            async move { h.fetch_add(1, Ordering::SeqCst); c.lock().unwrap().push(req); (status, Json(rb)) }
        }));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let task = tokio::spawn(async move { let _ = axum::serve(listener, app).await; });
        (url, hits, captured, task)
    }

    #[tokio::test]
    async fn test_1_preset_a_explicit_consent_dispatches_cloud_and_sets_report_provenance() {
        let md = "# 学生设计思维项目报告\n\n## 一、项目背景\n本项目聚焦视障大学生跨教学楼无障碍寻路体验优化，通过实地共情访谈与低保真触觉手环原型完成闭环验证。\n\n## 二、团队介绍\n先锋组陈星与林悦分工协作完成调研与测试。\n\n## 三、用户与问题\n课间环境嘈杂导致听觉受阻，亟需非视觉触觉方向指引。";
        let (gw_url, gw_hits, captured, gw_task) = spawn_mock_gateway(StatusCode::OK, json!({ "ok": true, "output": { "text": md } })).await;
        let (ollama_port, ollama_hits, trap_task) = spawn_ollama_trap().await;
        let ws = sample_workshop();
        for (mdl, prov) in [("qwen4-max", "dashscope"), ("claude-opus-5-5", "anthropic")] {
            let ctx = parse_cloud_context_with_env(None, &gw_headers(&gw_url), &cloud_req("local-only", mdl, prov)).unwrap().unwrap();
            let out = ACTIVE_CLOUD_LLM.scope(Some(ctx), crate::workflow::generate_report_with_provenance(&ws, "qwen3.5:4b", ollama_port, false)).await;
            assert_eq!(out.source, "cloud-llm");
            assert_eq!(out.model.as_deref(), Some(mdl));
            assert!(out.fallback_reason.is_none() && out.markdown == md);
        }
        assert_eq!(gw_hits.load(Ordering::SeqCst), 2);
        assert_eq!(ollama_hits.load(Ordering::SeqCst), 0);
        let reqs = captured.lock().unwrap();
        assert_eq!((reqs[0]["cloudModel"].as_str(), reqs[1]["cloudModel"].as_str()), (Some("qwen4-max"), Some("claude-opus-5-5")));
        assert_eq!((reqs[0]["executionMode"].as_str(), reqs[0]["selectionMode"].as_str()), (Some("cloud-only"), Some("explicit-user")));
        gw_task.abort();
        trap_task.abort();
    }

    #[tokio::test]
    async fn test_2_presets_b_c_d_explicit_cloud_selection_succeed() {
        let (gw_url, gw_hits, _, gw_task) = spawn_mock_gateway(StatusCode::OK, json!({ "ok": true, "output": { "text": "cloud-step-reply-ok" } })).await;
        let (ollama_port, ollama_hits, trap_task) = spawn_ollama_trap().await;
        for (p, m, pr) in [("hybrid-cn", "qwen4-max", "dashscope"), ("hybrid-flagship", "claude-opus-5-5", "anthropic"), ("custom", "deepseek-v4", "deepseek")] {
            let ctx = parse_cloud_context_with_env(None, &gw_headers(&gw_url), &cloud_req(p, m, pr)).unwrap().unwrap();
            let text = ACTIVE_CLOUD_LLM.scope(Some(ctx), crate::ollama::generate_text("qwen3.5:4b", ollama_port, "sys", "hi", None, 0.2, 64)).await.unwrap();
            assert_eq!(text, "cloud-step-reply-ok");
        }
        assert_eq!((gw_hits.load(Ordering::SeqCst), ollama_hits.load(Ordering::SeqCst)), (3, 0));
        gw_task.abort();
        trap_task.abort();
    }

    #[tokio::test]
    async fn first_step_answers_and_model_extraction_preserve_the_evidence_boundary() {
        let mut ws = json!({"steps":[{"fields":{}, "notes":[], "candidates":null}]});
        let answer = json!({"reply":"你提到学生。","fields":{
            "目标用户":"学生","具体场景":"编造的场景","遇到的问题":"编造的困难"
        }});
        for (message, text, structured) in [
            ("学生", answer.to_string(), true),
            ("用户是什么意思？", "指亲历这件事的人。".to_owned(), false),
            ("在现场如何避免诱导对方？", "可以从上次经历问起。".to_owned(), false),
        ] {
            let (url, hits, captured, task) = spawn_mock_gateway(
                StatusCode::OK, json!({"ok": true, "output": {"text": text}}),
            ).await;
            let ctx = parse_cloud_context_with_env(
                None, &gw_headers(&url), &cloud_req("hybrid-cn", "qwen4-max", "dashscope"),
            ).unwrap().unwrap();
            let reply = ACTIVE_CLOUD_LLM.scope(Some(ctx),
                crate::workflow::process_step_message(&mut ws, 0, message, "", 0),
            ).await.unwrap();
            task.abort();
            assert_eq!(hits.load(Ordering::SeqCst), 1);
            let input = &captured.lock().unwrap()[0]["input"];
            assert!(input["system"].as_str().unwrap().contains("现场引导师"));
            assert!(!input["system"].as_str().unwrap().contains("限时线下白板"));
            if message == "用户是什么意思？" {
                assert!(input["prompt"].as_str().unwrap().contains("亲身经历"));
            }
            assert!(input["prompt"].as_str().unwrap().contains(message));
            assert_eq!(input["jsonMode"], structured);
            assert_eq!(reply["aiPowered"], true);
            if !structured {
                assert_eq!(reply["guideOnly"], true);
                assert!(reply["reply"].as_str().unwrap().contains(&text));
            }
            assert_eq!(ws["steps"][0]["fields"], json!({"目标用户":"学生"}));
            assert_eq!(ws["steps"][0]["candidates"], Value::Null);
        }
    }

    #[tokio::test]
    async fn hmw_cloud_request_excludes_additional_local_scene() {
        let answer = json!({"rewrites": ["How might we plan?", "How might we adapt?", "How might we learn?"]});
        let (url, _, captured, task) = spawn_mock_gateway(
            StatusCode::OK, json!({"ok": true, "output": {"text": answer.to_string()}}),
        ).await;
        let ctx = parse_cloud_context_with_env(
            None, &gw_headers(&url), &cloud_req("hybrid-cn", "qwen4-max", "dashscope"),
        ).unwrap().unwrap();
        let ws = json!({"steps": [{"confirmed":true, "fields":{"具体场景":"local-only-scene"}}, {}, {"fields":{}}]});
        let (options, ai) = ACTIVE_CLOUD_LLM.scope(Some(ctx), crate::workflow::definition::hmw_rewrites(
            &ws, "How might we help?", "", true, "qwen4-max", 0,
        )).await;
        task.abort();
        assert!(ai);
        assert_eq!(json!(options), answer["rewrites"]);
        let request = captured.lock().unwrap()[0].to_string();
        assert!(request.contains("How might we help?"));
        assert!(!request.contains("local-only-scene"));
    }

    #[tokio::test]
    async fn test_3_silent_fallback_missing_consent_or_binding_mismatch_rejected_403() {
        let (gw_url, gw_hits, _, gw_task) = spawn_mock_gateway(StatusCode::OK, json!({"ok": true})).await;
        let hdrs = gw_headers(&gw_url);
        assert!(parse_cloud_context_with_env(None, &hdrs, &json!({})).unwrap().is_none());
        assert!(parse_cloud_context_with_env(None, &hdrs, &json!({"cloud": {"enabled": false}})).unwrap().is_none());
        let mut silent = cloud_req("hybrid-cn", "qwen4-max", "dashscope");
        silent["cloud"]["selectionMode"] = json!("silent-fallback");
        let mut no_consent = cloud_req("hybrid-flagship", "claude-opus-5-5", "anthropic");
        no_consent["cloud"]["explicitUserCloudConsent"] = json!(false);
        let mut mismatch = cloud_req("custom", "qwen4-max", "dashscope");
        mismatch["cloud"]["authorizationBinding"]["modelId"] = json!("gpt-6.3");
        for bad in [silent, no_consent, mismatch] {
            let (st, msg) = parse_cloud_context_with_env(None, &hdrs, &bad).unwrap_err();
            assert!(st == StatusCode::FORBIDDEN && msg.starts_with("cloud_execution_blocked:"));
        }
        assert_eq!(gw_hits.load(Ordering::SeqCst), 0);
        gw_task.abort();
    }

    #[tokio::test]
    async fn test_4_local_model_id_masquerade_rejected_403() {
        let (gw_url, gw_hits, _, gw_task) = spawn_mock_gateway(StatusCode::OK, json!({"ok": true})).await;
        let hdrs = gw_headers(&gw_url);
        for id in ["qwen3.5:4b", "qwen3-tts-0.6b-customvoice", "ollama:qwen3.5:9b", "forma-3d-engine"] {
            let (st, msg) = parse_cloud_context_with_env(None, &hdrs, &cloud_req("hybrid-cn", id, "ollama")).unwrap_err();
            assert!(st == StatusCode::FORBIDDEN && msg.contains("LOCAL_MODEL_ID_REJECTED_FOR_CLOUD"));
        }
        assert_eq!(gw_hits.load(Ordering::SeqCst), 0);
        gw_task.abort();
    }

    #[tokio::test]
    async fn test_5_non_loopback_gateway_header_rejected_403() {
        let (_, gw_hits, _, gw_task) = spawn_mock_gateway(StatusCode::OK, json!({"ok": true})).await;
        let body = cloud_req("hybrid-flagship", "claude-opus-5-5", "anthropic");
        for evil in ["https://evil.example.com", "http://192.168.1.9:4310", "http://u@127.0.0.1:4310", "http://127.0.0.1:4310/p"] {
            let (st, msg) = parse_cloud_context_with_env(None, &gw_headers(evil), &body).unwrap_err();
            assert!(st == StatusCode::FORBIDDEN && msg.starts_with("cloud_execution_blocked:"));
        }
        assert_eq!(gw_hits.load(Ordering::SeqCst), 0);
        gw_task.abort();
    }

    #[tokio::test]
    async fn test_6_runtime_execute_403_privacy_lock_or_budget_exceeded_fails_closed() {
        let (ollama_port, ollama_hits, trap_task) = spawn_ollama_trap().await;
        let ws = sample_workshop();
        for code in ["PRIVACY_LOCK_ACTIVE", "BUDGET_EXCEEDED", "CREDIT_REQUIRED"] {
            let (gw_url, gw_hits, _, gw_task) = spawn_mock_gateway(StatusCode::FORBIDDEN, json!({ "ok": false, "errorCode": code })).await;
            let ctx = parse_cloud_context_with_env(None, &gw_headers(&gw_url), &cloud_req("local-only", "qwen4-max", "dashscope")).unwrap().unwrap();
            let err = ACTIVE_CLOUD_LLM.scope(Some(ctx.clone()), crate::ollama::generate_text("qwen3.5:4b", ollama_port, "s", "p", None, 0.2, 32)).await.unwrap_err();
            assert!(err.starts_with("cloud_execution_blocked:") && err.contains(code));
            ctx.record_block("cloud_execution_blocked: CLOUD_STRUCTURED_ANSWER_INVALID");
            assert_eq!(ctx.blocked_error().as_ref(), Some(&err));
            assert_eq!(execute_vision_via_core_gateway(&ctx, None, "ignored", &[]).await.unwrap_err(), err);
            let out = ACTIVE_CLOUD_LLM.scope(Some(ctx), crate::workflow::generate_report_with_provenance(&ws, "qwen3.5:4b", ollama_port, false)).await;
            assert!(out.source == "blocked-fail-closed" && out.markdown.is_empty());
            assert_eq!(out.fallback_reason.as_ref(), Some(&err));
            assert_eq!(gw_hits.load(Ordering::SeqCst), 1);
            gw_task.abort();
        }
        assert_eq!(ollama_hits.load(Ordering::SeqCst), 0);
        trap_task.abort();
    }

    #[tokio::test]
    async fn managed_discussion_and_top3_keep_photos_but_only_request_text() {
        let answer = json!({
            "fields": { "一句话点子": "语音导航" }, "reply": "已整理",
            "cards": [{"title": "语音导航", "description": "在电梯口播报"}, {"title": "盲文"}, {"title": "振动"}]
        });
        let (url, _, requests, gateway) = spawn_mock_gateway(StatusCode::OK, json!({
            "ok": true, "output": { "text": answer.to_string() },
            "provenance": { "actualTarget": "cloud", "backend": "workspacex-agui", "simulated": false }
        })).await;
        let root = std::env::temp_dir().join(format!("aidt-photos-{}", uuid::Uuid::new_v4()));
        let state = Arc::new(crate::AppState {
            store: crate::store::Store::with_dirs(root.clone(), root.join("data"), root.join("output"), root.join("models")),
            models: crate::models::ModelManager::new(),
            port: 0,
            started_at: std::time::Instant::now(),
        });
        let mut ws = state.store.create_empty_workshop("test", "", "");
        let step = &mut ws["steps"][3];
        step["boardPhotos"] = json!([
            {"id":"photo", "dataUrl":"data:image/png;base64,QQ==", "ocrText":""},
            {"id":"cached", "ocrText":"已识别标注"}
        ]);
        step["top3CombinedPhoto"] = json!({"dataUrl":"data:image/png;base64,Qg=="});
        step["top3Cards"] = json!([{"photoDataUrl":"data:image/png;base64,Qw=="}, {}, {}]);
        state.store.save_workshop(&mut ws).unwrap();
        let id = ws["id"].as_str().unwrap();
        let mut headers = gw_headers(&url);
        headers.insert("authorization", HeaderValue::from_static("Bearer test-session"));
        let cloud = cloud_req("hybrid-cn", "workspacex-cloud", "WorkspaceX");
        for body in [
            json!({"action":"summarize_activity", "asyncJob":true, "transcript":"在电梯口加语音导航",
                   "filterPhotos":true, "roundPhotoIds":["photo","cached"]}),
            json!({"action":"generate_top3_idea_cards", "asyncJob":true, "rawInputs":["语音导航","盲文","振动"]}),
        ] {
            let ctx = parse_cloud_context_with_env(Some(&url), &headers, &cloud).unwrap().unwrap();
            let response = ACTIVE_CLOUD_LLM.scope(Some(ctx), Box::pin(
                crate::api_step_action_inner(state.clone(), id.to_owned(), 3, body),
            )).await;
            let bytes = axum::body::to_bytes(response.into_body(), 65536).await.unwrap();
            let reply: Value = serde_json::from_slice(&bytes).unwrap();
            let job = wait_for_job(reply["jobId"].as_str().unwrap()).await;
            assert_eq!(job["status"], "done", "{job}");
        }
        let saved = state.store.load_workshop(id).unwrap();
        let step = &saved["steps"][3];
        assert_eq!(step["boardPhotos"], ws["steps"][3]["boardPhotos"]);
        assert_eq!(step["activityLogs"][0]["photoIds"], json!(["photo","cached"]));
        assert_eq!(step["fields"]["一句话点子"], "语音导航");
        assert_eq!(step["top3CombinedPhoto"], ws["steps"][3]["top3CombinedPhoto"]);
        assert_eq!(step["top3Cards"][0]["photoDataUrl"], "data:image/png;base64,Qw==");
        assert_eq!(step["top3Cards"][0]["description"], "在电梯口播报");
        let calls = requests.lock().unwrap();
        assert!(calls.iter().all(|req| req["capability"] == "text.generate" && !req.to_string().contains("data:image")));
        let prompt = calls[0]["input"]["prompt"].as_str().unwrap();
        assert!(prompt.contains("已识别标注") && prompt.contains("在电梯口加语音导航"));
        gateway.abort();
        std::fs::remove_dir_all(root).unwrap();
    }

    async fn wait_for_job(job_id: &str) -> Value {
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let job = crate::async_jobs_map().lock().unwrap()[job_id].clone();
                if job["status"] != "running" {
                    crate::async_jobs_map().lock().unwrap().remove(job_id);
                    break job;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.unwrap()
    }

    #[tokio::test]
    async fn blocked_activity_stops_before_backfill_and_preserves_workshop() {
        let (url, hits, requests, gateway) = spawn_mock_gateway(
            StatusCode::PAYMENT_REQUIRED,
            json!({ "ok": false, "errorCode": "CREDIT_REQUIRED" }),
        ).await;
        let root = std::env::temp_dir().join(format!("aidt-blocked-{}", uuid::Uuid::new_v4()));
        let state = Arc::new(crate::AppState {
            store: crate::store::Store::with_dirs(
                root.clone(), root.join("data"), root.join("output"), root.join("models"),
            ),
            models: crate::models::ModelManager::new(),
            port: 0,
            started_at: std::time::Instant::now(),
        });
        let mut ws = state.store.create_empty_workshop("test", "", "");
        ws["steps"][3]["liveTranscript"] = json!("saved recording transcript");
        ws["steps"][3]["boardPhotos"] = json!([{"id":"photo", "dataUrl":"data:image/png;base64,QQ=="}]);
        state.store.save_workshop(&mut ws).unwrap();
        let id = ws["id"].as_str().unwrap();
        let mut headers = gw_headers(&url);
        headers.insert("authorization", HeaderValue::from_static("Bearer test-session"));
        let cloud = cloud_req("hybrid-cn", "workspacex-cloud", "WorkspaceX");
        for (async_job, expected_hits) in [(false, 1), (true, 2)] {
            let ctx = parse_cloud_context_with_env(Some(&url), &headers, &cloud).unwrap().unwrap();
            let body = json!({
                "action": "summarize_activity", "asyncJob": async_job,
                "transcript": "一句话点子：在每个电梯口提供语音导航。"
            });
            let response = ACTIVE_CLOUD_LLM.scope(Some(ctx), Box::pin(
                crate::api_step_action_inner(state.clone(), id.to_owned(), 3, body),
            )).await;
            assert_eq!(response.status(), if async_job { StatusCode::OK } else { StatusCode::FORBIDDEN });
            let bytes = axum::body::to_bytes(response.into_body(), 65536).await.unwrap();
            let reply: Value = serde_json::from_slice(&bytes).unwrap();
            let failure = if async_job {
                let job = wait_for_job(reply["jobId"].as_str().unwrap()).await;
                assert_eq!(job["status"], "error");
                job
            } else {
                reply
            };
            assert_eq!(failure["error"], "cloud_execution_blocked");
            assert!(failure["message"].as_str().unwrap().contains("CREDIT_REQUIRED"));
            assert!(failure.get("result").is_none());
            assert_eq!(hits.load(Ordering::SeqCst), expected_hits);
            assert_eq!(requests.lock().unwrap().last().unwrap()["capability"], "text.generate");
            assert_eq!(state.store.load_workshop(id).unwrap(), ws);
        }
        gateway.abort();
        std::fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn test_7_api_models_route_alias_and_cloud_backchannel_timeout_at_least_240s() {
        assert!(CORE_GATEWAY_EXECUTE_TIMEOUT_SECS >= 240);
        assert_eq!(CORE_GATEWAY_EXECUTE_TIMEOUT_SECS, 240);

        let root_dir = std::env::temp_dir().join(format!(
            "aidt-r18-models-alias-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let store = crate::store::Store::with_dirs(
            root_dir.clone(),
            root_dir.join("data"),
            root_dir.join("output"),
            root_dir.join("models"),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let state = Arc::new(crate::AppState {
            store,
            models: crate::models::ModelManager::new(),
            port,
            started_at: std::time::Instant::now(),
        });
        let app = crate::build_app_router(state);
        let srv_task = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let client = Client::builder().no_proxy().build().unwrap();
        let alias_resp = client
            .get(format!("http://127.0.0.1:{port}/api/models?port=1"))
            .send()
            .await
            .unwrap();
        let catalog_resp = client
            .get(format!("http://127.0.0.1:{port}/api/models/catalog?port=1"))
            .send()
            .await
            .unwrap();

        assert_eq!(alias_resp.status(), StatusCode::OK);
        assert_eq!(catalog_resp.status(), StatusCode::OK);
        let alias_ct = alias_resp
            .headers()
            .get(axum::http::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        assert!(
            alias_ct.contains("application/json"),
            "expected application/json on /api/models, got: {alias_ct}"
        );

        let alias_body: Value = alias_resp.json().await.unwrap();
        let catalog_body: Value = catalog_resp.json().await.unwrap();
        assert_eq!(alias_body.get("ok"), Some(&Value::Bool(true)));
        let alias_models = alias_body
            .get("models")
            .and_then(|v| v.as_array())
            .expect("/api/models response must contain models array");
        assert!(!alias_models.is_empty());
        assert_eq!(alias_body.get("models"), catalog_body.get("models"));
        assert!(alias_body.get("hardware").is_some_and(|v| v.is_object()));

        srv_task.abort();
        let _ = std::fs::remove_dir_all(&root_dir);
    }
}
