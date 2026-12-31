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
            "wsx-pb15-{tag}-{}",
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
async fn pb15_aligns_commitments_with_tasks_suppresses_done_and_reschedules_without_creating_tasks() {
    let ws = TempWorkspace::new("align");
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

    {
        let conn = Connection::open(ws.db_path()).expect("open sqlite");
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, due_at, created_at, updated_at)
             VALUES ('clm-xh-checklist', 'guest-local-org', 'project', ?1, 'todo', '向星河客户提交验收清单', 'accepted', '2027-01-06T10:00:00Z', '2026-12-29T09:00:00Z', '2026-12-29T09:00:00Z')",
            params![&id_xinghe],
        ).unwrap();
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, event_start_at, event_end_at, created_at, updated_at)
             VALUES ('clm-xh-review', 'guest-local-org', 'project', ?1, 'decision', '星河客户验收由我主持', 'accepted', '2027-01-07T02:00:00Z', '2027-01-07T03:00:00Z', '2026-12-29T09:10:00Z', '2026-12-29T09:10:00Z')",
            params![&id_xinghe],
        ).unwrap();
        conn.execute(
            "INSERT INTO local_tasks (id, org_id, project_id, title, status, owner_user_id, due_at, created_at, updated_at)
             VALUES ('task-t1', 'guest-local-org', ?1, '提交验收清单', 'done', 'local-guest-user', '2027-01-06T10:00:00Z', '2026-12-29T08:00:00Z', '2026-12-30T08:00:00Z')",
            params![&id_xinghe],
        ).unwrap();
    }

    // 1. 关联 clm-xh-checklist -> task-t1（已完成）
    let link_res: Value = client
        .put(format!("{base}/api/knowledge-graph/personal/claims/clm-xh-checklist/task-link"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "taskId": "task-t1" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(link_res["taskId"], json!("task-t1"));

    // 2. 改期 clm-xh-review 到 15:00-16:00（UTC 07:00-08:00），不生成新任务
    let interval_res: Value = client
        .put(format!("{base}/api/knowledge-graph/claims/clm-xh-review/event-interval"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({
            "eventStartAt": "2027-01-07T07:00:00Z",
            "eventEndAt": "2027-01-07T08:00:00Z"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(interval_res["eventStartAt"], json!("2027-01-07T07:00:00Z"));

    {
        let conn = Connection::open(ws.db_path()).expect("open sqlite");
        let task_cnt: i64 = conn
            .query_row("SELECT count(*) FROM local_tasks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(task_cnt, 1, "改期绝不能自动生成新任务");
    }

    // 3. 查询对齐结果
    let aligned: Value = client
        .post(format!("{base}/api/knowledge-graph/personal/commitments/align"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "selectedProjectIds": [id_xinghe] }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    let completed = aligned["completedCommitments"].as_array().unwrap();
    assert_eq!(completed.len(), 1);
    assert_eq!(completed[0]["claimId"], json!("clm-xh-checklist"));
    assert_eq!(completed[0]["suppressedFromReminder"], json!(true));
    assert_eq!(completed[0]["linkedTask"]["status"], json!("done"));

    let active = aligned["activeCommitments"].as_array().unwrap();
    assert_eq!(active.len(), 1);
    assert_eq!(active[0]["claimId"], json!("clm-xh-review"));
    assert_eq!(active[0]["unlinkedReminder"], json!(true));
    assert_eq!(active[0]["eventStartAt"], json!("2027-01-07T07:00:00Z"));

    handle.shutdown().await;
}
