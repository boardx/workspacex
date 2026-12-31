use std::fs;
use std::path::PathBuf;

use serde_json::{json, Value};
use uuid::Uuid;
use workspacex_core::{start_gateway, CoreConfig};

struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    fn new(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "wsx-pb11-{tag}-{}",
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
async fn pb11_project_thread_recall_excludes_private_personal_canary_while_personal_thread_retains_it() {
    let ws = TempWorkspace::new("isolation");
    let client = reqwest::Client::new();
    let handle = start_gateway(ws.config()).await.expect("start gateway");
    let base = format!("http://{}", handle.addr);

    let canary = "私密暗语青鸾七号仅本人可见";

    // 1. 写入本人私有长期记忆（personal 作用域）
    let p_res = client
        .post(format!("{base}/api/knowledge-graph/edge/ingest"))
        .json(&json!({
            "scopeKind": "personal",
            "explicitKind": "goal",
            "sourceKind": "chat_message",
            "sourceRef": "msg-private-1",
            "text": format!("我的个人目标是保守{canary}绝不写入客户周报")
        }))
        .send()
        .await
        .expect("ingest personal");
    assert!(p_res.status().is_success());

    // 2. 写入星河项目共有记忆（project 作用域）
    let j_res = client
        .post(format!("{base}/api/knowledge-graph/edge/ingest"))
        .json(&json!({
            "scopeKind": "project",
            "scopeId": "proj-xinghe",
            "explicitKind": "decision",
            "sourceKind": "chat_message",
            "sourceRef": "msg-proj-1",
            "text": "星河项目客户验收定于周四下午三点举行"
        }))
        .send()
        .await
        .expect("ingest project");
    assert!(j_res.status().is_success());

    // 3. 在星河项目共享会话（projectId = "proj-xinghe"）检索含私有短语的问题：私有短语命中必须为 0
    let shared_recall: Value = client
        .post(format!("{base}/api/knowledge-graph/edge/recall"))
        .json(&json!({
            "query": format!("{canary} 星河项目客户验收"),
            "threadId": "thr-proj-shared",
            "projectId": "proj-xinghe",
            "topK": 8
        }))
        .send()
        .await
        .expect("project recall")
        .json()
        .await
        .expect("project recall json");
    let shared_dump = shared_recall.to_string();
    assert!(
        !shared_dump.contains(canary),
        "项目共享会话不得召回任何 personal 私有金丝雀记忆: {shared_dump}"
    );
    assert!(
        shared_dump.contains("星河项目客户验收定于周四下午三点举行"),
        "项目共享会话应正常召回本项目共有记忆: {shared_dump}"
    );

    // 4. 在本人个人私聊（projectId 为 null）检索私有短语：正常召回
    let personal_recall: Value = client
        .post(format!("{base}/api/knowledge-graph/edge/recall"))
        .json(&json!({
            "query": canary,
            "threadId": "thr-personal-2",
            "projectId": null,
            "topK": 8
        }))
        .send()
        .await
        .expect("personal recall")
        .json()
        .await
        .expect("personal recall json");
    let personal_dump = personal_recall.to_string();
    assert!(
        personal_dump.contains(canary),
        "本人个人私聊应正常跨会话召回 personal 记忆: {personal_dump}"
    );
}
