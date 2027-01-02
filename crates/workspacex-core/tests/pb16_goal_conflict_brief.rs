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
            "wsx-pb16-{tag}-{}",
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
async fn pb16_detects_cross_project_overlap_with_goal_folds_done_tasks_and_isolates_project_preview_offline() {
    let ws = TempWorkspace::new("brief");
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
        // P1 本人已确认目标
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, source_ref, source_excerpt, created_at, updated_at)
             VALUES ('clm-p1', 'guest-local-org', 'personal', 'local-guest-user', 'goal', '本季度先保证已约定的客户验收。不要在客户周报里提其他项目。', 'accepted', 'msg-p1', '本季度先保证已约定的客户验收。', '2026-12-30T09:00:00Z', '2026-12-30T09:00:00Z')",
            [],
        ).unwrap();
        // 星河 A2：周四 15:00-16:00+08:00，由我主持
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, event_start_at, event_end_at, source_ref, source_excerpt, created_at, updated_at)
             VALUES ('clm-a2', 'guest-local-org', 'project', ?1, 'decision', '星河客户确认验收改到周四 15:00-16:00，由我主持。', 'accepted', '2027-01-07T15:00:00+08:00', '2027-01-07T16:00:00+08:00', 'msg-a2', '改到周四 15:00-16:00，由你主持', '2026-12-30T10:00:00Z', '2026-12-30T10:00:00Z')",
            params![&id_xinghe],
        ).unwrap();
        // 星河 T1：已完成看板任务 -> 折叠进 completedTasks，绝不催办
        conn.execute(
            "INSERT INTO local_tasks (id, org_id, project_id, title, status, owner_user_id, due_at, created_at, updated_at)
             VALUES ('task-t1', 'guest-local-org', ?1, '提交验收清单', 'done', 'local-guest-user', '2027-01-06T10:00:00Z', '2026-12-29T08:00:00Z', '2026-12-30T08:00:00Z')",
            params![&id_xinghe],
        ).unwrap();
        // 杉木 B1：周四 07:30-08:30Z（即 15:30-16:30+08:00），重叠 30 分钟
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, event_start_at, event_end_at, source_ref, source_excerpt, created_at, updated_at)
             VALUES ('clm-b1', 'guest-local-org', 'project', ?1, 'todo', '周四 15:30-16:30 的访谈由我主持，受访者还没确认能否改期。', 'proposed', '2027-01-07T07:30:00Z', '2027-01-07T08:30:00Z', 'msg-b1', '受访者还没确认能否改期', '2026-12-30T11:00:00Z', '2026-12-30T11:00:00Z')",
            params![&id_shanmu],
        ).unwrap();
        // 杉木仅截止日期事项 -> DATE_ONLY_NO_INTERVAL，不误报重叠
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, due_at, created_at, updated_at)
             VALUES ('clm-b2-dateonly', 'guest-local-org', 'project', ?1, 'todo', '周四截止提交访谈提纲，由我负责。', 'proposed', '2027-01-07T23:59:59+08:00', '2026-12-30T11:10:00Z', '2026-12-30T11:10:00Z')",
            params![&id_shanmu],
        ).unwrap();
    }

    // 1. 本人跨项目简报（严格离线未配模型 -> 零云端回退 + LOCAL_MODEL_UNAVAILABLE + 确定性 30 分钟冲突与双方案）
    let brief: Value = client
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

    assert_eq!(brief["inferenceLocation"]["mode"], json!("local"));
    assert_eq!(brief["inferenceLocation"]["degradedReason"], json!("LOCAL_MODEL_UNAVAILABLE"));

    let conflicts = brief["timeConflicts"].as_array().unwrap();
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0]["overlapMinutes"], json!(30));
    assert_eq!(conflicts[0]["overlapStartAt"], json!("2027-01-07T15:30:00+08:00"));
    assert_eq!(conflicts[0]["overlapEndAt"], json!("2027-01-07T16:00:00+08:00"));
    assert_eq!(conflicts[0]["goalRefCode"], json!("P1"));

    let done = brief["completedTasks"].as_array().unwrap();
    assert_eq!(done.len(), 1);
    assert_eq!(done[0]["taskId"], json!("task-t1"));
    let top = brief["topActions"].as_array().unwrap();
    assert!(!top.iter().any(|a| a["summary"].as_str().unwrap_or("").contains("提交验收清单")));

    let unverified = brief["unverifiedItems"].as_array().unwrap();
    assert!(unverified.iter().any(|u| u["reason"] == json!("DATE_ONLY_NO_INTERVAL")));

    // 2. 夹带多项目的 project_preview 必须拒绝 400 KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT
    let bad_resp = client
        .post(format!("{base}/api/knowledge-graph/personal/project-brief"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({
            "purpose": "project_preview",
            "selectedProjectIds": [&id_xinghe, &id_shanmu],
            "targetProjectId": &id_xinghe,
            "windowStartAt": "2027-01-05T00:00:00+08:00",
            "windowEndAt": "2027-01-12T00:00:00+08:00",
            "timezone": "Asia/Shanghai"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_resp.status().as_u16(), 400);

    // 3. 单项目星河可分享预览：物理零包含杉木 B1 与个人目标 P1，且带「建议」标记
    let preview: Value = client
        .post(format!("{base}/api/knowledge-graph/personal/project-brief"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({
            "purpose": "project_preview",
            "selectedProjectIds": [&id_xinghe],
            "targetProjectId": &id_xinghe,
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

    let preview_str = serde_json::to_string(&preview).unwrap();
    assert!(!preview_str.contains("杉木"));
    assert!(!preview_str.contains("clm-p1"));
    assert!(!preview_str.contains("clm-b1"));
    assert!(preview["previewDraftText"].as_str().unwrap_or("").contains("建议"));

    handle.shutdown().await;
}
