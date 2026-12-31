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
            "wsx-pb09-api-{tag}-{}",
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
async fn pb09_quoted_hypothetical_excluded_and_personal_revise_supersedes_across_restart() {
    let ws = TempWorkspace::new("profile");
    let auth = "Bearer guest-local-offline";
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .expect("client");

    let new_claim_id = {
        let gw = start_gateway(ws.base_config()).await.expect("start gateway 1");
        let base = &gw.url;

        // 1. Quoted third-party / hypothetical "我" must NOT become personal goal/preference
        let _ = client
            .post(format!("{base}/api/knowledge-graph/edge/ingest"))
            .header("Authorization", auth)
            .json(&json!({
                "scopeKind": "personal",
                "sourceKind": "chat_message",
                "sourceRef": "msg-quoted-hypo",
                "useLlm": false,
                "text": "客户王总原话是：“我的目标是年底前关闭旧机房，我更喜欢每周五发邮件。”。假如我的目标是削减一半预算，那就得推迟采购。"
            }))
            .send()
            .await
            .expect("ingest quoted/hypo");

        let personal_after_noise: Value = client
            .get(format!("{base}/api/knowledge-graph/personal"))
            .header("Authorization", auth)
            .send()
            .await
            .expect("get personal 1")
            .json()
            .await
            .expect("json personal 1");
        let self_intents: Vec<&Value> = personal_after_noise["claims"]
            .as_array()
            .expect("claims array")
            .iter()
            .filter(|c| c["kind"] == "goal" || c["kind"] == "preference")
            .collect();
        assert!(
            self_intents.is_empty(),
            "引用他人或假设句不得写成个人目标/偏好: {self_intents:?}"
        );

        // 2. Real self goal ingested as proposed ("AI 记下的") with original excerpt
        let _ = client
            .post(format!("{base}/api/knowledge-graph/edge/ingest"))
            .header("Authorization", auth)
            .json(&json!({
                "scopeKind": "personal",
                "sourceKind": "chat_message",
                "sourceRef": "msg-real-goal",
                "useLlm": false,
                "text": "我的目标是本季度优先保证星河项目的阶段评审。"
            }))
            .send()
            .await
            .expect("ingest real goal");

        let personal_initial: Value = client
            .get(format!("{base}/api/knowledge-graph/personal"))
            .header("Authorization", auth)
            .send()
            .await
            .expect("get personal 2")
            .json()
            .await
            .expect("json personal 2");
        let old_goal = personal_initial["claims"]
            .as_array()
            .expect("claims")
            .iter()
            .find(|c| c["kind"] == "goal")
            .expect("expected proposed goal");
        assert_eq!(old_goal["status"], json!("proposed"));
        let old_id = old_goal["id"].as_str().expect("old goal id").to_string();

        // 3. One-sentence correction via revisePersonalClaim -> creates new accepted claim and folds old into replaced
        let rev_res = client
            .post(format!("{base}/api/knowledge-graph/personal/claims/{old_id}/revise"))
            .header("Authorization", auth)
            .json(&json!({
                "statement": "我的目标是本季度优先保证已约定的客户最终验收，不在周报里提其他项目"
            }))
            .send()
            .await
            .expect("revise claim");
        assert_eq!(rev_res.status(), StatusCode::OK);
        let rev_json: Value = rev_res.json().await.expect("revise json");
        let new_id = rev_json["claimId"].as_str().expect("new claimId").to_string();
        assert_ne!(new_id, old_id, "改写应创建新确认记忆并取代旧记忆");

        // Original quote is preserved on the revised claim
        let src_json: Value = client
            .get(format!("{base}/api/knowledge-graph/claims/{new_id}/sources"))
            .header("Authorization", auth)
            .send()
            .await
            .expect("get sources")
            .json()
            .await
            .expect("sources json");
        let excerpt = src_json["evidence"][0]["excerpt"].as_str().unwrap_or("");
        assert!(
            excerpt.contains("阶段评审"),
            "改写后仍应保留原话摘录以便追溯: {excerpt}"
        );

        gw.shutdown().await;
        new_id
    };

    // 4. Cold restart gateway on the same SQLite DB -> verify only new value is live & recalled
    let gw2 = start_gateway(ws.base_config()).await.expect("restart gateway");
    let base2 = &gw2.url;

    let personal_restarted: Value = client
        .get(format!("{base2}/api/knowledge-graph/personal"))
        .header("Authorization", auth)
        .send()
        .await
        .expect("get personal after restart")
        .json()
        .await
        .expect("json personal after restart");
    let live_goals: Vec<&Value> = personal_restarted["claims"]
        .as_array()
        .expect("claims")
        .iter()
        .filter(|c| c["kind"] == "goal")
        .collect();
    assert_eq!(live_goals.len(), 1);
    assert_eq!(live_goals[0]["id"], json!(new_claim_id));
    assert_eq!(live_goals[0]["status"], json!("accepted"));
    assert!(
        !personal_restarted["replaced"]
            .as_array()
            .expect("replaced")
            .is_empty(),
        "被取代的旧说法应折叠在 replaced 历史中"
    );

    let recall_json: Value = client
        .post(format!("{base2}/api/knowledge-graph/edge/recall"))
        .header("Authorization", auth)
        .json(&json!({
            "query": "本季度我的目标是什么",
            "topK": 5
        }))
        .send()
        .await
        .expect("recall after restart")
        .json()
        .await
        .expect("recall json");
    let statements: Vec<&str> = recall_json["items"]
        .as_array()
        .expect("recall items")
        .iter()
        .filter_map(|i| i["statement"].as_str())
        .collect();
    assert!(
        statements.iter().any(|s| s.contains("最终验收")),
        "重启后新会话应召回新目标: {statements:?}"
    );
    assert!(
        !statements.iter().any(|s| s.contains("阶段评审")),
        "重启后绝不得召回已被取代的旧目标: {statements:?}"
    );
    gw2.shutdown().await;
}
