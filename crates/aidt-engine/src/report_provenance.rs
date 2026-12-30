use axum::{http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const REPORT_SOURCE_LOCAL_LLM: &str = "local-llm";
#[allow(dead_code)]
pub const REPORT_SOURCE_CLOUD_LLM: &str = "cloud-llm";
pub const REPORT_SOURCE_TEMPLATE_FAST: &str = "template-fast";
pub const REPORT_SOURCE_TEMPLATE_FALLBACK: &str = "template-fallback";

#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ReportSource {
    #[serde(rename = "local-llm")]
    LocalLlm,
    #[serde(rename = "cloud-llm")]
    CloudLlm,
    #[serde(rename = "template-fast")]
    TemplateFast,
    #[serde(rename = "template-fallback")]
    TemplateFallback,
}

#[allow(dead_code)]
impl ReportSource {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::LocalLlm => REPORT_SOURCE_LOCAL_LLM,
            Self::CloudLlm => REPORT_SOURCE_CLOUD_LLM,
            Self::TemplateFast => REPORT_SOURCE_TEMPLATE_FAST,
            Self::TemplateFallback => REPORT_SOURCE_TEMPLATE_FALLBACK,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReportGenerationOutcome {
    pub markdown: String,
    pub source: String,
    pub model: Option<String>,
    pub fallback_reason: Option<String>,
    pub generated_at: String,
}

impl ReportGenerationOutcome {
    pub fn is_ai_powered(&self) -> bool {
        self.source == REPORT_SOURCE_LOCAL_LLM || self.source == REPORT_SOURCE_CLOUD_LLM
    }
}

pub fn validate_llm_report_markdown(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("llm_response_empty");
    }
    let has_heading = trimmed.lines().any(|line| {
        let l = line.trim_start();
        let hashes = l.chars().take_while(|&c| c == '#').count();
        (1..=6).contains(&hashes) && l[hashes..].starts_with(char::is_whitespace)
    });
    if trimmed.chars().count() < 120 || !has_heading {
        return Err("llm_response_malformed");
    }
    Ok(trimmed.to_string())
}

pub fn sanitize_fallback_reason(raw_err: &str) -> String {
    let collapsed = raw_err.split_whitespace().collect::<Vec<_>>().join(" ");
    let truncated: String = collapsed.chars().take(160).collect();
    if truncated.is_empty() {
        "llm_unavailable".to_string()
    } else if truncated.starts_with("llm_") {
        truncated
    } else {
        format!("llm_unavailable: {truncated}")
    }
}

pub fn apply_outcome_to_workshop_report(ws: &mut Value, outcome: &ReportGenerationOutcome) {
    if !ws.get("report").is_some_and(|v| v.is_object()) {
        ws["report"] = json!({ "facts": {} });
    }
    let report = &mut ws["report"];
    report["markdown"] = json!(outcome.markdown);
    report["confirmed"] = json!(false);
    report["archived"] = json!(false);
    report["needsReview"] = json!(false);
    report["userEdited"] = json!(false);
    report["source"] = json!(outcome.source);
    report["model"] = outcome.model.as_ref().map(|m| json!(m)).unwrap_or(Value::Null);
    report["fallbackReason"] = outcome.fallback_reason.as_ref().map(|r| json!(r)).unwrap_or(Value::Null);
    report["generatedAt"] = json!(outcome.generated_at);
    report["confirmedAt"] = Value::Null;
}

pub fn reopen_after_test_edit(ws: &mut Value) {
    if ws["report"]["confirmed"] == true || ws["report"]["markdown"].as_str().is_some_and(|v| !v.trim().is_empty()) {
        ws["report"]["confirmed"] = json!(false);
        ws["report"]["confirmedAt"] = Value::Null;
        ws["report"]["archived"] = json!(false);
        ws["report"]["needsReview"] = json!(true);
    }
}

pub fn apply_iteration_edit(ws: &mut Value, card_idx: usize, body: &Value) -> bool {
    if card_idx != 9 || body["html"].as_str().unwrap_or("").is_empty() {
        return false;
    }
    let Some(decision) = body["improvements"].as_str().map(str::trim) else { return false; };
    let fields = &mut ws["steps"][5]["fields"];
    let changed = fields["本轮改进"].as_str() != Some(decision);
    fields["本轮改进"] = json!(decision);
    fields["优先改进项"] = json!(decision);
    changed
}

pub fn testing_card_changed(ws: &Value, card_idx: usize, body: &Value) -> bool {
    if !crate::workflow::STEP_ARTIFACT_INDEXES[5].contains(&card_idx) {
        return false;
    }
    let previous = ws["artifacts"]["saved"][card_idx].as_str()
        .or_else(|| ws["artifacts"]["drafts"][card_idx].as_str());
    body["html"].as_str().is_some_and(|html| !html.is_empty() && previous != Some(html))
        || body["canvasMarkdown"].as_str().is_some_and(|md| {
            ws["artifacts"]["canvasMarkdown"][card_idx.to_string()].as_str() != Some(md)
        })
}

/// Snapshot only source material for the testing chapter. Progress flags and
/// the derived summary of a populated feedback grid can change on a replay.
pub fn capture_test_evidence(ws: &Value, idx: usize) -> impl FnOnce(&mut Value) {
    fn snapshot(ws: &Value) -> Value {
        let step = &ws["steps"][5];
        let field = |key: &str| step["fields"][key].as_str().unwrap_or("").trim();
        let grid = ["positive", "negative", "question", "newIdea"]
            .map(|key| step["feedbackGrid"][key].as_str().unwrap_or("").trim());
        let observations = if grid.iter().any(|v| !v.is_empty()) {
            ""
        } else if !field("现场反馈").is_empty() {
            field("现场反馈")
        } else {
            field("测试发现")
        };
        let improvements = if field("本轮改进").is_empty() { field("优先改进项") } else { field("本轮改进") };
        let photos: Vec<_> = step["boardPhotos"].as_array().into_iter().flatten().map(|p| &p["id"]).collect();
        json!([field("测试目标"), improvements, grid, observations, photos, field("测试计时"), field("迭代分工")])
    }
    let has_report = idx == 5 && ws["report"]["markdown"].as_str().is_some_and(|v| !v.trim().is_empty());
    let before = has_report.then(|| snapshot(ws));
    move |ws| {
        if before.is_some_and(|previous| previous != snapshot(ws)) {
            reopen_after_test_edit(ws);
        }
    }
}

pub fn apply_report_edit(report: &mut Value, body: &Value) {
    if let Some(md) = body["markdown"].as_str() {
        if report["markdown"].as_str() != Some(md) {
            report["markdown"] = json!(md);
            report["userEdited"] = json!(true);
            report["confirmed"] = json!(false);
            report["archived"] = json!(false);
            report["needsReview"] = json!(false);
        }
    }
    let previously_confirmed = report["confirmed"].as_bool().unwrap_or(false);
    // Old snapshots recorded a single combined confirm-and-archive operation.
    let previously_archived = previously_confirmed && report["archived"].as_bool().unwrap_or(true);
    let confirmed = body["confirmed"].as_bool().unwrap_or(previously_confirmed)
        && report["markdown"].as_str().is_some_and(|md| !md.trim().is_empty());
    report["confirmed"] = json!(confirmed);
    report["archived"] = json!(confirmed && body["archived"].as_bool().unwrap_or(previously_archived));
    if confirmed {
        report["needsReview"] = json!(false);
        if !previously_confirmed {
            report["confirmedAt"] = json!(chrono::Utc::now().to_rfc3339());
        }
    } else {
        report["confirmedAt"] = Value::Null;
    }
}

pub fn save_workshop_checked(
    store: &crate::store::Store,
    ws: &Value,
) -> Result<(), (StatusCode, Json<Value>)> {
    let mut snapshot = ws.clone();
    store.save_workshop(&mut snapshot).map(|_| ()).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "ok": false,
                "error": "workshop_save_failed",
                "message": format!("保存工作坊数据失败: {}", e),
            })),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Store;
    use crate::workflow::generate_report_with_provenance;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::{atomic::{AtomicUsize, Ordering}, Arc};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use uuid::Uuid;

    fn make_temp_store() -> (Store, PathBuf) {
        let base = std::env::temp_dir().join(format!("aidt-prov-{}", Uuid::new_v4().simple()));
        let store = Store::with_dirs(base.clone(), base.join("workshops"), base.join("output"), base.join("models"));
        (store, base)
    }

    fn seed_ready_workshop(store: &Store) -> (Value, String) {
        let mut ws = store.create_empty_workshop("无障碍校园导览", "第一组", "陈星、林悦");
        let id = ws["id"].as_str().unwrap().to_string();
        ws["steps"][0]["chosen"] = json!("视障学生跨教学楼无障碍寻路");
        ws["steps"][0]["fields"] = json!({ "目标用户": "视障大学生", "具体场景": "课间换教室", "遇到的问题": "电梯标识不清" });
        ws["steps"][1]["fields"] = json!({ "访谈对象": "视障学生小周", "一句原话": "每次换楼都要问路", "当时情境": "早八课间走廊" });
        ws["steps"][2]["hmwChoice"] = json!("我们如何帮助视障学生在课间快速独立找到无障碍电梯？");
        ws["steps"][2]["fields"] = json!({ "画像名称": "小周", "核心需求": "独立寻路", "核心阻碍": "无非视觉锚点", "期望结果": "5分钟到达" });
        ws["steps"][3]["fields"] = json!({ "一句话点子": "蓝牙信标触觉震动导航手环", "使用过程": "语音输教室号并按节奏震动转弯" });
        ws["steps"][4]["fields"] = json!({ "原型用途": "验证转弯震动辨识度", "展示图说明": "手环佩戴与三档震动编码卡" });
        ws["steps"][5]["fields"] = json!({ "测试目标": "验证转弯准确率", "现场反馈": "希望到达有长震确认", "本轮改进": "增加双脉冲确认震动" });
        ws["report"]["facts"] = json!({
            "4.6": "现场走查",
            "5.2": "三档方向震动辨识度高，有效缩短了寻路犹豫时间。"
        });
        store.save_workshop(&mut ws).unwrap();
        (ws, id)
    }

    async fn spawn_mock_ollama(status_line: &'static str, body: String) -> (u16, Arc<AtomicUsize>, tokio::task::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_bg = Arc::clone(&hits);
        let handle = tokio::spawn(async move {
            if let Ok((mut stream, _)) = listener.accept().await {
                hits_bg.fetch_add(1, Ordering::SeqCst);
                let (mut buf, mut tmp, mut header_end, mut content_len) = (Vec::with_capacity(4096), [0u8; 2048], None, 0usize);
                while let Ok(n) = stream.read(&mut tmp).await {
                    if n == 0 { break; }
                    buf.extend_from_slice(&tmp[..n]);
                    if header_end.is_none() {
                        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                            let end = pos + 4;
                            header_end = Some(end);
                            for line in String::from_utf8_lossy(&buf[..end]).lines() {
                                if let Some((k, v)) = line.split_once(':') {
                                    if k.trim().eq_ignore_ascii_case("content-length") {
                                        content_len = v.trim().parse().unwrap_or(0);
                                    }
                                }
                            }
                        }
                    }
                    if header_end.is_some_and(|end| buf.len() >= end + content_len) { break; }
                }
                let resp = format!(
                    "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes()).await;
                let _ = stream.shutdown().await;
            }
        });
        (port, hits, handle)
    }

    async fn report_with_mock(
        ws: &Value,
        port: u16,
        handle: tokio::task::JoinHandle<()>,
    ) -> ReportGenerationOutcome {
        tokio::time::timeout(std::time::Duration::from_secs(10), async {
            let outcome = generate_report_with_provenance(ws, "qwen3.5:4b", port, false).await;
            handle.await.expect("mock Ollama task panicked");
            outcome
        })
        .await
        .unwrap_or_else(|_| panic!("report or mock Ollama on port {port} timed out"))
    }

    #[test]
    fn test_evidence_changes_reopen_the_report_without_discarding_markdown() {
        let (store, base) = make_temp_store();
        let (mut ws, id) = seed_ready_workshop(&store);
        ws["report"] = json!({"markdown": "# 原文", "confirmed": true, "facts": {}});
        ws["steps"][5]["confirmed"] = json!(false);
        ws["steps"][5]["feedbackGrid"] = json!({"negative":"看不清方向"});
        let replay = capture_test_evidence(&ws, 5);
        ws["steps"][5]["fields"]["现场反馈"] = json!("痛点卡点：看不清方向");
        replay(&mut ws);
        assert_eq!(ws["report"]["confirmed"], true);
        assert!(ws["report"].get("archived").is_none());
        for (path, new_value) in [
            ("/steps/5/fields/测试目标", "测试方向提示"),
            ("/steps/5/feedbackGrid/negative", "提示不够明显"),
            ("/steps/5/fields/本轮改进", "增加对比度"),
        ] {
            let check = capture_test_evidence(&ws, 5);
            *ws.pointer_mut(path).unwrap() = json!(new_value);
            check(&mut ws);
            save_workshop_checked(&store, &ws).unwrap();
            ws = store.get_workshop(&id).unwrap();
            assert_eq!(ws["report"]["confirmed"], false);
            assert_eq!(ws["report"]["archived"], false);
            assert_eq!(ws["report"]["needsReview"], true);
            assert_eq!(ws["report"]["markdown"], "# 原文");
            apply_report_edit(&mut ws["report"], &json!({"confirmed": true, "archived": true}));
            assert_eq!(ws["report"]["needsReview"], false);
        }
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn testing_card_edits_and_goal_changes_reopen_only_changed_reports() {
        use axum::extract::{Path as AxumPath, State};
        let (store, base) = make_temp_store();
        let (mut ws, id) = seed_ready_workshop(&store);
        ws["report"] = json!({"markdown": "# 原文", "confirmed": true, "archived": true});
        ws["steps"][5]["confirmed"] = json!(true);
        ws["artifacts"]["saved"][9] = json!("<article>原卡</article>");
        save_workshop_checked(&store, &ws).unwrap();
        let state = Arc::new(crate::AppState {
            store, models: crate::models::ModelManager::new(), port: 3456, started_at: std::time::Instant::now(),
        });
        for (html, changed) in [("<article>原卡</article>", false), ("<article>新卡</article>", true)] {
            let mut body = json!({"html": html});
            if changed { body["improvements"] = json!("新增语音确认"); }
            let result = crate::api_put_artifact(
                State(state.clone()), AxumPath((id.clone(), 9)), Json(body),
            ).await;
            assert_eq!(result.status(), StatusCode::OK);
            ws = state.store.get_workshop(&id).unwrap();
            assert_eq!(ws["steps"][5]["confirmed"], !changed);
            assert_eq!(ws["report"]["confirmed"], !changed);
            assert_eq!(ws["report"]["archived"], !changed);
        }
        assert_eq!(ws["steps"][5]["fields"]["本轮改进"], "新增语音确认");
        assert_eq!(ws["steps"][5]["fields"]["优先改进项"], "新增语音确认");
        apply_report_edit(&mut ws["report"], &json!({"confirmed": true, "archived": true}));
        save_workshop_checked(&state.store, &ws).unwrap();
        let result = crate::api_step_action_inner(state.clone(), id.clone(), 5, json!({
            "action": "update_field", "key": "测试目标", "value": "新的测试目标",
        })).await;
        assert_eq!(result.status(), StatusCode::OK);
        ws = state.store.get_workshop(&id).unwrap();
        assert_eq!(ws["report"]["confirmed"], false);
        assert_eq!(ws["report"]["archived"], false);
        assert_eq!(ws["report"]["needsReview"], true);
        assert_eq!(ws["report"]["markdown"], "# 原文");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn report_confirmation_and_optional_archive_survive_reload() {
        let (store, base) = make_temp_store();
        let (mut ws, id) = seed_ready_workshop(&store);
        let report = &mut ws["report"];
        *report = json!({"facts": {}, "markdown": "# 旧报告", "confirmed": true});
        apply_report_edit(report, &json!({"markdown": "# 旧报告"}));
        assert_eq!(report["archived"], true);
        apply_report_edit(report, &json!({"markdown": "# 修改后"}));
        assert_eq!(report["confirmed"], false);
        assert_eq!(report["archived"], false);
        apply_report_edit(report, &json!({"confirmed": true}));
        save_workshop_checked(&store, &ws).unwrap();
        let mut loaded = store.get_workshop(&id).unwrap();
        assert_eq!(loaded["report"]["confirmed"], true);
        assert_eq!(loaded["report"]["archived"], false);
        let stamp = loaded["report"]["confirmedAt"].as_str().unwrap().to_owned();
        assert!(chrono::DateTime::parse_from_rfc3339(&stamp).is_ok());
        apply_report_edit(&mut loaded["report"], &json!({"archived": true}));
        save_workshop_checked(&store, &loaded).unwrap();
        let mut restored = store.get_workshop(&id).unwrap();
        assert_eq!(restored["report"]["archived"], true);
        assert_eq!(restored["report"]["confirmedAt"], stamp);
        apply_report_edit(&mut restored["report"], &json!({"confirmed": false}));
        assert!(restored["report"]["confirmedAt"].is_null());
        assert_eq!(restored["report"]["markdown"], "# 修改后");
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn test_1_local_llm_valid_markdown_provenance_and_persistence() {
        let (store, base) = make_temp_store();
        let (mut ws, id) = seed_ready_workshop(&store);
        let expected_md = "# 学生设计思维项目报告\n\n\
            ## 一、项目背景\n本项目聚焦视障大学生在课间跨教学楼换教室时的无障碍寻路体验优化，基于实地观察展开共创。\n\n\
            ## 二、团队介绍\n第一组由陈星与林悦跨学科协作，分别负责用户共情访谈与交互硬件低保真原型测试。\n\n\
            ## 三、用户与问题\n访谈对象小周反映课间走廊嘈杂，难以仅靠听觉定位无障碍电梯入口，核心需求是独立安全抵达。\n\n\
            ## 四、项目过程\n小组依次完成问题界定、两栏访谈、用户画像与 HMW 收敛，选定蓝牙信标触觉导航手环并制作样机。\n\n\
            ## 五、成果与影响\n现场走查表明三档方向震动辨识度高，有效缩短了寻路犹豫时间。\n\n\
            ## 六、团队反思\n后续将根据反馈补充到达电梯口的双脉冲确认震动，并扩大不同楼宇复测样本。";
        let (port, hits, handle) = spawn_mock_ollama("200 OK", json!({ "message": { "content": expected_md } }).to_string()).await;

        let outcome = report_with_mock(&ws, port, handle).await;
        assert_eq!(hits.load(Ordering::SeqCst), 1);
        assert_eq!(outcome.source, REPORT_SOURCE_LOCAL_LLM);
        assert_eq!(outcome.model.as_deref(), Some("qwen3.5:4b"));
        assert!(outcome.fallback_reason.is_none());
        assert_eq!(outcome.markdown, expected_md);

        apply_outcome_to_workshop_report(&mut ws, &outcome);
        save_workshop_checked(&store, &ws).expect("checked save must succeed");

        let loaded = store.get_workshop(&id).expect("persisted workshop must load");
        assert_eq!(loaded["report"]["source"], "local-llm");
        assert_eq!(loaded["report"]["markdown"], expected_md);
        assert_eq!(loaded["report"]["model"], "qwen3.5:4b");
        assert!(loaded["report"]["fallbackReason"].is_null());
        assert_eq!(loaded["report"]["userEdited"], false);
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn test_2_ollama_http_500_and_closed_port_fallback_provenance() {
        let (store, base) = make_temp_store();
        let (mut ws, id) = seed_ready_workshop(&store);

        let (port_500, hits, handle) = spawn_mock_ollama("500 Internal Server Error", r#"{"error":"runner error"}"#.into()).await;
        let outcome_500 = report_with_mock(&ws, port_500, handle).await;
        assert_eq!(hits.load(Ordering::SeqCst), 1);
        assert_eq!(outcome_500.source, REPORT_SOURCE_TEMPLATE_FALLBACK);
        assert_eq!(outcome_500.model.as_deref(), Some("qwen3.5:4b"));
        let reason_500 = outcome_500.fallback_reason.as_deref().expect("fallback reason required");
        assert!(reason_500.starts_with("llm_"), "unexpected reason: {reason_500}");
        assert!(outcome_500.markdown.contains("# 学生设计思维项目报告"));

        apply_outcome_to_workshop_report(&mut ws, &outcome_500);
        save_workshop_checked(&store, &ws).expect("fallback report must persist");
        let loaded = store.get_workshop(&id).expect("persisted workshop must load");
        assert_eq!(loaded["report"]["source"], "template-fallback");
        assert!(loaded["report"]["fallbackReason"].as_str().unwrap().starts_with("llm_"));
        assert_eq!(loaded["report"]["markdown"], outcome_500.markdown);

        let sock = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = sock.local_addr().unwrap().port();
        drop(sock);
        let outcome_closed = generate_report_with_provenance(&ws, "qwen3.5:4b", closed_port, false).await;
        assert_eq!(outcome_closed.source, REPORT_SOURCE_TEMPLATE_FALLBACK);
        assert!(outcome_closed.fallback_reason.as_deref().unwrap().starts_with("llm_"));
        assert!(!outcome_closed.markdown.trim().is_empty());
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn test_3_malformed_tiny_llm_response_rejected_into_template_fallback() {
        assert_eq!(validate_llm_report_markdown("   \n\t "), Err("llm_response_empty"));
        assert_eq!(validate_llm_report_markdown("ok"), Err("llm_response_malformed"));

        let (store, base) = make_temp_store();
        let (ws, _) = seed_ready_workshop(&store);
        let (port, hits, handle) = spawn_mock_ollama("200 OK", json!({ "message": { "content": "ok" } }).to_string()).await;

        let outcome = report_with_mock(&ws, port, handle).await;
        assert_eq!(hits.load(Ordering::SeqCst), 1);
        assert_eq!(outcome.source, REPORT_SOURCE_TEMPLATE_FALLBACK);
        assert_eq!(outcome.fallback_reason.as_deref(), Some("llm_response_malformed"));
        assert!(outcome.markdown.contains("# 学生设计思维项目报告"));
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn test_4_fast_mode_skips_network_and_marks_template_fast() {
        let (store, base) = make_temp_store();
        let (mut ws, id) = seed_ready_workshop(&store);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_bg = Arc::clone(&hits);
        let accept_task = tokio::spawn(async move {
            if listener.accept().await.is_ok() {
                hits_bg.fetch_add(1, Ordering::SeqCst);
            }
        });

        let outcome = generate_report_with_provenance(&ws, "qwen3.5:4b", port, true).await;
        accept_task.abort();
        assert_eq!(hits.load(Ordering::SeqCst), 0, "fast_mode must make zero network calls");
        assert_eq!(outcome.source, REPORT_SOURCE_TEMPLATE_FAST);
        assert!(outcome.model.is_none());
        assert!(outcome.fallback_reason.is_none());
        assert!(outcome.markdown.contains("# 学生设计思维项目报告"));

        apply_outcome_to_workshop_report(&mut ws, &outcome);
        save_workshop_checked(&store, &ws).unwrap();
        let loaded = store.get_workshop(&id).unwrap();
        assert_eq!(loaded["report"]["source"], "template-fast");
        assert!(loaded["report"]["fallbackReason"].is_null());
        let _ = fs::remove_dir_all(&base);
    }

    struct DirPermRestore<'a>(&'a Path);
    impl Drop for DirPermRestore<'_> {
        fn drop(&mut self) {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(self.0, fs::Permissions::from_mode(0o755));
            }
        }
    }

    #[tokio::test]
    async fn test_5_storage_write_failure_returns_500_and_never_persists_unsaved_report() {
        let (store, base) = make_temp_store();
        let (mut ws, id) = seed_ready_workshop(&store);

        let outcome = generate_report_with_provenance(&ws, "qwen3.5:4b", 11434, true).await;
        apply_outcome_to_workshop_report(&mut ws, &outcome);

        let _restore = DirPermRestore(&store.data_dir);
        #[cfg(unix)]
        let readonly_effective = {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&store.data_dir, fs::Permissions::from_mode(0o555)).unwrap();
            let probe = store.data_dir.join(".root-probe");
            if fs::write(&probe, b"x").is_ok() {
                let _ = fs::remove_file(&probe);
                false
            } else {
                true
            }
        };
        #[cfg(not(unix))]
        let readonly_effective = false;

        let fallback_store;
        let target_store = if readonly_effective {
            &store
        } else {
            let blocker = base.join("blocker-file");
            fs::write(&blocker, b"not-a-directory").unwrap();
            fallback_store = Store::with_dirs(base.clone(), blocker, base.join("output"), base.join("models"));
            &fallback_store
        };

        let (status, Json(err_json)) = save_workshop_checked(target_store, &ws).expect_err("write failure must return Err");
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(err_json["ok"], false);
        assert_eq!(err_json["error"], "workshop_save_failed");
        assert!(err_json["message"].as_str().unwrap_or("").contains("保存工作坊数据失败"));

        let on_disk = store.get_workshop(&id).expect("previously saved workshop must remain intact");
        assert!(on_disk["report"]["markdown"].is_null(), "unsaved report must NOT be persisted");
        assert!(on_disk["report"].get("source").is_none());

        drop(_restore);
        let _ = fs::remove_dir_all(&base);
    }
}
