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
            "wsx-pb14-{tag}-{}",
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
async fn pb14_compares_multi_project_evidence_preserving_counter_evidence_homonyms_gaps_and_budget() {
    let ws = TempWorkspace::new("compare");
    let handle = start_gateway(ws.config()).await.expect("start gateway");
    let base = handle.url.clone();
    let client = reqwest::Client::new();

    let create_proj = |org_id: &'static str, name: &'static str| {
        let client = client.clone();
        let base = base.clone();
        async move {
            let v: Value = client
                .post(format!("{base}/api/projects"))
                .header("Authorization", "Bearer guest-local-offline")
                .json(&json!({ "orgId": org_id, "name": name, "kind": "general", "blueprintVersionId": null }))
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            v["id"].as_str().unwrap().to_string()
        }
    };

    let id_xinghe = create_proj("guest-local-org", "星河项目").await;
    let id_shanmu = create_proj("guest-local-org", "杉木项目").await;
    let id_empty = create_proj("guest-local-org", "空项目").await;
    let id_overbudget = create_proj("guest-local-org", "超预算项目").await;
    let id_disabled = create_proj("guest-local-org", "已关来源项目").await;
    let id_other_org = create_proj("other-org-beta", "异组织机密项目").await;

    // 关闭 id_disabled 的 chat AI 来源开关
    client
        .put(format!("{base}/api/projects/{id_disabled}/ai-settings"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({ "allowedSources": ["whiteboard"] }))
        .send()
        .await
        .unwrap();

    // 在星河与杉木分别写入同名人物「张伟」及带原话引用、反证的结论
    {
        let conn = Connection::open(ws.db_path()).expect("open sqlite");
        conn.execute(
            "INSERT INTO local_kg_objects (id, org_id, scope_kind, scope_id, object_kind, name, aliases_json, created_by, created_at, updated_at)
             VALUES (?1, 'guest-local-org', 'project', ?2, 'person', '张伟', '[\"星河客户负责人\"]', 'human', '2026-12-29T09:00:00Z', '2026-12-29T09:00:00Z')",
            params!["obj-xh-zw", &id_xinghe],
        ).unwrap();
        conn.execute(
            "INSERT INTO local_kg_objects (id, org_id, scope_kind, scope_id, object_kind, name, aliases_json, created_by, created_at, updated_at)
             VALUES (?1, 'guest-local-org', 'project', ?2, 'person', '张伟', '[\"杉木外部受访者\"]', 'human', '2026-12-29T10:00:00Z', '2026-12-29T10:00:00Z')",
            params!["obj-sm-zw", &id_shanmu],
        ).unwrap();

        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, about_object_ids_json, supporting_count, contradicting_count, source_kind, source_ref, source_excerpt, created_at, updated_at)
             VALUES ('clm-xh-1', 'guest-local-org', 'project', ?1, 'decision', '张伟确认星河验收改到周四 15:00-16:00', 'accepted', '[\"obj-xh-zw\"]', 1, 1, 'chat_message', 'msg-xh-1', '周二纪要：张伟确认改到周四 15:00-16:00', '2026-12-29T09:10:00Z', '2026-12-29T09:10:00Z')",
            params![&id_xinghe],
        ).unwrap();
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, about_object_ids_json, supporting_count, contradicting_count, source_kind, source_ref, source_excerpt, created_at, updated_at)
             VALUES ('clm-xh-contra', 'guest-local-org', 'project', ?1, 'decision', '张伟询问星河验收能否推迟到周五', 'contested', '[\"obj-xh-zw\"]', 1, 0, 'chat_message', 'msg-xh-2', '周三追记：张伟询问能否推迟到周五', '2026-12-30T03:00:00Z', '2026-12-30T03:00:00Z')",
            params![&id_xinghe],
        ).unwrap();
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, about_object_ids_json, supporting_count, contradicting_count, source_kind, source_ref, source_excerpt, created_at, updated_at)
             VALUES ('clm-sm-1', 'guest-local-org', 'project', ?1, 'todo', '周四 15:30-16:30 访谈杉木受访者张伟', 'proposed', '[\"obj-sm-zw\"]', 1, 0, 'chat_message', 'msg-sm-1', '周四 15:30-16:30 主持张伟访谈', '2026-12-29T11:00:00Z', '2026-12-29T11:00:00Z')",
            params![&id_shanmu],
        ).unwrap();
        conn.execute(
            "INSERT INTO local_kg_claims (id, org_id, scope_kind, scope_id, claim_kind, statement, status, about_object_ids_json, supporting_count, contradicting_count, source_kind, source_ref, source_excerpt, created_at, updated_at)
             VALUES ('clm-dis-1', 'guest-local-org', 'project', ?1, 'decision', '关闭来源项目的历史周四记录不应泄露', 'accepted', '[]', 1, 0, 'chat_message', 'msg-dis-1', '历史记录', '2026-12-20T09:00:00Z', '2026-12-20T09:00:00Z')",
            params![&id_disabled],
        ).unwrap();
    }

    let resp: Value = client
        .post(format!("{base}/api/knowledge-graph/personal/project-evidence/compare"))
        .header("Authorization", "Bearer guest-local-offline")
        .json(&json!({
            "selectedProjectIds": [
                id_xinghe,
                id_shanmu,
                id_empty,
                id_overbudget,
                id_disabled,
                id_other_org,
                "nonexistent-proj"
            ],
            "query": "张伟 周四 15:00",
            "maxProjectsPerCall": 3
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    // 预算 = 3：前三个合法项目进入 coveredProjects，第 4 个合法项目进入 unprocessedProjects
    let covered_ids: Vec<&str> = resp["coveredProjects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["projectId"].as_str().unwrap())
        .collect();
    assert_eq!(covered_ids, vec![id_xinghe.as_str(), id_shanmu.as_str(), id_empty.as_str()]);

    let unprocessed_ids: Vec<&str> = resp["unprocessedProjects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["projectId"].as_str().unwrap())
        .collect();
    assert_eq!(unprocessed_ids, vec![id_overbudget.as_str()]);
    assert!(resp["truncationNotice"].as_str().unwrap().contains("1"));

    // 同名「张伟」绝不自动合并
    let entities = resp["entities"].as_array().unwrap();
    assert_eq!(entities.len(), 2);
    assert!(entities.iter().all(|e| e["hasCrossProjectHomonym"] == json!(true)));
    assert_ne!(entities[0]["scopedEntityKey"], entities[1]["scopedEntityKey"]);

    // 保留反证与原话锚点，关闭来源项目的历史结论零返回
    let claim_ids: Vec<&str> = resp["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["claimId"].as_str().unwrap())
        .collect();
    assert!(claim_ids.contains(&"clm-xh-1"));
    assert!(claim_ids.contains(&"clm-xh-contra"));
    assert!(claim_ids.contains(&"clm-sm-1"));
    assert!(!claim_ids.contains(&"clm-dis-1"));

    // 空项目明示缺口
    let gap_projects: Vec<&str> = resp["gaps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|g| g["projectId"].as_str().unwrap())
        .collect();
    assert!(gap_projects.contains(&id_empty.as_str()));

    // 异组织与不存在项目零出现
    let raw = serde_json::to_string(&resp).unwrap();
    assert!(!raw.contains(&id_other_org));
    assert!(!raw.contains("异组织机密项目"));
    assert!(!raw.contains("nonexistent-proj"));

    handle.shutdown().await;
}
