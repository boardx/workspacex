//! The caller authorizes a project group, supplies its snapshot, then saves the
//! result with the original revision. Never resolve a group id in the host store.
use crate::{json_err, AppState, AxumPath, Store};
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{cell::Cell, sync::Arc};

// A group may use only its explicitly authorized cloud context, never the
// host's policy as an implicit fallback. Keep failure state local to this task:
// deterministic edits also return aiPowered=false without attempting a model.
tokio::task_local! {
    static MODEL_FAILED: Cell<bool>;
}

pub(crate) fn active() -> bool {
    MODEL_FAILED.try_with(|_| ()).is_ok()
}

pub(crate) fn model_failed() {
    let _ = MODEL_FAILED.try_with(|flag| flag.set(true));
}

fn permitted_port(
    value: Option<&Value>,
    default: u16,
    guard: fn(u16) -> Result<(), String>,
) -> bool {
    let Some(value) = value else { return true };
    let Some(port) = value.as_u64().and_then(|n| u16::try_from(n).ok()) else {
        return false;
    };
    port == default || (crate::isolation_guard::is_isolated_mode() && guard(port).is_ok())
}

fn valid_runtime(workshop: &Value, body: &Map<String, Value>) -> bool {
    use crate::isolation_guard::{
        ensure_isolated_image_port_allowed as image, ensure_isolated_ollama_port_allowed as ollama,
        ensure_isolated_voice_port_allowed as voice,
    };
    permitted_port(workshop.pointer("/engine/port"), 11434, ollama)
        && permitted_port(
            body.get("engine").and_then(|e| e.get("port")),
            11434,
            ollama,
        )
        && permitted_port(body.get("imagePort"), 8090, image)
        && permitted_port(body.get("voicePort"), 8088, voice)
        && workshop.pointer("/engine/endpoint").is_none()
        && !body.contains_key("endpoint")
        && !body
            .get("engine")
            .is_some_and(|e| e.get("endpoint").is_some())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Execution {
    path: String,
    workshop: Value,
    body: Map<String, Value>,
}

#[derive(Serialize)]
struct Outcome {
    workshop: Value,
    result: Map<String, Value>,
}

fn prepare_snapshot(ws: &mut Value) -> bool {
    if !ws["steps"].as_array().is_some_and(|steps| {
        steps.len() == 6
            && steps
                .iter()
                .all(|step| step["fields"].is_object() && step["notes"].is_array())
    }) || !ws["engine"].is_object()
        || !ws["report"].is_object()
        || !ws["artifacts"].is_object()
    {
        return false;
    }
    // Older snapshots may only have the first few cards. Rust actions index
    // into all ten slots. Preserve every existing card, including extensions.
    for key in ["drafts", "saved"] {
        let Some(slots) = ws["artifacts"].get_mut(key).and_then(Value::as_array_mut) else {
            return false;
        };
        if slots.len() < 10 {
            slots.resize(10, Value::Null);
        }
    }
    true
}

// Only POST operations which return JSON and do not require persistent files.
// Never relay a supplied path to the full router, an HTTP client, or the filesystem.
async fn dispatch(
    state: Arc<AppState>,
    id: String,
    path: &str,
    headers: HeaderMap,
    body: Value,
) -> Response {
    let state = State(state);
    match path {
        "report/fact" => crate::api_report_fact(state, AxumPath(id), Json(body)).await,
        "report/generate" => {
            crate::api_report_generate(state, AxumPath(id), headers, Json(body)).await
        }
        "steps/4/generate-image" => {
            crate::api_step4_generate_image(state, AxumPath(id), headers, Json(body)).await
        }
        "steps/4/generate-storyboard-frame" => {
            crate::api_step4_generate_storyboard_frame(state, AxumPath(id), headers, Json(body))
                .await
        }
        "steps/4/generate-ppt-slide" => {
            crate::api_step4_generate_ppt_slide(state, AxumPath(id), headers, Json(body)).await
        }
        "steps/4/forma-options" => {
            crate::api_step4_forma_options(state, AxumPath(id), headers, Json(body)).await
        }
        _ => {
            let Some((step, operation)) = path
                .strip_prefix("steps/")
                .and_then(|tail| tail.split_once('/'))
            else {
                return json_err(StatusCode::BAD_REQUEST, "不支持的小组工作坊路径");
            };
            let [digit @ b'0'..=b'5'] = step.as_bytes() else {
                return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
            };
            let path = AxumPath((id, (digit - b'0') as usize));
            match operation {
                "enter" => {
                    crate::api_step_enter(state, path, headers, body.to_string().into()).await
                }
                "message" => crate::api_step_message(state, path, headers, Json(body)).await,
                "action" => crate::api_step_action(state, path, headers, Json(body)).await,
                "voice-duplex" => {
                    crate::api_step_voice_duplex(state, path, headers, Json(body)).await
                }
                _ => json_err(StatusCode::BAD_REQUEST, "不支持的小组工作坊操作"),
            }
        }
    }
}

pub(crate) async fn execute(
    State(host): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(Execution {
        path,
        mut workshop,
        mut body,
    }): Json<Execution>,
) -> Response {
    let raw_id = workshop["id"].as_str().unwrap_or_default();
    let Ok(id) = Store::validate_exact_workshop_id(raw_id) else {
        return json_err(StatusCode::BAD_REQUEST, "无效的小组工作坊编号");
    };
    let Some(operation) = path.strip_prefix(&format!("/api/workshops/{id}/")) else {
        return json_err(StatusCode::BAD_REQUEST, "小组工作坊路径与编号不匹配");
    };
    if !valid_runtime(&workshop, &body)
        || headers.contains_key(crate::cloud_llm::CORE_GATEWAY_HEADER)
    {
        return json_err(StatusCode::BAD_REQUEST, "无效的小组工作坊模型服务地址");
    }
    if raw_id != id
        || !prepare_snapshot(&mut workshop)
        || ["groupId", "workshopId"]
            .iter()
            .any(|key| body.get(*key).is_some_and(|v| v.as_str() != Some(&id)))
    {
        return json_err(StatusCode::BAD_REQUEST, "小组工作坊快照无效");
    }
    let state = Arc::new(AppState {
        store: host.store.for_snapshot(workshop),
        models: crate::ModelManager::new(),
        port: host.port,
        started_at: host.started_at,
    });
    body.insert("asyncJob".into(), Value::Bool(false));
    let (response, failed) = MODEL_FAILED
        .scope(Cell::new(false), async {
            let response = dispatch(
                state.clone(),
                id.clone(),
                operation,
                headers,
                Value::Object(body),
            )
            .await;
            (response, MODEL_FAILED.with(Cell::get))
        })
        .await;
    if !response.status().is_success() {
        return response;
    }
    let Ok(bytes) = axum::body::to_bytes(response.into_body(), 80 * 1024 * 1024).await else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "小组工作坊响应过大");
    };
    let Ok(mut result) = serde_json::from_slice::<Map<String, Value>>(&bytes) else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "小组工作坊响应无效");
    };
    if (operation == "report/generate"
        && result.get("report").and_then(|r| r["source"].as_str())
            == Some(crate::report_provenance::REPORT_SOURCE_TEMPLATE_FALLBACK))
        || (operation.ends_with("/message")
            && failed
            && result.get("aiPowered") != Some(&Value::Bool(true)))
    {
        return json_err(
            StatusCode::SERVICE_UNAVAILABLE,
            "本地模型未能完成生成，请检查模型设置后重试。",
        );
    }
    // Some actions return only a suggestion, or save without including
    // the workshop in their response. Never send two copies of the media.
    let Some(workshop) = result
        .remove("workshop")
        .or_else(|| state.store.load_workshop(&id))
    else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "小组工作坊快照不可用");
    };
    Json(Outcome { workshop, result }).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;

    struct Fixture {
        host: Arc<AppState>,
        server: tokio::task::JoinHandle<()>,
    }

    impl Fixture {
        async fn start() -> Self {
            let dir =
                std::env::temp_dir().join(format!("aidt-group-test-{}", uuid::Uuid::new_v4()));
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let host = Arc::new(AppState {
                store: Store::with_dirs(
                    dir.clone(),
                    dir.join("workshops"),
                    dir.join("output"),
                    dir.join("models"),
                ),
                models: crate::ModelManager::new(),
                port: listener.local_addr().unwrap().port(),
                started_at: std::time::Instant::now(),
            });
            let app = crate::build_app_router(host.clone());
            let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
            Self { host, server }
        }

        fn workshop(&self) -> Value {
            let mut ws = self
                .host
                .store
                .create_empty_workshop("项目", "测试组", "甲、乙");
            ws["id"] = json!("group-1");
            ws["engine"]["model"] = json!("");
            ws
        }

        async fn post(&self, ws: &Value, path: &str, body: Value) -> (StatusCode, Value) {
            let response = reqwest::Client::builder()
                .no_proxy()
                .build()
                .unwrap()
                .post(format!(
                    "http://127.0.0.1:{}/api/group-workshop/execute",
                    self.host.port
                ))
                .bearer_auth("test-only-credential")
                .json(&json!({"workshop":ws,"path":format!("/api/workshops/{path}"),"body":body}))
                .send()
                .await
                .unwrap();
            let status = response.status();
            let value: Value = response.json().await.unwrap();
            assert!(!value.to_string().contains("test-only-credential"));
            (status, value)
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            self.server.abort();
            let _ = fs::remove_dir_all(&self.host.store.root_dir);
        }
    }

    #[tokio::test]
    async fn simultaneous_operations_do_not_share_data_or_touch_matching_local_id() {
        let app = Fixture::start().await;
        let mut local = app.workshop();
        local["title"] = json!("host");
        app.host.store.save_workshop(&mut local).unwrap();
        let mut one = app.workshop();
        let mut two = app.workshop();
        one["artifacts"]["saved"] = json!(["首张"]);
        one["members"] = json!("甲");
        two["members"] = json!("乙");
        let path = "group-1/steps/0/action";
        let edit = |value: &str| json!({"action":"update_field","key":"目标用户","value":value,"asyncJob":true});
        let (a, b) = tokio::join!(
            app.post(&one, path, edit("A")),
            app.post(&two, path, edit("B"))
        );
        assert_eq!(a.1["workshop"]["artifacts"]["saved"][0], "首张");
        assert_eq!(
            a.1["workshop"]["artifacts"]["saved"]
                .as_array()
                .unwrap()
                .len(),
            10
        );
        for ((status, data), member, user) in [(a, "甲", "A"), (b, "乙", "B")] {
            assert_eq!(status, StatusCode::OK);
            let workshop = &data["workshop"];
            assert_eq!(workshop["id"], "group-1");
            assert_eq!(workshop["title"], "项目");
            assert_eq!(workshop["members"], member);
            assert_eq!(workshop["steps"][0]["fields"]["目标用户"], user);
            assert_eq!(data["result"], json!({}));
        }
        assert_eq!(app.host.store.load_workshop("group-1"), Some(local));
        assert_eq!(fs::read_dir(&app.host.store.output_dir).unwrap().count(), 0);
    }

    #[tokio::test]
    async fn rejects_bad_paths_ids_and_runtime_overrides_before_execution() {
        let app = Fixture::start().await;
        let ws = app.workshop();
        for path in [
            "group-2/steps/0/enter",
            "group-1/../steps/0/enter",
            "group-1/steps/6/enter",
            "group-1/steps/00/enter",
            "group-1/steps/0/generate-image",
            "group-1/steps/4/generate-3d",
            "group-1/report/generate?fast=true",
            "group-1/cover",
            "group-1/steps/0/enter/x",
        ] {
            assert_eq!(
                app.post(&ws, path, json!({})).await.0,
                StatusCode::BAD_REQUEST,
                "{path}"
            );
        }
        let enter = "group-1/steps/0/enter";
        for body in [
            json!({"groupId":"other"}),
            json!({"workshopId":"other"}),
            json!({"voicePort":1234}),
            json!({"engine":{"port":65537}}),
            json!({"imagePort":1234}),
        ] {
            assert_eq!(app.post(&ws, enter, body).await.0, StatusCode::BAD_REQUEST);
        }
        let mut malformed = ws;
        malformed["engine"]["port"] = json!(1234);
        assert_eq!(
            app.post(&malformed, enter, json!({})).await.0,
            StatusCode::BAD_REQUEST
        );
        malformed["engine"]["port"] = json!(11434);
        malformed["steps"] = json!([]);
        assert_eq!(
            app.post(&malformed, enter, json!({})).await.0,
            StatusCode::BAD_REQUEST
        );
    }

    #[tokio::test]
    async fn runs_synchronously_and_preserves_business_and_consent_errors() {
        let app = Fixture::start().await;
        let ws = app.workshop();
        let (status, data) = app
            .post(
                &ws,
                "group-1/steps/4/generate-storyboard-frame",
                json!({"frameIndex":12,"asyncJob":true}),
            )
            .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert!(data["error"].as_str().unwrap().contains("分镜序号"));
        let (status, data) = app
            .post(&ws, "group-1/steps/0/action", json!({"action":"unknown"}))
            .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert!(data["error"].as_str().unwrap().contains("unknown"));
        let (status, data) = app
            .post(
                &ws,
                "group-1/steps/0/message",
                json!({"message":"输入","cloud":{"enabled":true}}),
            )
            .await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        assert_eq!(data["error"], "cloud_execution_blocked");
        assert!(data.get("workshop").is_none());
    }

    #[tokio::test]
    async fn local_prompt_failure_is_recorded_before_structured_parsing() {
        MODEL_FAILED
            .scope(Cell::new(false), async {
                let result = crate::ollama::generate_json_with_local_prompt(
                    "workspacex-cloud",
                    11434,
                    "system",
                    "prompt",
                    Some("组内场景"),
                    json!({"type":"object"}),
                    0.0,
                    32,
                )
                .await;
                assert!(result.is_err());
                assert!(MODEL_FAILED.with(Cell::get));
            })
            .await;
    }

    #[tokio::test]
    async fn local_message_cannot_use_the_cloud_placeholder_as_a_model() {
        let app = Fixture::start().await;
        let mut ws = app.workshop();
        ws["engine"]["model"] = json!("workspacex-cloud");
        let (status, body) = app
            .post(
                &ws,
                "group-1/steps/0/message",
                json!({"message":"我们想了解食堂同学的排队体验。"}),
            )
            .await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert!(body.get("workshop").is_none());
        assert!(app.host.store.list_workshops().is_empty());
    }

    #[tokio::test]
    async fn step_one_chat_and_candidate_feedback_share_the_same_saved_brief() {
        let app = Fixture::start().await;
        let mut ws = app.workshop();
        ws["steps"][0]["fields"] =
            json!({"目标用户":"你哈后", "具体场景":"未来的教学", "遇到的问题":"如何更好的做贝壳"});
        ws["steps"][0]["candidates"] = json!(["旧命题一", "旧命题二", "旧命题三"]);
        let (status, chat) = app
            .post(
                &ws,
                "group-1/steps/0/message",
                json!({"message":"不是“你哈后”，用户是老师"}),
            )
            .await;
        assert_eq!(status, StatusCode::OK);
        assert_ne!(chat["result"]["guideOnly"], true);
        let (status, iteration) = app
            .post(
                &chat["workshop"],
                "group-1/steps/0/action",
                json!({"action":"regenerate_candidates","feedback":"不是贝壳，是备课"}),
            )
            .await;
        assert_eq!(status, StatusCode::OK);
        let step = &iteration["workshop"]["steps"][0];
        assert_eq!(
            step["fields"],
            json!({"目标用户":"老师","具体场景":"未来的教学","遇到的问题":"备课"})
        );
        assert_eq!(step["notes"].as_array().unwrap().len(), 2);
        assert_eq!(step["candidates"].as_array().unwrap().len(), 3);
        assert!(!step["candidates"].to_string().contains("贝壳"));
    }

    #[tokio::test]
    async fn distinguishes_requested_template_from_unavailable_model() {
        let app = Fixture::start().await;
        let ws = app.workshop();
        let path = "group-1/report/generate";
        let (status, body) = app.post(&ws, path, json!({"fastMode":true})).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["result"]["aiPowered"], false);
        assert_eq!(body["workshop"]["report"]["source"], "template-fast");
        let (status, body) = app.post(&ws, path, json!({"fastMode":false})).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert!(body.get("workshop").is_none());
        assert!(app.host.store.list_workshops().is_empty());
    }
}
