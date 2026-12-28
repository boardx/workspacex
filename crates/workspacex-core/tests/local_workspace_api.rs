use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use uuid::Uuid;
use workspacex_core::{start_gateway, CoreConfig};

struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    fn new(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "wsx-local-api-{tag}-{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(root.join("models")).expect("create temp workspace models dir");
        Self { root }
    }

    fn base_config(&self, ollama_url: Option<String>) -> CoreConfig {
        CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            // Empty api_upstream in non-isolated mode deterministically activates built-in hybrid
            // routing even if a developer happens to have 127.0.0.1:3200 running on the host.
            api_upstream: String::new(),
            web_upstream: None,
            static_web_dir: None,
            models_dir: Some(self.root.join("models")),
            knowledge_db_path: Some(self.root.join("knowledge.sqlite")),
            policy_path: Some(self.root.join("model-routing.json")),
            ollama_base_url: ollama_url,
            ..CoreConfig::default()
        }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn assert_exact_keys(obj: &Value, expected: &[&str], label: &str) {
    let map = obj
        .as_object()
        .unwrap_or_else(|| panic!("{label} must be a JSON object, got: {obj}"));
    let actual: BTreeSet<&str> = map.keys().map(String::as_str).collect();
    let want: BTreeSet<&str> = expected.iter().copied().collect();
    assert_eq!(actual, want, "{label} strict key mismatch");
}

#[tokio::test]
async fn local_skills_persistence_trial_run_and_thread_mounts_work_end_to_end() {
    // Mock local Ollama server verifying `think: false`
    let seen_think_flags: Arc<Mutex<Vec<Option<bool>>>> = Arc::new(Mutex::new(Vec::new()));
    let flags_clone = Arc::clone(&seen_think_flags);
    let ollama_router = Router::new().route(
        "/api/chat",
        post(move |Json(body): Json<Value>| {
            let flags = Arc::clone(&flags_clone);
            async move {
                flags
                    .lock()
                    .unwrap()
                    .push(body.get("think").and_then(|v| v.as_bool()));
                Json(json!({
                    "model": "qwen3.5:4b",
                    "message": {
                        "role": "assistant",
                        "content": "1. 核心可判定问题：企业私有知识库检索准确率；2. 三条假设；3. 优先证据清单。"
                    }
                }))
            }
        }),
    );
    let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_url = format!("http://127.0.0.1:{}", ollama_listener.local_addr().unwrap().port());
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_router).await;
    });

    let ws = TempWorkspace::new("skills");
    let gw = start_gateway(ws.base_config(Some(ollama_url.clone())))
        .await
        .expect("start gateway");
    let client = reqwest::Client::new();

    // 1. Seeded bilingual skills (>= 10, exact strict schema keys)
    let zh_list: Value = client
        .get(format!("{}/api/skills?orgId=guest-local-org&locale=zh-CN", gw.url))
        .header("Authorization", "Bearer guest-local-offline")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&zh_list, &["items", "total"], "listSkills.out");
    let zh_items = zh_list["items"].as_array().unwrap();
    assert!(zh_items.len() >= 10, "expected >= 10 seeded skills, got {}", zh_items.len());
    assert!(zh_items.iter().any(|s| s["skillId"] == "skill-s003" && s["name"] == "行业研究框架构建"));

    let en_list: Value = client
        .get(format!("{}/api/skills?orgId=guest-local-org&locale=en", gw.url))
        .header("Authorization", "Bearer guest-local-offline")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let en_items = en_list["items"].as_array().unwrap();
    assert!(en_items.iter().any(|s| s["skillId"] == "skill-s003" && s["name"] == "Industry Research Framing"));

    // 2. POST /api/skills creates custom skill and persists in SQLite across gateway restart
    let create_resp = client
        .post(format!("{}/api/skills", gw.url))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({
            "orgId": "guest-local-org",
            "name": "本地合同风险审阅",
            "duty": "逐条核查商务合同赔偿上限与知识产权归属条款",
            "visibility": "org-wide",
            "modelRef": "qwen3.5:4b",
            "tags": ["法务", "合同"]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(create_resp.status(), StatusCode::CREATED);
    let created: Value = create_resp.json().await.unwrap();
    assert_exact_keys(&created, &["skillId", "versionId", "source", "status"], "createSkillDraft.out");
    let custom_skill_id = created["skillId"].as_str().unwrap().to_string();
    let custom_ver_id = created["versionId"].as_str().unwrap().to_string();

    // Restart gateway on same SQLite directory to prove real disk persistence
    gw.shutdown().await;
    let gw = start_gateway(ws.base_config(Some(ollama_url)))
        .await
        .expect("restart gateway");

    // 3. Trial run executes on real mock Ollama with think: false & updates GET /api/skills/:id
    let trial_out: Value = client
        .post(format!("{}/api/skill-versions/{custom_ver_id}/trial-run", gw.url))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "sampleInput": "甲方要求无限连带赔偿责任且乙方放弃衍生著作权" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&trial_out, &["trialRun", "asyncTaskId"], "runTrialRun.out");
    assert!(trial_out["trialRun"]["output"].as_str().unwrap().contains("核心可判定问题"));
    assert_eq!(seen_think_flags.lock().unwrap().as_slice(), &[Some(false)]);

    let async_id = trial_out["asyncTaskId"].as_str().unwrap();
    let polled_trial: Value = client
        .get(format!("{}/api/skill-trial-runs/{async_id}", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(polled_trial["status"], "succeeded");
    assert_eq!(polled_trial["trialRun"]["trialRunId"], async_id);

    let detail: Value = client
        .get(format!("{}/api/skills/{custom_skill_id}", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &detail,
        &[
            "skill",
            "currentVersionId",
            "contract",
            "latestTrialRun",
            "gateResults",
            "satisfaction",
            "promotionKnowledgeItemId",
        ],
        "getSkillDetail.out",
    );
    assert_eq!(detail["skill"]["name"], "本地合同风险审阅");
    assert_eq!(detail["latestTrialRun"]["trialRunId"], async_id);

    // 4. Thread mountable skills, mount, deviations, and soft-delete unmount
    let mountable: Value = client
        .get(format!("{}/api/threads/thr-local-1/mountable-skills", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&mountable, &["boundBySegment", "mountable"], "listMountableSkills.out");
    assert!(mountable["mountable"].as_array().unwrap().iter().any(|m| m["skillId"] == custom_skill_id));

    let mounted: Value = client
        .post(format!("{}/api/threads/thr-local-1/skill-mounts", gw.url))
        .json(&json!({
            "threadId": "thr-local-1",
            "skillIds": ["skill-s003", custom_skill_id],
            "expectedVersion": "v1"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let mounts_arr = mounted["mounts"].as_array().unwrap();
    assert_eq!(mounts_arr.len(), 2);
    let first_mount_id = mounts_arr[0]["mountId"].as_str().unwrap().to_string();

    let dev_before: Value = client
        .get(format!("{}/api/threads/thr-local-1/skill-deviations", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&dev_before, &["temporary", "addedVsBinding", "removedVsBinding", "version"], "listThreadDeviations.out");
    assert_eq!(dev_before["addedVsBinding"].as_array().unwrap().len(), 2);
    assert_eq!(dev_before["version"], "v2");

    let unmounted: Value = client
        .delete(format!("{}/api/threads/thr-local-1/skill-mounts/{first_mount_id}", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&unmounted, &["mountId", "removedAt"], "unmountSkillFromThread.out");
    assert!(unmounted["removedAt"].as_str().is_some());

    let dev_after: Value = client
        .get(format!("{}/api/threads/thr-local-1/skill-deviations", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(dev_after["addedVsBinding"].as_array().unwrap().len(), 1);
    assert_eq!(dev_after["version"], "v3");

    gw.shutdown().await;
    ollama_task.abort();
}

#[tokio::test]
async fn local_digital_experts_identity_shell_and_projects_match_strict_contracts() {
    let ws = TempWorkspace::new("experts");
    let gw = start_gateway(ws.base_config(None)).await.expect("start gateway");
    let client = reqwest::Client::new();

    // 1. /api/identity/me unauthenticated -> 401; guest bearer -> 200 strict getIdentityMe.out
    let unauth = client
        .get(format!("{}/api/identity/me", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);
    let unauth_body: Value = unauth.json().await.unwrap();
    assert_eq!(unauth_body["reasonCode"], "SESSION_REQUIRED");

    let me: Value = client
        .get(format!("{}/api/identity/me?includeSessionOrg=true", gw.url))
        .header("Authorization", "Bearer guest-local-offline")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &me,
        &[
            "org",
            "orgRole",
            "teamId",
            "projectRole",
            "groupId",
            "displayName",
            "avatarUrl",
            "sessionOrgId",
        ],
        "getIdentityMe.out",
    );
    assert_eq!(me["orgRole"], "admin");
    assert_eq!(me["org"]["id"], "guest-local-org");

    // 2. Global shell endpoints match strict schemas
    let access: Value = client
        .get(format!("{}/api/platform/access", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &access,
        &["platformSuperuser", "platformAdmin", "platformOperator"],
        "platform/access",
    );
    assert_eq!(access["platformAdmin"], false);

    let notifs: Value = client
        .get(format!("{}/api/notifications", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&notifs, &["notifications", "unreadCount"], "notifications");

    let sched: Value = client
        .get(format!("{}/api/schedule-notifications", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&sched, &["notifications"], "schedule-notifications");

    let ledger: Value = client
        .get(format!("{}/api/identity/local-org/egress-ledger", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&ledger, &["edition", "since", "counts", "recent"], "egress-ledger");
    assert_eq!(ledger["edition"], "local");

    // 3. All 7 Official Digital Experts in /api/capabilities, /api/agents/directory, /profile, and /interviews/digital/experts
    let expected_ids = [
        "agent-d001",
        "agent-d002",
        "agent-d003",
        "agent-d005",
        "agent-d006",
        "agent-d007",
        "agent-d011",
    ];

    let caps: Value = client
        .get(format!("{}/api/capabilities?orgId=guest-local-org&kind=agent", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let caps_arr = caps.as_array().unwrap();
    assert_eq!(caps_arr.len(), 7);
    for id in expected_ids {
        assert!(caps_arr.iter().any(|c| c["id"] == id && c["enabled"] == true && c["agentAvailable"] == true));
    }

    let dir_en: Value = client
        .get(format!("{}/api/agents/directory?locale=en", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let dir_items = dir_en["items"].as_array().unwrap();
    assert_eq!(dir_items.len(), 7);
    let d002_en = dir_items.iter().find(|c| c["agentId"] == "agent-d002").unwrap();
    assert_eq!(d002_en["name"], "Research & Knowledge Analyst");
    assert_eq!(d002_en["avatar"]["key"], "dh-02-research-knowledge-analyst");

    let profile: Value = client
        .get(format!("{}/api/agents/directory/agent-d002/profile?locale=zh-CN", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &profile,
        &[
            "display",
            "agentId",
            "skillScope",
            "duty",
            "mountedSkillIds",
            "pinnedSkillVersionIds",
            "pinnedSkills",
            "pendingSkillBindings",
            "delegationTargets",
            "requireApprovalForHandoff",
        ],
        "AgentDirectoryProfile",
    );
    assert_eq!(profile["agentId"], "agent-d002");
    assert!(!profile["pinnedSkills"].as_array().unwrap().is_empty());
    assert!(!profile["delegationTargets"].as_array().unwrap().is_empty());

    let itv_experts: Value = client
        .get(format!("{}/api/interviews/digital/experts", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(itv_experts["items"].as_array().unwrap().len(), 7);

    // 4. Local Projects create -> list -> overview
    let created_proj: Value = client
        .post(format!("{}/api/projects", gw.url))
        .json(&json!({
            "orgId": "guest-local-org",
            "name": "2026 本地创新工作空间",
            "kind": "workshop",
            "blueprintVersionId": null
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&created_proj, &["id", "kind", "status", "provenanceEventId"], "createProject.out");
    let proj_id = created_proj["id"].as_str().unwrap();

    let proj_list: Value = client
        .get(format!("{}/api/projects?orgId=guest-local-org", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(proj_list.as_array().unwrap().len(), 1);

    let overview: Value = client
        .get(format!("{}/api/projects/{proj_id}/overview", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &overview,
        &[
            "projectId",
            "name",
            "kind",
            "status",
            "currentAgendaSegment",
            "roleCounts",
            "backflow",
            "blueprint",
        ],
        "getProjectOverview.out",
    );
    assert_eq!(overview["name"], "2026 本地创新工作空间");
    assert_eq!(overview["roleCounts"]["facilitator"], 1);

    gw.shutdown().await;
}

#[tokio::test]
async fn local_deep_research_plan_and_report_work_for_both_json_commands_and_sse_stream() {
    let ollama_calls = Arc::new(AtomicUsize::new(0));
    let calls_clone = Arc::clone(&ollama_calls);
    let ollama_router = Router::new().route(
        "/api/chat",
        post(move |Json(body): Json<Value>| {
            let calls = Arc::clone(&calls_clone);
            async move {
                assert_eq!(body.get("think").and_then(|v| v.as_bool()), Some(false));
                let n = calls.fetch_add(1, Ordering::SeqCst);
                let reply = if n == 0 {
                    json!({
                        "directions": [
                            { "title": "边缘端混合推理架构趋势", "description": "评估本机 Ollama 与云端协同架构的延迟和总成本。" },
                            { "title": "企业数据主权与合规防线", "description": "核查机密文档不出本机的门控设计。" },
                            { "title": "30-60-90 天商业化落地路径", "description": "规划从个人访客空间到团队版升级转化。" }
                        ],
                        "outline": [
                            { "title": "课题界定与核心指标", "objective": "确立评估基准", "question": "混合架构的核心衡量指标是什么？" },
                            { "title": "技术路径与竞品对比", "objective": "拆解架构差异", "question": "纯云端与本地优先架构有何优劣？" },
                            { "title": "本地知识库实证交叉核验", "objective": "验证真实证据", "question": "实测证据如何支撑数据主权承诺？" },
                            { "title": "分阶段实施路线与风险护栏", "objective": "给出行动计划", "question": "未来 90 天如何分步落地？" }
                        ]
                    })
                    .to_string()
                } else {
                    json!({
                        "summary": "基于本机知识库与实证对比，本地优先混合架构在保障零静默泄漏的同时显著降低高频推理成本。",
                        "introduction": "本报告聚焦 AI 原生桌面工作台的混合架构演进。",
                        "sections": [
                            { "sectionId": "sec-1", "body": "第一章节详细界定了响应时延、TCO 与合规边界三项核心指标。" },
                            { "sectionId": "sec-2", "body": "第二章节系统对比了纯云端 SaaS 与本地 Rust 混合网关的差异。" },
                            { "sectionId": "sec-3", "body": "第三章节结合已入库本地知识证据核验了 fail-closed 隔离防线。" },
                            { "sectionId": "sec-4", "body": "第四章节制定了 30-60-90 天分阶段上线与量化验收里程碑。" }
                        ],
                        "conclusion": "建议优先固化本地高频闭环，按需接入云端账号协同。"
                    })
                    .to_string()
                };
                Json(json!({
                    "model": "qwen3.5:4b",
                    "message": { "role": "assistant", "content": reply }
                }))
            }
        }),
    );
    let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_url = format!("http://127.0.0.1:{}", ollama_listener.local_addr().unwrap().port());
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_router).await;
    });

    let ws = TempWorkspace::new("research");
    let gw = start_gateway(ws.base_config(Some(ollama_url)))
        .await
        .expect("start gateway");
    let client = reqwest::Client::new();

    // Seed LocalKnowledgeStore with a real evidence document
    let ingest_res: Value = client
        .post(format!("{}/v1/knowledge/ingest", gw.url))
        .json(&json!({
            "id": "ev-hybrid-001",
            "sourceId": "arch-benchmark-2026",
            "modality": "text",
            "content": "WorkspaceX Rust 混合网关实测表明：本机 SQLite + Qwen3.5 4B 可将高频技能预演与研究规划的云端 Token 消耗降低 78%。"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(ingest_res["ok"], true);

    // 1. Create Guided Research session
    let create_resp = client
        .post(format!("{}/api/research/guided-sessions", gw.url))
        .json(&json!({
            "title": "混合网关架构研究",
            "tags": ["架构", "本地AI"],
            "idempotencyKey": "idem-res-001",
            "brief": {
                "topic": "WorkspaceX 混合网关架构演进",
                "goal": "评估本地优先 + 云端协同架构的投入产出与安全边界",
                "timeRange": "2025-2026",
                "region": "中国与全球",
                "focus": "数据主权、推理成本与端到端体验"
            }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(create_resp.status(), StatusCode::CREATED);
    let session: Value = create_resp.json().await.unwrap();
    let session_id = session["sessionId"].as_str().unwrap().to_string();
    assert_eq!(session["stage"], "brief");

    // 2. Execute `prepare_plan` via JSON `/runtime/commands`
    let plan_rt: Value = client
        .post(format!("{}/api/research/guided-sessions/{session_id}/runtime/commands", gw.url))
        .json(&json!({
            "sessionId": session_id,
            "node": "brief",
            "action": "prepare_plan",
            "requestId": "req-plan-1",
            "expectedVersion": 0
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(plan_rt["version"], 1);
    assert_eq!(plan_rt["currentNode"], "outline");
    assert_eq!(plan_rt["availableNodes"], json!(["brief", "directions", "outline"]));
    assert_eq!(plan_rt["directions"].as_array().unwrap().len(), 3);
    assert_eq!(plan_rt["outline"].as_array().unwrap().len(), 4);
    assert_eq!(plan_rt["directions"][0]["title"], "边缘端混合推理架构趋势");

    let mid_session: Value = client
        .get(format!("{}/api/research/guided-sessions/{session_id}", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(mid_session["stage"], "outline");
    assert_eq!(mid_session["progress"], 45);

    // 3. Execute `generate_report` via SSE `/runtime/commands/stream`
    let stream_resp = client
        .post(format!(
            "{}/api/research/guided-sessions/{session_id}/runtime/commands/stream",
            gw.url
        ))
        .json(&json!({
            "sessionId": session_id,
            "node": "outline",
            "action": "generate_report",
            "requestId": "req-rep-1",
            "expectedVersion": 1
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(stream_resp.status(), StatusCode::OK);
    let ct = stream_resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    assert!(ct.contains("text/event-stream"), "unexpected content-type: {ct}");

    let raw_sse = stream_resp.text().await.unwrap();
    let events: Vec<Value> = raw_sse
        .split("\n\n")
        .filter_map(|frame| frame.strip_prefix("data: "))
        .map(|data| serde_json::from_str::<Value>(data).expect("valid SSE JSON event"))
        .collect();
    assert!(events.iter().any(|e| e["type"] == "progress" && e["state"]["stream"].is_null()));
    assert!(events.iter().any(|e| e["type"] == "report_delta"));
    let result_ev = events
        .iter()
        .find(|e| e["type"] == "result")
        .expect("SSE stream must emit result event");
    let final_rt = &result_ev["state"];
    assert_eq!(final_rt["completed"], true);
    assert_eq!(final_rt["busy"], false);
    assert_eq!(final_rt["currentNode"], "report");
    assert_eq!(
        final_rt["availableNodes"],
        json!(["brief", "directions", "outline", "research", "report"])
    );
    let sources = final_rt["sources"].as_array().unwrap();
    assert!(sources.len() >= 4);
    assert!(
        sources.iter().any(|s| s["id"] == "src-kb-1"),
        "report sources must include grounded LocalKnowledgeStore hit"
    );
    let report_sections = final_rt["report"]["sections"].as_array().unwrap();
    assert_eq!(report_sections.len(), 4);
    for sec in report_sections {
        assert!(!sec["body"].as_str().unwrap().trim().is_empty());
        assert!(!sec["sourceIds"].as_array().unwrap().is_empty());
    }

    // 4. Also verify non-streaming `/commands` `generate_report` works cleanly even when Ollama is offline
    ollama_task.abort();
    let s2: Value = client
        .post(format!("{}/api/research/guided-sessions", gw.url))
        .json(&json!({
            "title": "离线回退验证",
            "tags": [],
            "idempotencyKey": "idem-res-002",
            "brief": {
                "topic": "离线桌面端可用性验证",
                "goal": "确保无 Ollama 时结构化研究流程仍 100% 跑通",
                "timeRange": "2026",
                "region": "本机",
                "focus": "鲁棒性"
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let s2_id = s2["sessionId"].as_str().unwrap();
    let s2_done: Value = client
        .post(format!("{}/api/research/guided-sessions/{s2_id}/runtime/commands", gw.url))
        .json(&json!({
            "sessionId": s2_id,
            "node": "outline",
            "action": "generate_report",
            "requestId": "req-offline-1",
            "expectedVersion": 0
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(s2_done["completed"], true);
    assert_eq!(s2_done["report"]["sections"].as_array().unwrap().len(), 4);

    gw.shutdown().await;
}

#[tokio::test]
async fn cloud_proxy_routing_and_runtime_mode_persistence_work_and_respect_local_only() {
    let cloud_hits = Arc::new(AtomicUsize::new(0));
    let hits_login = Arc::clone(&cloud_hits);
    let hits_skills = Arc::clone(&cloud_hits);
    let cloud_router = Router::new()
        .route(
            "/api/auth/login",
            post(move |Json(body): Json<Value>| {
                let h = Arc::clone(&hits_login);
                async move {
                    h.fetch_add(1, Ordering::SeqCst);
                    Json(json!({
                        "sessionToken": "real-cloud-token-xyz",
                        "email": body.get("email").cloned().unwrap_or(json!(""))
                    }))
                }
            }),
        )
        .route(
            "/api/skills",
            get(move |headers: HeaderMap| {
                let h = Arc::clone(&hits_skills);
                async move {
                    h.fetch_add(1, Ordering::SeqCst);
                    let auth = headers
                        .get("authorization")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("")
                        .to_string();
                    Json(json!({
                        "items": [{ "skillId": "cloud-skill-1", "auth": auth }],
                        "total": 1
                    }))
                }
            }),
        );
    let cloud_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let cloud_origin = format!("http://127.0.0.1:{}", cloud_listener.local_addr().unwrap().port());
    let cloud_task = tokio::spawn(async move {
        let _ = axum::serve(cloud_listener, cloud_router).await;
    });

    let ws = TempWorkspace::new("cloud-proxy");
    let gw = start_gateway(ws.base_config(None)).await.expect("start gateway");
    let client = reqwest::Client::new();

    // 1. Set cloud_region + custom mock cloud_origin and verify runtime-mode.json persistence
    let set_mode: Value = client
        .post(format!("{}/_core/mode", gw.url))
        .json(&json!({
            "mode": "cloud-online",
            "cloud_region": "us",
            "cloud_origin": cloud_origin
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(set_mode["ok"], true);
    assert_eq!(set_mode["cloud_region"], "us");
    assert_eq!(set_mode["cloud_origin"], cloud_origin);
    assert!(ws.root.join("runtime-mode.json").is_file(), "runtime-mode.json must be persisted");

    // Restart gateway and confirm persisted RuntimeModeState is reloaded automatically
    gw.shutdown().await;
    let gw = start_gateway(ws.base_config(None)).await.expect("restart gateway");
    let loaded_mode: Value = client
        .get(format!("{}/_core/mode", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(loaded_mode["cloud_region"], "us");
    assert_eq!(loaded_mode["cloud_origin"], cloud_origin);

    // 2. Guest request stays 100% local (0 cloud hits)
    let guest_skills: Value = client
        .get(format!("{}/api/skills?orgId=guest-local-org", gw.url))
        .header("Authorization", "Bearer guest-local-offline")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(guest_skills["total"].as_u64().unwrap() >= 10);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // 3. `/api/auth/login` proxies to cloud_origin/api/auth/login
    let login_res: Value = client
        .post(format!("{}/api/auth/login", gw.url))
        .json(&json!({ "email": "alice@workspacex.cn", "password": "secret" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(login_res["sessionToken"], "real-cloud-token-xyz");
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 1);

    // 4. Real cloud Bearer token routes `/api/skills` to cloud upstream
    let cloud_skills: Value = client
        .get(format!("{}/api/skills", gw.url))
        .header("Authorization", "Bearer real-cloud-token-xyz")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(cloud_skills["items"][0]["skillId"], "cloud-skill-1");
    assert_eq!(cloud_skills["items"][0]["auth"], "Bearer real-cloud-token-xyz");
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 2);

    // 5. Switching mode to `local-only` disables cloud proxy even with a real cloud token
    client
        .post(format!("{}/_core/mode", gw.url))
        .json(&json!({ "mode": "local-only" }))
        .send()
        .await
        .unwrap();
    let local_forced: Value = client
        .get(format!("{}/api/skills", gw.url))
        .header("Authorization", "Bearer real-cloud-token-xyz")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(local_forced["total"].as_u64().unwrap() >= 10);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 2, "local-only mode must emit 0 cloud proxy calls");

    gw.shutdown().await;
    cloud_task.abort();
}

#[tokio::test]
async fn desktop_does_not_restore_a_local_identity_on_upgrade() {
    let ws = TempWorkspace::new("old-local-account");
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    let mut config = ws.base_config(None);
    let old = start_gateway(config.clone()).await.unwrap();
    old.shutdown().await;
    config.web_upstream = Some("http://127.0.0.1:3100".to_owned());
    let desktop = start_gateway(config).await.unwrap();
    for token in ["guest-local-offline", "local-legacy", "preview-token"] {
        let response = client.get(format!("{}/api/identity/me?includeSessionOrg=true", desktop.url))
            .bearer_auth(token).send().await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(response.json::<Value>().await.unwrap()["reasonCode"], "SESSION_EXPIRED");
    }
    let anonymous = client.get(format!("{}/api/identity/local-org", desktop.url)).send().await.unwrap();
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);
    let copilot = format!("{}/api/copilotkit", desktop.url);
    let info = client.post(&copilot).json(&json!({"method":"info"})).send().await.unwrap();
    assert_eq!(info.status(), StatusCode::OK);
    for token in [None, Some("guest-local-offline"), Some("local-legacy"), Some("preview-token")] {
        for request in [
            client.get(format!("{}/api/chat/threads", desktop.url)),
            client.post(&copilot).json(&json!({"method":"agent/run","body":{"threadId":"try-chat"}})),
            client.post(format!("{}/_core/models/chat/stream", desktop.url)).json(&json!({"threadId":"try-chat"})),
            client.post(format!("{}/_core/models/title", desktop.url)).json(&json!({"threadId":"try-chat","text":"rename"})),
        ] {
            let request = if let Some(token) = token { request.bearer_auth(token) } else { request };
            assert_eq!(request.send().await.unwrap().status(), StatusCode::UNAUTHORIZED);
        }
    }
    let db = rusqlite::Connection::open(ws.root.join("local_workspace.sqlite")).unwrap();
    let count: usize = db.query_row("SELECT count(*) FROM local_chat_threads WHERE thread_id='try-chat'", [], |row| row.get(0)).unwrap();
    assert_eq!(count, 0, "denied requests must not create a local conversation");
    desktop.shutdown().await;
}

#[tokio::test]
async fn aidt_legacy_projects_require_a_bound_local_session_and_one_specific_org() {
    let ws = TempWorkspace::new("aidt-legacy");
    let router = Router::new().route(
        "/api/auth/login",
        post(|| async { Json(json!({"sessionToken":"issued-token"})) }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let mut config = ws.base_config(None);
    config.web_upstream = Some(origin.clone());
    let gw = start_gateway(config).await.unwrap();
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    let mode = |value: Value| client.post(format!("{}/_core/mode", gw.url)).json(&value);
    let path = "/_core/aidt/legacy-projects";
    let url = format!("{}{path}?orgId=org-a", gw.url);
    let list = || client.get(&url).bearer_auth("issued-token");
    mode(json!({"mode":"local-only", "cloud_origin":origin}))
        .send().await.unwrap().error_for_status().unwrap();
    let read_mode = || client.get(format!("{}/_core/mode", gw.url));
    let local: Value = read_mode().send().await.unwrap().json().await.unwrap();
    assert_eq!(local["aidt_legacy_import"], true);
    for request in [client.get(&url), client.get(&url).bearer_auth("guest-local-offline"), list()] {
        assert_eq!(request.send().await.unwrap().status(), StatusCode::UNAUTHORIZED);
    }
    client.post(format!("{}/api/auth/login", gw.url)).json(&json!({}))
        .send().await.unwrap().error_for_status().unwrap();

    for org in ["org-a", "org-b", "guest-local-org"] {
        client.post(format!("{}/api/projects", gw.url)).bearer_auth("issued-token")
            .json(&json!({"orgId":org, "name":org, "profile":"aidt"}))
            .send().await.unwrap().error_for_status().unwrap();
    }
    for query in ["", "orgId=", "orgId=%20", "orgId=%67uest-local-org", "orgId=org-a&org%49d=org-b"] {
        let invalid = client.get(format!("{}{path}?{query}", gw.url)).bearer_auth("issued-token");
        assert_eq!(invalid.send().await.unwrap().status(), StatusCode::BAD_REQUEST, "{query}");
    }
    let write = client.post(&url).bearer_auth("issued-token").json(&json!({"name":"ignored"}));
    assert_eq!(write.send().await.unwrap().status(), StatusCode::METHOD_NOT_ALLOWED);
    let projects: Value = list().send().await.unwrap().error_for_status().unwrap().json().await.unwrap();
    let old: Value = client.get(format!("{}/api/projects?orgId=org-a", gw.url)).bearer_auth("issued-token")
        .send().await.unwrap().error_for_status().unwrap().json().await.unwrap();
    assert_eq!(projects, old);
    assert_eq!(projects.as_array().unwrap().len(), 1);
    assert_eq!(projects[0]["name"], "org-a");

    mode(json!({"mode":"cloud-online"})).send().await.unwrap().error_for_status().unwrap();
    let cloud: Value = read_mode().send().await.unwrap().json().await.unwrap();
    assert_eq!(cloud["aidt_legacy_import"], false);
    assert_eq!(list().send().await.unwrap().status(), StatusCode::FORBIDDEN);
    mode(json!({"mode":"local-only","cloud_region":"us"})).send().await.unwrap().error_for_status().unwrap();
    assert_eq!(list().send().await.unwrap().status(), StatusCode::UNAUTHORIZED);
    gw.shutdown().await;

    let mut upstream = ws.base_config(None);
    upstream.web_upstream = Some(origin.clone());
    upstream.api_upstream = origin;
    let gw = start_gateway(upstream).await.unwrap();
    let request = client.get(format!("{}{path}?orgId=org-a", gw.url)).bearer_auth("issued-token");
    assert_eq!(request.send().await.unwrap().status(), StatusCode::FORBIDDEN);
    gw.shutdown().await;
    task.abort();
}

#[tokio::test]
async fn desktop_login_service_checks_the_expected_origin_before_forwarding() {
    const EXPECTED: &str = "X-WSX-Expected-Account-Origin";
    let calls = Arc::new(AtomicUsize::new(0));
    let received = calls.clone();
    let router = Router::new().route(
        "/api/auth/{*action}",
        post(move |headers: HeaderMap| async move {
            received.fetch_add(1, Ordering::SeqCst);
            assert!(!headers.contains_key(EXPECTED));
            Json(json!({ "sessionToken": "issued-token" }))
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let ws = TempWorkspace::new("login-origin");
    let mut config = ws.base_config(None);
    config.web_upstream = Some("http://127.0.0.1:3100".to_owned());
    let gw = start_gateway(config).await.unwrap();
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    client
        .post(format!("{}/_core/mode", gw.url))
        .json(&json!({ "cloud_origin": origin }))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();

    let request = |path: &str| {
        client
            .post(format!("{}/api/auth/{path}", gw.url))
            .json(&json!({}))
    };
    for path in [
        "login",
        "email-verifications/resend",
        "password-reset/request",
    ] {
        let response = request(path)
            .header(EXPECTED, "https://app.workspacex.cn")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::CONFLICT);
        assert_eq!(
            response.json::<Value>().await.unwrap(),
            json!({
                "error": "ACCOUNT_SERVICE_CHANGED",
                "reasonCode": "ACCOUNT_SERVICE_CHANGED",
            })
        );
    }
    let duplicate = request("login")
        .header(EXPECTED, &origin)
        .header(EXPECTED, format!("{origin}/"))
        .send()
        .await
        .unwrap();
    assert_eq!(duplicate.status(), StatusCode::CONFLICT);
    assert_eq!(calls.load(Ordering::SeqCst), 0);

    for login in [request("login").header(EXPECTED, &origin), request("login")] {
        let response = login.send().await.unwrap().error_for_status().unwrap();
        assert_eq!(
            response.json::<Value>().await.unwrap()["sessionToken"],
            "issued-token"
        );
    }
    assert_eq!(calls.load(Ordering::SeqCst), 2);
    gw.shutdown().await;
    task.abort();
}

#[tokio::test]
async fn desktop_runs_local_chat_only_with_a_session_from_the_active_service() {
    let ws = TempWorkspace::new("login-local-chat");
    let router = Router::new()
        .route("/api/auth/login", post(|| async { Json(json!({"sessionToken":"issued-token"})) }))
        .route("/api/auth/register-open", post(|| async { StatusCode::OK }))
        .route("/api/auth/password-reset/request", post(|| async { StatusCode::OK }))
        .route("/api/chat", post(|| async { "{\"message\":{\"content\":\"reply\"},\"done\":true}\n" }));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let mut config = ws.base_config(Some(origin.clone()));
    config.web_upstream = Some("http://127.0.0.1:3100".to_owned());
    let gw = start_gateway(config).await.unwrap();
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    client.post(format!("{}/_core/mode", gw.url)).json(&json!({"mode":"local-only","cloud_origin":origin}))
        .send().await.unwrap().error_for_status().unwrap();
    let threads = format!("{}/api/chat/threads", gw.url);
    let run = || client.post(format!("{}/api/copilotkit", gw.url)).bearer_auth("issued-token")
        .header("x-workspacex-model-policy", "local-only")
        .json(&json!({"threadId":"signed-in","messages":[{"role":"user","content":"hello"}]}));
    assert_eq!(client.get(&threads).bearer_auth("issued-token").send().await.unwrap().status(), StatusCode::UNAUTHORIZED);
    assert_eq!(run().send().await.unwrap().status(), StatusCode::UNAUTHORIZED);
    for path in ["register-open", "password-reset/request", "login"] {
        client.post(format!("{}/api/auth/{path}", gw.url)).json(&json!({}))
            .send().await.unwrap().error_for_status().unwrap();
    }
    let events = run().send().await.unwrap().error_for_status().unwrap().text().await.unwrap();
    assert!(events.contains("reply"), "{events}");
    let history = client.get(&threads).bearer_auth("issued-token").send().await.unwrap()
        .error_for_status().unwrap().text().await.unwrap();
    assert!(history.contains("signed-in"), "{history}");
    gw.shutdown().await;
    task.abort();
}

#[tokio::test]
async fn desktop_binds_the_new_session_returned_by_organization_invitations() {
    let ws = TempWorkspace::new("login-invitation");
    let mut config = ws.base_config(None);
    config.web_upstream = Some("http://127.0.0.1:3100".to_owned());
    let gw = start_gateway(config).await.unwrap();
    let router = Router::new()
        .route("/api/org-invites/{action}", post(|axum::extract::Path(action): axum::extract::Path<String>| async move {
            Json(json!({ "session": { "sessionToken": format!("issued-{action}") } }))
        }))
        .route("/api/identity/me", get(|| async { StatusCode::OK }));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    client.post(format!("{}/_core/mode", gw.url)).json(&json!({"cloud_origin": origin}))
        .send().await.unwrap().error_for_status().unwrap();
    let me = format!("{}/api/identity/me", gw.url);
    for action in ["activate", "activate-via-link", "accept", "accept-via-link"] {
        let token = format!("issued-{action}");
        assert_eq!(client.get(&me).bearer_auth(&token).send().await.unwrap().status(), StatusCode::UNAUTHORIZED);
        client.post(format!("{}/api/org-invites/{action}", gw.url))
            .send().await.unwrap().error_for_status().unwrap();
        assert_eq!(client.get(&me).bearer_auth(&token).send().await.unwrap().status(), StatusCode::OK);
    }
    gw.shutdown().await;
    task.abort();
}

#[tokio::test]
async fn desktop_boot_seeds_only_new_workspaces_without_an_api_override() {
    let ws = TempWorkspace::new("login-upgrade");
    let mut config = ws.base_config(None);
    config.web_upstream = Some("http://127.0.0.1:3100".to_owned());
    config.api_upstream = "http://127.0.0.1:3200".to_owned();
    let gw = start_gateway(config.clone()).await.unwrap();
    gw.shutdown().await;
    assert!(ws.root.join("local_workspace.sqlite").exists());
    assert!(!ws.root.join("runtime-mode.json").exists());

    config.api_upstream.clear();
    let upgraded = start_gateway(config).await.unwrap();
    assert!(!ws.root.join("runtime-mode.json").exists());
    upgraded.shutdown().await;
}

#[tokio::test]
async fn desktop_login_service_selection_persists_and_rejects_unknown_regions() {
    let ws = TempWorkspace::new("login-service");
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    let mut config = ws.base_config(None);
    config.web_upstream = Some("http://127.0.0.1:3100".to_owned());
    let gw = start_gateway(config.clone()).await.unwrap();
    let mode_url = format!("{}/_core/mode", gw.url);
    let boot: Value = client.get(&mode_url).send().await.unwrap().json().await.unwrap();
    assert_eq!(boot["cloud_origin"], gw.initial_cloud_origin);
    assert!(matches!(boot["cloud_region"].as_str(), Some("cn" | "us")));
    assert!(ws.root.join("runtime-mode.json").is_file());
    let selected: Value = client.post(&mode_url)
        .json(&json!({ "cloud_region": "devapp" }))
        .send().await.unwrap().error_for_status().unwrap().json().await.unwrap();
    assert_eq!(selected["cloud_region"], "devapp");
    assert_eq!(selected["cloud_origin"], "https://devapp.boardx.us");
    let rejected = client.post(&mode_url)
        .json(&json!({ "cloud_region": "unsupported", "mode": "local-only" }))
        .send().await.unwrap();
    assert_eq!(rejected.status(), StatusCode::BAD_REQUEST);
    let override_attempt = client.post(&mode_url)
        .json(&json!({"cloud_region": "devapp", "cloud_origin": "https://invalid.example"}))
        .send().await.unwrap();
    assert_eq!(override_attempt.status(), StatusCode::BAD_REQUEST);
    let current: Value = client.get(&mode_url).send().await.unwrap().json().await.unwrap();
    assert_eq!(current["cloud_region_selectable"], true);
    assert_eq!(current["cloud_origin"], selected["cloud_origin"]);
    assert_eq!(current["mode"], selected["mode"], "invalid selection must be atomic");
    gw.shutdown().await;

    let gw = start_gateway(config).await.unwrap();
    let restored: Value = client.get(format!("{}/_core/mode", gw.url))
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(restored["cloud_origin"], gw.initial_cloud_origin);
    assert_eq!(restored["cloud_region"], "devapp");
    assert_eq!(restored["cloud_origin"], selected["cloud_origin"]);
    assert_eq!(restored["cloud_region_selectable"], true);
    gw.shutdown().await;
}

#[tokio::test]
async fn desktop_login_service_recovers_a_saved_loopback_only_after_explicit_selection() {
    let ws = TempWorkspace::new("login-recover");
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    let mut config = ws.base_config(None);
    config.web_upstream = Some("http://127.0.0.1:3100".to_owned());
    let gw = start_gateway(config.clone()).await.unwrap();
    let temporary = "http://127.0.0.1:42187";
    client
        .post(format!("{}/_core/mode", gw.url))
        .json(&json!({ "mode": "local-only", "cloud_origin": temporary }))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    gw.shutdown().await;

    let gw = start_gateway(config.clone()).await.unwrap();
    let url = format!("{}/_core/mode", gw.url);
    let restored: Value = client.get(&url).send().await.unwrap().json().await.unwrap();
    assert_eq!(restored["cloud_origin"], temporary);
    assert_eq!(restored["cloud_region_selectable"], false);
    assert_eq!(restored["cloud_region_recoverable"], true);
    client
        .post(&url)
        .json(&json!({ "cloud_region": "cn" }))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    gw.shutdown().await;

    let gw = start_gateway(config).await.unwrap();
    let recovered: Value = client
        .get(format!("{}/_core/mode", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(recovered["cloud_region_selectable"], true);
    assert_eq!(recovered["cloud_region_recoverable"], false);
    assert_eq!(recovered["cloud_origin"], recovered["regions"]["cn"]);
    assert_eq!(recovered["mode"], "local-only");
    gw.shutdown().await;
}

#[tokio::test]
async fn failed_mode_save_does_not_activate_or_persist_plan_b() {
    let ws = TempWorkspace::new("mode-failure");
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    let gw = start_gateway(ws.base_config(None)).await.unwrap();
    let policy = format!("{}/v1/runtime/policy", gw.url);
    client.post(&policy).json(&json!({"preset":"local-only"}))
        .send().await.unwrap().error_for_status().unwrap();
    let file = ws.root.join("runtime-mode.json");
    fs::remove_file(&file).unwrap();
    fs::create_dir(&file).unwrap();
    let response = client.post(&policy).json(&json!({"preset":"hybrid-cn"})).send().await.unwrap();
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let current: Value = client.get(&policy).send().await.unwrap().json().await.unwrap();
    let mode: Value = client.get(format!("{}/_core/mode", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(current["policy"]["preset"], "local-only");
    assert_eq!(mode["mode"], "local-only");
    let saved: Value = serde_json::from_slice(&fs::read(ws.root.join("model-routing.json")).unwrap()).unwrap();
    assert_eq!(saved["preset"], "local-only");
    gw.shutdown().await;
}

#[tokio::test]
async fn plan_b_reuses_the_signed_in_cloud_wallet_after_restart() {
    use axum::extract::{Query, State};
    use std::collections::HashMap;

    const TOKEN: &str = "test-cloud-session";
    const RESEARCH: &str = "/api/research/guided-sessions/rs1/runtime/commands/stream";
    const WALLET: &str = "/api/billing/wallet?ownerType=user";
    const COMPLETED: &str = "{\"type\":\"completed\",\"source\":{\"sessionId\":\"rs1\",\"requestId\":\"plan\",\"version\":1,\"revision\":1}}\n";
    const FAILED: &str = "{\"type\":\"failed\",\"reasonCode\":\"CREDIT_REQUIRED\"}\n";

    // One simulated cloud account. Only two units are available, one per AI request.
    // The simulated website reads it directly; the desktop goes through the real gateway.
    type Calls = Arc<Mutex<Vec<&'static str>>>;
    let calls = Calls::default();
    let cloud = Router::new()
        .route("/api/auth/login", post(|| async {
            Json(json!({ "sessionToken": TOKEN, "userId": "alice" }))
        }))
        .route("/api/billing/wallet", get(|State(calls): State<Calls>, headers: HeaderMap,
            Query(query): Query<HashMap<String, String>>| async move {
            assert_eq!(headers["authorization"], format!("Bearer {TOKEN}"));
            assert_eq!(query["ownerType"], "user");
            let balance = 2usize.saturating_sub(calls.lock().unwrap().len());
            Json(json!({ "wallet": { "ownerType": "user", "ownerId": "alice", "balance": balance } }))
        }))
        .route(RESEARCH, post(|State(calls): State<Calls>, headers: HeaderMap, Json(body): Json<Value>| async move {
            let mut calls = calls.lock().unwrap();
            calls.push("research");
            assert_eq!(headers["authorization"], format!("Bearer {TOKEN}"));
            assert_eq!(body["action"], "prepare_plan");
            let frame = if calls.len() <= 2 { COMPLETED } else { FAILED };
            ([("content-type", "application/x-ndjson")], frame)
        }))
        .route("/api/copilotkit/agent/default/run", post(|State(calls): State<Calls>, headers: HeaderMap| async move {
            calls.lock().unwrap().push("chat");
            assert_eq!(headers["authorization"], format!("Bearer {TOKEN}"));
            ([("content-type", "text/event-stream")],
                "data: {\"type\":\"TEXT_MESSAGE_CONTENT\",\"delta\":\"cloud-reply\"}\n\n")
        }))
        .with_state(calls.clone());
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let cloud_task = tokio::spawn(async move { axum::serve(listener, cloud).await.unwrap() });
    let ws = TempWorkspace::new("shared-wallet");
    let gw = start_gateway(ws.base_config(None)).await.unwrap();
    let client = reqwest::Client::builder().no_proxy().build().unwrap();

    // Choosing a service on the login page can happen while the user is still in plan A.
    let selected: Value = client.post(format!("{}/_core/mode", gw.url))
        .json(&json!({ "mode": "local-only", "cloud_origin": origin }))
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(selected["cloud_origin"], origin);
    let login: Value = client.post(format!("{}/api/auth/login", gw.url))
        .json(&json!({ "email": "alice@example.test", "password": "fixture" }))
        .send().await.unwrap().json().await.unwrap();
    let token = login["sessionToken"].as_str().unwrap();
    let research = |url: &str, bearer: &str, request_id: &str| {
        client.post(format!("{url}{RESEARCH}"))
            .bearer_auth(bearer).header("accept", "application/x-ndjson")
            .json(&json!({
                "sessionId": "rs1", "requestId": request_id, "node": "brief",
                "action": "prepare_plan", "expectedVersion": 0
            }))
    };
    research(&gw.url, token, "local").send().await.unwrap();
    assert!(calls.lock().unwrap().is_empty(), "A must keep research local");

    client.post(format!("{}/v1/runtime/policy", gw.url)).json(&json!({ "preset": "hybrid-cn" }))
        .send().await.unwrap().error_for_status().unwrap();
    gw.shutdown().await;
    let gw = start_gateway(ws.base_config(None)).await.unwrap();
    let restored: Value = client.get(format!("{}/_core/mode", gw.url))
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(restored["cloud_origin"], origin);
    assert_eq!(restored["mode"], "cloud-online", "B must survive a restart after A");
    assert_eq!(restored["cloud_region_selectable"], false, "preserve custom servers");
    assert_eq!(restored["cloud_region_recoverable"], false, "not a desktop gateway");
    research(&gw.url, "guest-local-offline", "guest").send().await.unwrap();
    assert!(calls.lock().unwrap().is_empty(), "guest research must stay local");

    let wallet = |url: &str| client.get(format!("{url}{WALLET}")).bearer_auth(token);
    let stale = research(&gw.url, "stale-other-service", "old").send().await.unwrap();
    assert_eq!(stale.status(), StatusCode::UNAUTHORIZED);
    assert!(calls.lock().unwrap().is_empty());
    let initial: Value = wallet(&gw.url).send().await.unwrap().json().await.unwrap();
    assert_eq!(initial["wallet"]["ownerId"], login["userId"]);
    assert_eq!(initial["wallet"]["balance"], 2);
    let stream = research(&gw.url, token, "plan").send().await.unwrap();
    assert_eq!(stream.status(), StatusCode::OK);
    assert_eq!(stream.headers()["content-type"], "application/x-ndjson");
    assert_eq!(stream.text().await.unwrap(), COMPLETED);
    let web: Value = wallet(&origin).send().await.unwrap().json().await.unwrap();
    assert_eq!(web["wallet"]["balance"], 1);

    let chat = client.post(format!("{}/api/copilotkit", gw.url))
        .bearer_auth(token).json(&json!({
            "threadId": "shared", "runId": "chat",
            "forwardedProps": { "modelRoutingPolicy": { "preset": "local-only" } },
            "messages": [{ "role": "user", "content": "hello" }]
        }))
        .send().await.unwrap().text().await.unwrap();
    assert!(chat.contains("cloud-reply"), "{chat}");
    for url in [&origin, &gw.url] {
        let empty: Value = wallet(url).send().await.unwrap().json().await.unwrap();
        assert_eq!(empty["wallet"]["balance"], 0);
    }
    let denied = research(&gw.url, token, "exhausted").send().await.unwrap().text().await.unwrap();
    assert_eq!(denied, FAILED, "real quota failures must survive the proxy");
    assert_eq!(*calls.lock().unwrap(), ["research", "chat", "research"]);
    gw.shutdown().await;
    cloud_task.abort();
}

#[tokio::test]
async fn isolated_mode_still_fails_closed_503_without_hitting_local_api_or_cloud() {
    let ws = TempWorkspace::new("isolated-failclosed");
    let mut cfg = ws.base_config(None);
    cfg.isolated_mode = true;
    cfg.api_upstream = String::new();

    let gw = start_gateway(cfg).await.expect("start isolated gateway");
    let client = reqwest::Client::new();

    for path in [
        "/api/skills",
        "/api/agents/directory",
        "/api/research/guided-sessions",
        "/api/auth/login",
    ] {
        let resp = client
            .get(format!("{}{path}", gw.url))
            .header("Authorization", "Bearer guest-local-offline")
            .send()
            .await
            .unwrap();
        assert_eq!(
            resp.status(),
            StatusCode::SERVICE_UNAVAILABLE,
            "isolated_mode=true must fail closed with 503 on {path}"
        );
        let body: Value = resp.json().await.unwrap();
        assert_eq!(body["error"], "API_UPSTREAM_NOT_CONFIGURED");
        assert_eq!(body["isolated_mode"], true);
    }

    gw.shutdown().await;
}
