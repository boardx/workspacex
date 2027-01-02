use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use reqwest::StatusCode;
use serde_json::{json, Value};
use workspacex_core::{start_gateway, CoreConfig};

fn temp_pb07_dir(label: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "wsx-pb07-core-{label}-{}-{nanos}",
        std::process::id()
    ));
    std::fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

#[tokio::test]
async fn pb07_overview_pipeline_status_idempotent_extraction_and_closed_switch_enforced() {
    let temp_dir = temp_pb07_dir("pipeline");
    let cfg = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        web_upstream: None,
        static_web_dir: None,
        knowledge_db_path: Some(temp_dir.join("knowledge.sqlite")),
        policy_path: Some(temp_dir.join("model-routing.json")),
        models_dir: Some(temp_dir.join("models")),
        update_download_dir: Some(temp_dir.join("updates")),
        web_hotfix_data_dir: Some(temp_dir.join("hotfix")),
        ..CoreConfig::default()
    };

    let gw = start_gateway(cfg).await.expect("start gateway");

    let client = reqwest::Client::new();

    // 1. /api/knowledge-graph/me/overview returns pipelineStatus with active switches and zero cloud fallback
    let ov1: Value = client
        .get(format!("{}/api/knowledge-graph/me/overview", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(ov1["pipelineStatus"]["extraction"]["providerConfigured"], true);
    assert_eq!(ov1["pipelineStatus"]["extraction"]["deploymentEnabled"], true);
    assert_eq!(ov1["pipelineStatus"]["extraction"]["orgEnabled"], true);
    assert_eq!(ov1["pipelineStatus"]["extraction"]["active"], true);
    assert_eq!(ov1["pipelineStatus"]["cloudFallbackAllowed"], false);

    // 2. Ingesting the exact same message 3 times is idempotent (0 extra rows on runs 2 & 3)
    let ingest_body = json!({
        "scopeKind": "chat_session",
        "scopeId": "thr-pb07-idem",
        "sourceKind": "chat_message",
        "sourceRef": "msg-pb07-idem-1",
        "text": "我们决定把星河项目的客户验收改到周四15:00到16:00，由我主持。",
        "useLlm": false
    });
    for _ in 0..3 {
        let r = client
            .post(format!("{}/api/knowledge-graph/edge/ingest", gw.url))
            .json(&ingest_body)
            .send()
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK);
    }

    let thr_kg: Value = client
        .get(format!("{}/api/knowledge-graph/threads/thr-pb07-idem", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let count_after_3 = thr_kg["claims"].as_array().map(|a| a.len()).unwrap_or(0);
    assert!(count_after_3 >= 1, "expected at least 1 extracted claim");

    let r4 = client
        .post(format!("{}/api/knowledge-graph/edge/ingest", gw.url))
        .json(&ingest_body)
        .send()
        .await
        .unwrap();
    assert_eq!(r4.status(), StatusCode::OK);
    let thr_kg_again: Value = client
        .get(format!("{}/api/knowledge-graph/threads/thr-pb07-idem", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        thr_kg_again["claims"].as_array().map(|a| a.len()).unwrap_or(0),
        count_after_3,
        "repeated ingestion of same message must add 0 rows"
    );

    // 3. Turning OFF org extraction switch is never bypassed
    let disable_res = client
        .put(format!("{}/api/knowledge-graph/extraction-setting", gw.url))
        .json(&json!({ "enabled": false }))
        .send()
        .await
        .unwrap();
    assert_eq!(disable_res.status(), StatusCode::OK);

    let ov2: Value = client
        .get(format!("{}/api/knowledge-graph/me/overview", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(ov2["pipelineStatus"]["extraction"]["orgEnabled"], false);
    assert_eq!(ov2["pipelineStatus"]["extraction"]["active"], false);

    let gated_res: Value = client
        .post(format!("{}/api/knowledge-graph/edge/ingest", gw.url))
        .json(&json!({
            "scopeKind": "chat_session",
            "scopeId": "thr-pb07-disabled",
            "sourceKind": "chat_message",
            "sourceRef": "msg-pb07-disabled-1",
            "text": "我们决定把杉木项目的访谈改到周五上午十点，由我主持。",
            "useLlm": false
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(gated_res["gated"], true);
    assert_eq!(gated_res["reason"], "extraction_disabled");

    let thr_disabled: Value = client
        .get(format!("{}/api/knowledge-graph/threads/thr-pb07-disabled", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        thr_disabled["claims"].as_array().map(|a| a.len()).unwrap_or(0),
        0,
        "closed org extraction switch must never be bypassed"
    );

    gw.shutdown().await;
    let _ = std::fs::remove_dir_all(&temp_dir);
}
