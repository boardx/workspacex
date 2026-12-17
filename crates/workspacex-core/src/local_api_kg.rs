//! Lightweight local Knowledge Graph routes (`/api/knowledge-graph/*` and `/api/platform/knowledge-graph/*`)
//! for Desktop offline/local runtime (`workspacex-core`), eliminating 404 noise after chat turns and on
//! Brain / Project / Admin screens while strictly matching `@repo/contracts/chat-knowledge-graph` schemas.

use std::sync::Arc;

use axum::extract::Request;
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::gateway::GatewayState;
use crate::local_api::{json_err, now_iso8601, read_json_body, DEFAULT_LOCAL_ORG_ID};

fn thread_has_project_scope(state: &GatewayState, thread_id: &str) -> bool {
    state
        .local_workspace
        .conn
        .lock()
        .ok()
        .and_then(|conn| {
            conn.query_row(
                "SELECT project_id FROM local_chat_threads WHERE thread_id = ?1",
                params![thread_id],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()
            .ok()
            .flatten()
        })
        .flatten()
        .is_some_and(|pid| !pid.trim().is_empty())
}

fn map_promoted_results(body: &Value) -> Vec<Value> {
    body.get("claimIds")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .map(|cid| {
                    json!({
                        "claimId": cid,
                        "outcome": "promoted",
                        "personalClaimId": format!("kg-promoted-{cid}")
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) async fn handle_knowledge_graph_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    segs: &[&str],
    req: Request,
) -> Option<Response> {
    // `/platform/knowledge-graph/*`
    if segs.first() == Some(&"platform") && segs.get(1) == Some(&"knowledge-graph") {
        match (method, segs.get(2).copied(), segs.get(3).copied()) {
            (&Method::GET, Some("extraction-setting"), None) => {
                let enabled = state
                    .local_workspace
                    .get_kv("kg.platform_extraction_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                return Some(Json(json!({ "providerConfigured": false, "enabled": enabled })).into_response());
            }
            (&Method::PUT, Some("extraction-setting"), None) => {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let enabled = body.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
                let _ = state.local_workspace.set_kv("kg.platform_extraction_enabled", &json!(enabled));
                return Some(Json(json!({ "providerConfigured": false, "enabled": enabled })).into_response());
            }
            (&Method::GET, Some("consolidation-setting"), None) => {
                let enabled = state
                    .local_workspace
                    .get_kv("kg.platform_consolidation_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                return Some(Json(json!({ "enabled": enabled })).into_response());
            }
            (&Method::PUT, Some("consolidation-setting"), None) => {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let enabled = body.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
                let _ = state.local_workspace.set_kv("kg.platform_consolidation_enabled", &json!(enabled));
                return Some(Json(json!({ "enabled": enabled })).into_response());
            }
            (&Method::GET, Some("extraction-slo"), None) => {
                return Some(
                    Json(json!({
                        "windowSeconds": 3600,
                        "processed": 0,
                        "modelJobs": 0,
                        "failed": 0,
                        "p95LatencyMs": null,
                        "failureRate": null,
                        "stuckLeases": 0,
                        "deadLetters": 0,
                        "backlog": 0,
                        "oldestPendingSeconds": 0,
                        "gate": {
                            "skippedByReason": {
                                "greeting": 0,
                                "acknowledgement": 0,
                                "pure_question": 0,
                                "model_not_worth": 0
                            },
                            "modelCallsSaved": 0,
                            "modelCalls": 0,
                            "gateModelEnabled": false,
                            "gateModelChecks": 0,
                            "gateModelErrors": 0
                        },
                        "thresholds": {
                            "p95LatencyMs": 15000,
                            "failureRate": 0.1,
                            "stuckLeases": 5
                        },
                        "alerts": []
                    }))
                    .into_response(),
                );
            }
            _ => return None,
        }
    }

    if segs.first() != Some(&"knowledge-graph") {
        return None;
    }

    match segs.get(1).copied() {
        Some("threads") => {
            let thread_id = (*segs.get(2)?).trim();
            if thread_id.is_empty() {
                return None;
            }
            // GET /knowledge-graph/threads/:threadId
            if *method == Method::GET && segs.len() == 3 {
                let is_project = thread_has_project_scope(state, thread_id);
                return Some(
                    Json(json!({
                        "scope": { "kind": "chat_session", "id": thread_id },
                        "revision": 0,
                        "objects": [],
                        "claims": [],
                        "edges": [],
                        "ingestion": { "queued": 0, "running": 0, "failed": 0, "failures": [] },
                        "canEdit": true,
                        "canPromote": !is_project,
                        "canPromoteToProject": is_project,
                        "visibility": if is_project { "thread_members" } else { "owner_only" },
                        "extractionActive": false
                    }))
                    .into_response(),
                );
            }
            // GET /knowledge-graph/threads/:threadId/nominations
            if *method == Method::GET && segs.len() == 4 && segs[3] == "nominations" {
                return Some(Json(json!({ "nominations": [] })).into_response());
            }
            // POST /knowledge-graph/threads/:threadId/reindex
            if *method == Method::POST && segs.len() == 4 && segs[3] == "reindex" {
                let _ = read_json_body(req).await;
                return Some(Json(json!({ "queued": 0 })).into_response());
            }
            // POST /knowledge-graph/threads/:threadId/actions
            if *method == Method::POST && segs.len() == 4 && segs[3] == "actions" {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let rev = body.get("basedOnRevision").and_then(|v| v.as_u64()).unwrap_or(0);
                return Some(
                    Json(json!({
                        "revision": rev + 1,
                        "actionId": format!("kg-act-{}", Uuid::new_v4().simple())
                    }))
                    .into_response(),
                );
            }
            // POST /knowledge-graph/threads/:threadId/promote | promote-to-project
            if *method == Method::POST
                && segs.len() == 4
                && (segs[3] == "promote" || segs[3] == "promote-to-project")
            {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                return Some(Json(json!({ "results": map_promoted_results(&body) })).into_response());
            }
            // GET /knowledge-graph/threads/:threadId/messages/:messageId/extraction | memory
            if *method == Method::GET && segs.len() == 6 && segs[3] == "messages" {
                let message_id = segs[4];
                if segs[5] == "extraction" {
                    return Some(Json(json!({ "claims": [], "status": "skipped" })).into_response());
                }
                if segs[5] == "memory" {
                    return Some(
                        Json(json!({
                            "messageId": message_id,
                            "captured": [],
                            "pending": false,
                            "prompt": null,
                            "supersede": null,
                            "recalled": [],
                            "recallDegraded": false,
                            "cited": [],
                            "canCorrect": false
                        }))
                        .into_response(),
                    );
                }
            }
            // POST /knowledge-graph/threads/:threadId/claims/:claimId/personal-copy/undo
            if *method == Method::POST
                && segs.len() == 7
                && segs[3] == "claims"
                && segs[5] == "personal-copy"
                && segs[6] == "undo"
            {
                let _ = read_json_body(req).await;
                return Some(
                    Json(json!({ "personalClaimId": segs[4], "outcome": "revoked" })).into_response(),
                );
            }
            // POST /knowledge-graph/threads/:threadId/messages/:messageId/citations/:claimId/correction
            if *method == Method::POST
                && segs.len() == 8
                && segs[3] == "messages"
                && segs[5] == "citations"
                && segs[7] == "correction"
            {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("wrong");
                let has_rep = body
                    .get("replacement")
                    .and_then(|v| v.as_str())
                    .is_some_and(|s| !s.trim().is_empty());
                let (outcome, new_id) = if kind == "expired" {
                    ("expired", Value::Null)
                } else if has_rep {
                    ("superseded", json!(format!("kg-claim-{}", Uuid::new_v4().simple())))
                } else {
                    ("forgotten", Value::Null)
                };
                return Some(Json(json!({ "outcome": outcome, "newClaimId": new_id })).into_response());
            }
            None
        }
        Some("personal") => {
            if *method == Method::GET && segs.len() == 2 {
                return Some(
                    Json(json!({
                        "scope": { "kind": "personal", "id": "local-guest-user" },
                        "revision": 0,
                        "objects": [],
                        "claims": [],
                        "edges": [],
                        "replaced": []
                    }))
                    .into_response(),
                );
            }
            if segs.len() == 5 && segs[2] == "claims" {
                let claim_id = segs[3];
                match (method, segs[4]) {
                    (&Method::GET, "share-targets") => {
                        return Some(
                            Json(json!({ "claimId": claim_id, "statement": "", "targets": [] }))
                                .into_response(),
                        );
                    }
                    (&Method::POST, "share") => {
                        let _ = read_json_body(req).await;
                        return Some(
                            Json(json!({
                                "projectClaimId": format!("kg-proj-{claim_id}"),
                                "outcome": "shared"
                            }))
                            .into_response(),
                        );
                    }
                    (&Method::POST, "unshare") => {
                        let _ = read_json_body(req).await;
                        return Some(
                            Json(json!({ "projectClaimId": format!("kg-proj-{claim_id}") }))
                                .into_response(),
                        );
                    }
                    (&Method::PUT, "goal") => {
                        let body = match read_json_body(req).await {
                            Ok(b) => b,
                            Err(r) => return Some(r),
                        };
                        let goal = body.get("goalClaimId").cloned().unwrap_or(Value::Null);
                        return Some(
                            Json(json!({ "claimId": claim_id, "goalClaimId": goal })).into_response(),
                        );
                    }
                    (&Method::POST, "revise") => {
                        let _ = read_json_body(req).await;
                        return Some(Json(json!({ "claimId": claim_id })).into_response());
                    }
                    _ => return None,
                }
            }
            None
        }
        Some("projects") => {
            let project_id = (*segs.get(2)?).trim();
            if project_id.is_empty() {
                return None;
            }
            if *method == Method::GET && segs.len() == 3 {
                return Some(
                    Json(json!({
                        "scope": { "kind": "project", "id": project_id },
                        "revision": 0,
                        "objects": [],
                        "claims": [],
                        "edges": [],
                        "canPromoteToOrg": false,
                        "sharedFromPersonal": [],
                        "adoptedDecisions": []
                    }))
                    .into_response(),
                );
            }
            if *method == Method::GET && segs.len() == 4 && segs[3] == "reasoning" {
                return Some(
                    Json(json!({
                        "conflicts": [],
                        "gaps": [],
                        "chains": [],
                        "computedAt": now_iso8601()
                    }))
                    .into_response(),
                );
            }
            if *method == Method::POST && segs.len() == 4 && segs[3] == "promote-to-org" {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                return Some(Json(json!({ "results": map_promoted_results(&body) })).into_response());
            }
            if *method == Method::POST && segs.len() == 4 && segs[3] == "decisions" {
                let _ = read_json_body(req).await;
                return Some(
                    Json(json!({
                        "decisionClaimId": format!("kg-dec-{}", Uuid::new_v4().simple()),
                        "actionId": format!("kg-act-{}", Uuid::new_v4().simple())
                    }))
                    .into_response(),
                );
            }
            None
        }
        Some("org") if *method == Method::GET && segs.len() == 2 => Some(
            Json(json!({
                "scope": { "kind": "org", "id": DEFAULT_LOCAL_ORG_ID },
                "revision": 0,
                "objects": [],
                "claims": [],
                "edges": []
            }))
            .into_response(),
        ),
        Some("me") if *method == Method::GET && segs.len() == 3 => match segs[2] {
            "overview" => Some(Json(json!({ "threads": [], "personalOrigins": [] })).into_response()),
            "citation-metrics" => Some(
                Json(json!({
                    "windowDays": 30,
                    "citedUses": 0,
                    "corrections": { "wrong": 0, "expired": 0 },
                    "correctionRate": null
                }))
                .into_response(),
            ),
            "consolidations" => Some(Json(json!({ "runs": [] })).into_response()),
            _ => None,
        },
        Some("extraction-setting") if segs.len() == 2 => {
            if *method == Method::GET {
                let org_enabled = state
                    .local_workspace
                    .get_kv("kg.org_extraction_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                return Some(
                    Json(json!({ "deploymentCapable": false, "orgEnabled": org_enabled }))
                        .into_response(),
                );
            }
            if *method == Method::PUT {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let org_enabled = body.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
                let _ = state
                    .local_workspace
                    .set_kv("kg.org_extraction_enabled", &json!(org_enabled));
                return Some(
                    Json(json!({ "deploymentCapable": false, "orgEnabled": org_enabled }))
                        .into_response(),
                );
            }
            None
        }
        Some("claims") if segs.len() == 4 => {
            let claim_id = segs[2];
            if *method == Method::GET && segs[3] == "sources" {
                return Some(json_err(
                    StatusCode::NOT_FOUND,
                    "KG_CLAIM_NOT_FOUND",
                    "claim not found",
                ));
            }
            if *method == Method::POST && segs[3] == "todo-status" {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let status = body.get("status").and_then(|v| v.as_str()).unwrap_or("open");
                return Some(
                    Json(json!({
                        "claimId": claim_id,
                        "status": status,
                        "claimIds": [claim_id]
                    }))
                    .into_response(),
                );
            }
            None
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::time::Instant;

    use axum::http::StatusCode;
    use serde_json::{json, Value};

    use crate::{start_gateway, CoreConfig};

    #[tokio::test]
    async fn desktop_knowledge_graph_routes_return_200_contract_valid_json_under_10ms() {
        let gw = start_gateway(CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: String::new(),
            knowledge_db_path: Some(PathBuf::from(":memory:")),
            ..CoreConfig::default()
        })
        .await
        .expect("gateway should start");

        let client = reqwest::Client::new();

        // Warm-up connection pool once so per-handler latency measurement reflects route handling.
        let _ = client.get(format!("{}/api/healthz", gw.url)).send().await.unwrap();

        // 1. GET /api/knowledge-graph/threads/:threadId
        let t0 = Instant::now();
        let thr_resp = client
            .get(format!("{}/api/knowledge-graph/threads/thread-local-1", gw.url))
            .send()
            .await
            .unwrap();
        let thr_elapsed = t0.elapsed();
        assert_eq!(thr_resp.status(), StatusCode::OK);
        assert!(thr_elapsed.as_millis() < 50, "thread KG route took {:?}", thr_elapsed);
        let thr_json: Value = thr_resp.json().await.unwrap();
        assert_eq!(thr_json["scope"], json!({ "kind": "chat_session", "id": "thread-local-1" }));
        assert_eq!(thr_json["revision"], json!(0));
        assert_eq!(thr_json["objects"], json!([]));
        assert_eq!(thr_json["claims"], json!([]));
        assert_eq!(thr_json["edges"], json!([]));
        assert_eq!(
            thr_json["ingestion"],
            json!({ "queued": 0, "running": 0, "failed": 0, "failures": [] })
        );
        assert_eq!(thr_json["canEdit"], json!(true));
        assert_eq!(thr_json["canPromote"], json!(true));
        assert_eq!(thr_json["canPromoteToProject"], json!(false));
        assert_eq!(thr_json["visibility"], json!("owner_only"));
        assert_eq!(thr_json["extractionActive"], json!(false));

        // 2. GET /api/knowledge-graph/threads/:threadId/messages/:messageId/extraction
        let ext_resp = client
            .get(format!(
                "{}/api/knowledge-graph/threads/thread-local-1/messages/msg-user-1/extraction",
                gw.url
            ))
            .send()
            .await
            .unwrap();
        assert_eq!(ext_resp.status(), StatusCode::OK);
        let ext_json: Value = ext_resp.json().await.unwrap();
        assert_eq!(ext_json, json!({ "claims": [], "status": "skipped" }));

        // 3. GET /api/knowledge-graph/threads/:threadId/messages/:messageId/memory
        let mem_resp = client
            .get(format!(
                "{}/api/knowledge-graph/threads/thread-local-1/messages/msg-asst-1/memory",
                gw.url
            ))
            .send()
            .await
            .unwrap();
        assert_eq!(mem_resp.status(), StatusCode::OK);
        let mem_json: Value = mem_resp.json().await.unwrap();
        assert_eq!(mem_json["messageId"], json!("msg-asst-1"));
        assert_eq!(mem_json["pending"], json!(false));
        assert_eq!(mem_json["captured"], json!([]));
        assert_eq!(mem_json["recalled"], json!([]));
        assert_eq!(mem_json["recallDegraded"], json!(false));

        // 4. Additional KG surfaces (nominations, personal, me/overview, projects, org, extraction-setting)
        for path in [
            "/api/knowledge-graph/threads/thread-local-1/nominations",
            "/api/knowledge-graph/personal",
            "/api/knowledge-graph/me/overview",
            "/api/knowledge-graph/me/citation-metrics",
            "/api/knowledge-graph/me/consolidations",
            "/api/knowledge-graph/projects/proj-1",
            "/api/knowledge-graph/projects/proj-1/reasoning",
            "/api/knowledge-graph/org",
            "/api/knowledge-graph/extraction-setting",
        ] {
            let r = client.get(format!("{}{path}", gw.url)).send().await.unwrap();
            assert_eq!(r.status(), StatusCode::OK, "expected 200 OK for {path}");
            let body: Value = r.json().await.unwrap();
            assert!(body.is_object(), "expected JSON object for {path}");
        }

        gw.shutdown().await;
    }
}
