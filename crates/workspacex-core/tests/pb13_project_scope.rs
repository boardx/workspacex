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
            "wsx-pb13-{tag}-{}",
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
async fn pb13_personal_project_scope_enforces_four_way_intersection_and_reauth_on_new_project() {
    let ws = TempWorkspace::new("scope");
    let handle = start_gateway(ws.config()).await.expect("start gateway");
    let base = handle.url.clone();
    let client = reqwest::Client::new();

    // 1. 在默认本地组织创建两个项目（星河、杉木），在另一组织创建异组织项目（远山）
    let p_xinghe: Value = client
        .post(format!("{base}/api/projects"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "orgId": "guest-local-org", "name": "星河项目", "kind": "general", "blueprintVersionId": null }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id_xinghe = p_xinghe["id"].as_str().unwrap().to_string();

    let p_shanmu: Value = client
        .post(format!("{base}/api/projects"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "orgId": "guest-local-org", "name": "杉木项目", "kind": "workshop", "blueprintVersionId": null }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id_shanmu = p_shanmu["id"].as_str().unwrap().to_string();

    let p_other_org: Value = client
        .post(format!("{base}/api/projects"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "orgId": "other-org-beta", "name": "远山异组织项目", "kind": "general", "blueprintVersionId": null }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id_other_org = p_other_org["id"].as_str().unwrap().to_string();

    // 2. 初始读取：仅出现当前组织两个项目，均未勾选且 needsAuthorizationConfirm = true
    let init_scope: Value = client
        .get(format!("{base}/api/knowledge-graph/personal/project-scope"))
        .header("Authorization", "Bearer guest-local-offline")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let init_projects = init_scope["projects"].as_array().unwrap();
    assert_eq!(init_projects.len(), 2);
    assert_eq!(init_scope["eligibleProjectIds"].as_array().unwrap().len(), 0);
    assert!(init_projects.iter().all(|p| p["needsAuthorizationConfirm"] == json!(true)));
    assert!(!init_projects.iter().any(|p| p["projectId"] == json!(id_other_org)));

    // 3. 全选当前可读项目
    let all_scope: Value = client
        .put(format!("{base}/api/knowledge-graph/personal/project-scope"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "mode": "select_all_current_readable" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(all_scope["eligibleProjectIds"].as_array().unwrap().len(), 2);

    // 4. 全选之后新建第三个项目（新芽）-> 必须默认未勾选且 needsAuthorizationConfirm = true
    let p_newborn: Value = client
        .post(format!("{base}/api/projects"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "orgId": "guest-local-org", "name": "新芽项目", "kind": "general", "blueprintVersionId": null }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id_newborn = p_newborn["id"].as_str().unwrap().to_string();

    // 5. 关闭杉木项目的 chat AI 来源开关
    client
        .put(format!("{base}/api/projects/{id_shanmu}/ai-settings"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "allowedSources": ["whiteboard"] }))
        .send()
        .await
        .unwrap();

    let after_new_and_disable: Value = client
        .get(format!("{base}/api/knowledge-graph/personal/project-scope"))
        .header("Authorization", "Bearer guest-local-offline")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(after_new_and_disable["eligibleProjectIds"], json!([id_xinghe]));
    assert_eq!(after_new_and_disable["excludedByAiSourceProjectIds"], json!([id_shanmu]));
    let newborn_entry = after_new_and_disable["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["projectId"] == json!(id_newborn))
        .unwrap();
    assert_eq!(newborn_entry["selected"], json!(false));
    assert_eq!(newborn_entry["needsAuthorizationConfirm"], json!(true));

    handle.shutdown().await;
}
