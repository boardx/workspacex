use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use reqwest::StatusCode;
use serde_json::{json, Value};
use uuid::Uuid;
use workspacex_core::{start_gateway, CoreConfig};

struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    fn new(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "wsx-pb08-api-{tag}-{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(root.join("models")).expect("create temp workspace models dir");
        Self { root }
    }

    fn base_config(&self) -> CoreConfig {
        CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: String::new(),
            web_upstream: None,
            static_web_dir: None,
            models_dir: Some(self.root.join("models")),
            knowledge_db_path: Some(self.root.join("knowledge.sqlite")),
            policy_path: Some(self.root.join("model-routing.json")),
            ollama_base_url: Some("http://127.0.0.1:9".to_string()),
            ..CoreConfig::default()
        }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

#[tokio::test]
async fn pb08_project_quick_start_creates_shared_threads_lists_agents_and_ingests_notes() {
    let ws = TempWorkspace::new("quick-start");
    let gw = start_gateway(ws.base_config()).await.expect("start gateway");
    let base = &gw.url;
    let auth = "Bearer guest-local-offline";
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .expect("client");

    // 1. Create two local general projects ("星河" & "杉木")
    let p1: Value = client
        .post(format!("{base}/api/projects"))
        .header("Authorization", auth)
        .json(&json!({
            "orgId": "guest-local-org",
            "name": "星河",
            "kind": "general",
            "blueprintVersionId": null
        }))
        .send()
        .await
        .expect("post p1")
        .json()
        .await
        .expect("json p1");
    let p1_id = p1["id"].as_str().expect("p1 id").to_string();

    let p2: Value = client
        .post(format!("{base}/api/projects"))
        .header("Authorization", auth)
        .json(&json!({
            "orgId": "guest-local-org",
            "name": "杉木",
            "kind": "general",
            "blueprintVersionId": null
        }))
        .send()
        .await
        .expect("post p2")
        .json()
        .await
        .expect("json p2");
    let p2_id = p2["id"].as_str().expect("p2 id").to_string();

    // 2. Create project thread with visibilityScope = null -> defaults to group-shared
    let t1: Value = client
        .post(format!("{base}/api/chat/threads/mutate"))
        .header("Authorization", auth)
        .json(&json!({
            "op": "create",
            "projectId": p1_id,
            "threadId": null,
            "groupId": null,
            "title": "星河周会纪要",
            "visibilityScope": null,
            "expectedVersion": null,
            "reason": null
        }))
        .send()
        .await
        .expect("create project thread")
        .json()
        .await
        .expect("thread json");
    let t1_id = t1["threadId"].as_str().expect("t1 id").to_string();

    let detail_res = client
        .get(format!("{base}/api/chat/threads/{t1_id}?projectId={p1_id}"))
        .header("Authorization", auth)
        .send()
        .await
        .expect("get thread detail");
    assert_eq!(detail_res.status(), StatusCode::OK);
    let detail_json: Value = detail_res.json().await.expect("detail json");
    assert_eq!(detail_json["thread"]["projectId"], json!(p1_id));
    assert_eq!(detail_json["thread"]["visibilityScope"], json!("plenary"));

    // 3. GET /api/chat/threads/:threadId/agents returns default local agent for matching projectId, 404 on mismatch
    let mismatch_agents = client
        .get(format!("{base}/api/chat/threads/{t1_id}/agents?projectId={p2_id}"))
        .header("Authorization", auth)
        .send()
        .await
        .expect("mismatch agents");
    assert_eq!(mismatch_agents.status(), StatusCode::NOT_FOUND);

    let agents_res = client
        .get(format!("{base}/api/chat/threads/{t1_id}/agents?projectId={p1_id}"))
        .header("Authorization", auth)
        .send()
        .await
        .expect("get agents");
    assert_eq!(agents_res.status(), StatusCode::OK);
    let agents_json: Value = agents_res.json().await.expect("agents json");
    let agent_id = agents_json["agents"][0]["id"]
        .as_str()
        .expect("default agent id")
        .to_string();
    assert_eq!(agents_json["rosterVersion"], json!(1));

    // 4. POST /api/chat/threads/:threadId/messages stores note and distills into session KG
    let msg_res = client
        .post(format!("{base}/api/chat/threads/{t1_id}/messages"))
        .header("Authorization", auth)
        .json(&json!({
            "clientMessageId": "33333333-3333-4333-8333-333333333333",
            "text": "我们决定把星河项目的客户验收改到周四15:00到16:00，由我主持。",
            "agentId": agent_id
        }))
        .send()
        .await
        .expect("post message");
    assert_eq!(msg_res.status(), StatusCode::CREATED);

    let mut claim_count = 0usize;
    for _ in 0..25 {
        let tk: Value = client
            .get(format!("{base}/api/knowledge-graph/threads/{t1_id}"))
            .header("Authorization", auth)
            .send()
            .await
            .expect("get thread kg")
            .json()
            .await
            .expect("thread kg json");
        claim_count = tk["claims"].as_array().map(|a| a.len()).unwrap_or(0);
        if claim_count > 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(80)).await;
    }
    assert!(
        claim_count >= 1,
        "粘贴到项目对话的纪要应在本地知识图谱生成候选记忆"
    );
}
