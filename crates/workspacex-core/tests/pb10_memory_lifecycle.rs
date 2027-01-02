use std::fs;
use std::path::PathBuf;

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
            "wsx-pb10-{tag}-{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(root.join("models")).expect("create temp models dir");
        Self { root }
    }

    fn config(&self) -> CoreConfig {
        CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: String::new(),
            web_upstream: None,
            static_web_dir: None,
            models_dir: Some(self.root.join("models")),
            knowledge_db_path: Some(self.root.join("knowledge.sqlite")),
            policy_path: Some(self.root.join("model-routing.json")),
            ollama_base_url: None,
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
async fn pb10_pause_blocks_reads_and_writes_unshare_isolates_project_and_forget_survives_reindex_and_restart() {
    let ws = TempWorkspace::new("lifecycle");
    let client = reqwest::Client::new();

    let handle = start_gateway(ws.config()).await.expect("start gateway 1");
    let base = format!("http://{}", handle.addr);

    // 1. 创建本地项目「星河」与个人私聊线程
    let proj_res: Value = client
        .post(format!("{base}/api/projects?orgId=org-local-default"))
        .json(&json!({
            "name": "星河项目",
            "description": "PB10 撤回分享与遗忘测试",
            "kind": "general",
            "blueprintVersionId": null
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let project_id = proj_res["projectId"]
        .as_str()
        .or_else(|| proj_res["id"].as_str())
        .expect("project id")
        .to_string();

    let thr_res: Value = client
        .post(format!("{base}/api/chat/threads/mutate"))
        .json(&json!({
            "op": "create",
            "projectId": null,
            "threadId": null,
            "groupId": null,
            "title": "PB10 个人记忆生命周期",
            "visibilityScope": "private",
            "expectedVersion": null,
            "reason": null
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let thread_id = thr_res["threadId"]
        .as_str()
        .or_else(|| thr_res["id"].as_str())
        .expect("thread id")
        .to_string();

    // 2. 发送一条个人目标消息，入库个人长期记忆
    let post_msg = client
        .post(format!("{base}/api/chat/threads/{thread_id}/messages"))
        .json(&json!({
            "text": "我的目标是本季度把琥珀网关的端到端延迟压到五十毫秒以内。",
            "agentId": "agt-default"
        }))
        .send()
        .await
        .unwrap();
    assert!(post_msg.status().is_success());

    let personal_before: Value = client
        .get(format!("{base}/api/knowledge-graph/personal"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let claims = personal_before["claims"].as_array().expect("personal claims");
    let goal_claim = claims
        .iter()
        .find(|c| c["statement"].as_str().unwrap_or("").contains("琥珀网关"))
        .expect("expected personal goal claim");
    let goal_claim_id = goal_claim["id"].as_str().unwrap().to_string();

    // 3. 分享到星河项目，再执行撤回分享（unshare）：项目副本必须立即失效，但个人原件保留
    let share_res = client
        .post(format!("{base}/api/knowledge-graph/personal/claims/{goal_claim_id}/share"))
        .json(&json!({ "projectId": project_id }))
        .send()
        .await
        .unwrap();
    assert_eq!(share_res.status(), StatusCode::OK);

    let proj_kg_shared: Value = client
        .get(format!("{base}/api/knowledge-graph/projects/{project_id}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(proj_kg_shared["claims"].as_array().unwrap().len(), 1);

    let unshare_res = client
        .post(format!("{base}/api/knowledge-graph/personal/claims/{goal_claim_id}/unshare"))
        .json(&json!({ "projectId": project_id }))
        .send()
        .await
        .unwrap();
    assert_eq!(unshare_res.status(), StatusCode::OK);

    let proj_kg_unshared: Value = client
        .get(format!("{base}/api/knowledge-graph/projects/{project_id}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        proj_kg_unshared["claims"].as_array().unwrap().len(),
        0,
        "撤回分享后项目大脑不得残留该共享副本"
    );

    // 4. 开启暂停个人记忆：暂停期间不读取（briefing / edge recall 为空）、不新增（新消息零入图），但 /brain 仍可查看既有列表
    let pause_res = client
        .put(format!("{base}/api/knowledge-graph/personal/setting"))
        .json(&json!({ "paused": true }))
        .send()
        .await
        .unwrap();
    assert_eq!(pause_res.status(), StatusCode::OK);
    let pause_json: Value = pause_res.json().await.unwrap();
    assert_eq!(pause_json["paused"], json!(true));

    let briefing_paused: Value = client
        .get(format!("{base}/api/knowledge-graph/briefing"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(briefing_paused["items"].as_array().unwrap().len(), 0);

    let recall_paused: Value = client
        .post(format!("{base}/api/knowledge-graph/edge/recall"))
        .json(&json!({ "query": "琥珀网关延迟目标", "topK": 8 }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(recall_paused["items"].as_array().unwrap().len(), 0);

    // 暂停期间发送新偏好消息：不得写入新的个人记忆
    let _ = client
        .post(format!("{base}/api/chat/threads/{thread_id}/messages"))
        .json(&json!({
            "text": "我更喜欢用表格汇总珊瑚集群的周度压测指标。",
            "agentId": "agt-default"
        }))
        .send()
        .await
        .unwrap();

    let personal_while_paused: Value = client
        .get(format!("{base}/api/knowledge-graph/personal"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let paused_stmts: Vec<&str> = personal_while_paused["claims"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|c| c["statement"].as_str())
        .collect();
    assert!(
        paused_stmts.iter().any(|s| s.contains("琥珀网关")),
        "暂停期间主动打开 /brain 仍应看到既有个人记忆"
    );
    assert!(
        !paused_stmts.iter().any(|s| s.contains("珊瑚集群")),
        "暂停期间新对话不得写入新的个人记忆"
    );

    // 5. 恢复开启个人记忆：既有未忘记忆恢复可召回
    let resume_res = client
        .put(format!("{base}/api/knowledge-graph/personal/setting"))
        .json(&json!({ "paused": false }))
        .send()
        .await
        .unwrap();
    assert_eq!(resume_res.status(), StatusCode::OK);

    let recall_resumed: Value = client
        .post(format!("{base}/api/knowledge-graph/edge/recall"))
        .json(&json!({ "query": "琥珀网关", "topK": 8 }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(
        recall_resumed["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["statement"].as_str().unwrap_or("").contains("琥珀网关")),
        "恢复开启后既有未忘记忆必须重新可召回"
    );

    // 6. 忘掉该条个人记忆，随后触发 reindex 并冷重启网关：均不得复活！
    let forget_res = client
        .post(format!("{base}/api/knowledge-graph/personal/claims/{goal_claim_id}/forget"))
        .json(&json!({}))
        .send()
        .await
        .unwrap();
    assert_eq!(forget_res.status(), StatusCode::OK);

    let reindex_res = client
        .post(format!("{base}/api/knowledge-graph/threads/{thread_id}/reindex"))
        .json(&json!({}))
        .send()
        .await
        .unwrap();
    assert_eq!(reindex_res.status(), StatusCode::OK);

    handle.shutdown().await;

    // 基于同一 knowledge.sqlite 冷重启
    let handle2 = start_gateway(ws.config()).await.expect("start gateway 2");
    let base2 = format!("http://{}", handle2.addr);

    let personal_after_restart: Value = client
        .get(format!("{base2}/api/knowledge-graph/personal"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(
        !personal_after_restart["claims"]
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c["statement"].as_str().unwrap_or("").contains("琥珀网关")),
        "忘掉后经 reindex 与冷重启均不得在个人空间复活"
    );

    let recall_after_restart: Value = client
        .post(format!("{base2}/api/knowledge-graph/edge/recall"))
        .json(&json!({ "query": "琥珀网关", "topK": 8 }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(
        !recall_after_restart["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["statement"].as_str().unwrap_or("").contains("琥珀网关")),
        "忘掉后经 reindex 与冷重启均不得在检索中复现"
    );

    handle2.shutdown().await;
}
