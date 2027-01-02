use std::fs;
use std::path::PathBuf;

use rusqlite::{params, Connection};
use serde_json::{json, Value};
use uuid::Uuid;
use workspacex_core::{start_gateway, CoreConfig};

struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    fn new(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "wsx-pb18-{tag}-{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(root.join("models")).expect("create temp models dir");
        Self { root }
    }

    fn db_path(&self) -> PathBuf {
        self.root.join("local_workspace.sqlite")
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
async fn pb18_revocation_and_source_disable_immediately_purge_conflict_without_claiming_full_day_free() {
    let ws = TempWorkspace::new("revoke");
    let handle = start_gateway(ws.config()).await.expect("start gateway");
    let base = handle.url.clone();
    let client = reqwest::Client::new();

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

    {
        let conn = Connection::open(ws.db_path()).expect("open sqlite");
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, event_start_at, event_end_at, created_at, updated_at)
             VALUES ('clm-a2', 'guest-local-org', 'project', ?1, 'decision', '星河客户验收周四 15:00-16:00，由我主持。', 'accepted', '2027-01-07T15:00:00+08:00', '2027-01-07T16:00:00+08:00', '2027-01-01T10:00:00Z', '2027-01-01T10:00:00Z')",
            params![&id_xinghe],
        ).unwrap();
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, event_start_at, event_end_at, created_at, updated_at)
             VALUES ('clm-b1', 'guest-local-org', 'project', ?1, 'todo', '周四 15:30-16:30 的杉木访谈由我主持。', 'proposed', '2027-01-07T15:30:00+08:00', '2027-01-07T16:30:00+08:00', '2027-01-01T11:00:00Z', '2027-01-01T11:00:00Z')",
            params![&id_shanmu],
        ).unwrap();
    }

    // 1. 撤回前存在 30 分钟冲突
    let before: Value = client
        .post(format!("{base}/api/knowledge-graph/personal/project-brief"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({
            "purpose": "personal_brief",
            "selectedProjectIds": [&id_xinghe, &id_shanmu, "proj-nonexistent"],
            "targetProjectId": null,
            "windowStartAt": "2027-01-05T00:00:00+08:00",
            "windowEndAt": "2027-01-12T00:00:00+08:00",
            "timezone": "Asia/Shanghai"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(before["timeConflicts"].as_array().unwrap().len(), 1);

    // 2. 关闭杉木项目 chat AI 来源开关：历史证据连带立即排除，冲突清零，禁称「全天空闲」
    {
        let conn = Connection::open(ws.db_path()).expect("open sqlite");
        conn.execute(
            "UPDATE local_projects SET allowed_sources_json = '[]' WHERE project_id = ?1",
            params![&id_shanmu],
        ).unwrap();
    }

    let after_source_off: Value = client
        .post(format!("{base}/api/knowledge-graph/personal/project-brief"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({
            "purpose": "personal_brief",
            "selectedProjectIds": [&id_xinghe, &id_shanmu, "proj-nonexistent"],
            "targetProjectId": null,
            "windowStartAt": "2027-01-05T00:00:00+08:00",
            "windowEndAt": "2027-01-12T00:00:00+08:00",
            "timezone": "Asia/Shanghai"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(after_source_off["timeConflicts"].as_array().unwrap().len(), 0);
    assert!(after_source_off["availabilityNotice"].as_str().unwrap().contains("在当前可用资料内未发现时段重叠"));
    let body_str = serde_json::to_string(&after_source_off).unwrap();
    assert!(!body_str.contains("clm-b1"));
    assert!(!body_str.contains("15:30"));
    assert!(!body_str.contains("proj-nonexistent"));
    assert!(!body_str.contains("全天空闲"));

    // 3. 重新打开来源但撤回/忘掉 clm-b1（status = superseded）：同样零残留
    {
        let conn = Connection::open(ws.db_path()).expect("open sqlite");
        conn.execute(
            "UPDATE local_projects SET allowed_sources_json = '[\"chat\"]' WHERE project_id = ?1",
            params![&id_shanmu],
        ).unwrap();
        conn.execute(
            "UPDATE local_kg_claims SET status = 'superseded' WHERE id = 'clm-b1'",
            [],
        ).unwrap();
    }

    let after_claim_revoked: Value = client
        .post(format!("{base}/api/knowledge-graph/personal/project-brief"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({
            "purpose": "personal_brief",
            "selectedProjectIds": [&id_xinghe, &id_shanmu],
            "targetProjectId": null,
            "windowStartAt": "2027-01-05T00:00:00+08:00",
            "windowEndAt": "2027-01-12T00:00:00+08:00",
            "timezone": "Asia/Shanghai"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(after_claim_revoked["timeConflicts"].as_array().unwrap().len(), 0);
    assert!(!serde_json::to_string(&after_claim_revoked).unwrap().contains("clm-b1"));

    handle.shutdown().await;
}
