use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::Query;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::get;
use axum::{Json, Router};
use futures_util::future::join_all;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use workspacex_core::shadow_router::{
    build_shadow_router, DiffKind, RoutingMode, ShadowCanaryRouter, ShadowConfig,
    ShadowMetricsSnapshot,
};

async fn spawn_axum(router: Router) -> (SocketAddr, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    (addr, handle)
}

fn test_client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().build().unwrap()
}

#[tokio::test]
async fn shadow_compare_100_concurrent_requests_zero_diff_and_forwarding() {
    // Mock NestJS primary server
    let primary_router = Router::new().route(
        "/canvas/templates",
        get(
            |Query(q): Query<HashMap<String, String>>, headers: HeaderMap| async move {
                let auth = headers
                    .get("authorization")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                let category = q.get("category").cloned().unwrap_or_default();
                let page = q.get("page").cloned().unwrap_or_else(|| "1".to_string());
                Json(json!({
                    "templates": [
                        {
                            "id": "tpl-swot-001",
                            "title": "SWOT Analysis",
                            "category": category,
                            "page": page,
                            "tags": ["strategy", "planning"]
                        },
                        {
                            "id": "tpl-kanban-002",
                            "title": "Kanban Board",
                            "category": category,
                            "page": page,
                            "tags": ["agile"]
                        }
                    ],
                    "authEcho": auth,
                    "serverTimestamp": "2026-12-14T08:00:00.001Z"
                }))
            },
        ),
    );

    // Mock Rust pg-pilot shadow server (identical payload except volatile serverTimestamp)
    let shadow_router = Router::new().route(
        "/canvas/templates",
        get(
            |Query(q): Query<HashMap<String, String>>, headers: HeaderMap| async move {
                let auth = headers
                    .get("authorization")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                let category = q.get("category").cloned().unwrap_or_default();
                let page = q.get("page").cloned().unwrap_or_else(|| "1".to_string());
                Json(json!({
                    "templates": [
                        {
                            "id": "tpl-swot-001",
                            "title": "SWOT Analysis",
                            "category": category,
                            "page": page,
                            "tags": ["strategy", "planning"]
                        },
                        {
                            "id": "tpl-kanban-002",
                            "title": "Kanban Board",
                            "category": category,
                            "page": page,
                            "tags": ["agile"]
                        }
                    ],
                    "authEcho": auth,
                    "serverTimestamp": "2026-12-14T08:00:00.999Z"
                }))
            },
        ),
    );

    let (primary_addr, primary_task) = spawn_axum(primary_router).await;
    let (shadow_addr, shadow_task) = spawn_axum(shadow_router).await;

    let config = ShadowConfig::new(
        format!("http://{primary_addr}"),
        format!("http://{shadow_addr}"),
        RoutingMode::ShadowCompare,
    )
    .with_sample_rate(1.0)
    .with_shadow_timeout_ms(2000)
    .with_ignored_json_fields(vec!["serverTimestamp".to_string()]);

    let state = Arc::new(ShadowCanaryRouter::new(config));
    let (proxy_addr, proxy_task) = spawn_axum(build_shadow_router(Arc::clone(&state))).await;

    let client = test_client();
    let mut tasks = Vec::with_capacity(100);
    for i in 0..100usize {
        let client = client.clone();
        let url = format!("http://{proxy_addr}/canvas/templates?category=strategy&page={i}");
        let token = format!("Bearer wsx-token-{i}");
        tasks.push(tokio::spawn(async move {
            let resp = client
                .get(&url)
                .header("Authorization", &token)
                .send()
                .await
                .unwrap();
            assert_eq!(resp.status(), StatusCode::OK);
            assert_eq!(
                resp.headers()
                    .get("x-shadow-served-by")
                    .and_then(|v| v.to_str().ok()),
                Some("primary")
            );
            let body: Value = resp.json().await.unwrap();
            assert_eq!(body["authEcho"], token);
            assert_eq!(body["templates"][0]["page"], i.to_string());
        }));
    }

    for res in join_all(tasks).await {
        res.unwrap();
    }

    assert!(
        state.wait_for_shadows(Duration::from_secs(5)).await,
        "timed out waiting for async shadow tasks to drain"
    );

    let metrics: ShadowMetricsSnapshot = client
        .get(format!("http://{proxy_addr}/_shadow/metrics"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    assert_eq!(metrics.total_requests, 100);
    assert_eq!(metrics.shadow_attempted, 100);
    assert_eq!(metrics.zero_diff_matches, 100);
    assert_eq!(metrics.mismatches, 0);
    assert_eq!(metrics.shadow_errors, 0);
    assert_eq!(metrics.canary_fallbacks, 0);
    assert!(metrics.recent_mismatches.is_empty());

    proxy_task.abort();
    shadow_task.abort();
    primary_task.abort();
}

#[tokio::test]
async fn shadow_compare_detects_exact_field_and_status_diffs() {
    let primary_router = Router::new().route(
        "/canvas/templates",
        get(|| async {
            (
                StatusCode::OK,
                Json(json!({
                    "items": [
                        { "id": "tpl-1", "title": "Retrospective", "featured": true },
                        { "id": "tpl-2", "title": "Roadmap", "featured": false }
                    ]
                })),
            )
        }),
    );

    let return_404 = Arc::new(AtomicBool::new(false));
    let shadow_flag = Arc::clone(&return_404);
    let shadow_router = Router::new().route(
        "/canvas/templates",
        get(move || {
            let flag = Arc::clone(&shadow_flag);
            async move {
                if flag.load(Ordering::SeqCst) {
                    (
                        StatusCode::NOT_FOUND,
                        Json(json!({ "error": "not_found" })),
                    )
                } else {
                    (
                        StatusCode::OK,
                        Json(json!({
                            "items": [
                                { "id": "tpl-1", "title": "Retrospective (Rust Drift)" }
                            ]
                        })),
                    )
                }
            }
        }),
    );

    let (primary_addr, primary_task) = spawn_axum(primary_router).await;
    let (shadow_addr, shadow_task) = spawn_axum(shadow_router).await;

    let config = ShadowConfig::new(
        format!("http://{primary_addr}"),
        format!("http://{shadow_addr}"),
        RoutingMode::ShadowCompare,
    )
    .with_sample_rate(1.0)
    .with_shadow_timeout_ms(1000)
    .with_sync_shadow(true);

    let state = Arc::new(ShadowCanaryRouter::new(config));
    let (proxy_addr, proxy_task) = spawn_axum(build_shadow_router(Arc::clone(&state))).await;
    let client = test_client();

    // Request 1: 200 vs 200 with field/missing/array-length diffs
    let resp1 = client
        .get(format!("http://{proxy_addr}/canvas/templates?mode=drift"))
        .send()
        .await
        .unwrap();
    assert_eq!(resp1.status(), StatusCode::OK);
    let body1: Value = resp1.json().await.unwrap();
    assert_eq!(body1["items"][0]["title"], "Retrospective");

    // Request 2: 200 vs 404 status mismatch
    return_404.store(true, Ordering::SeqCst);
    let resp2 = client
        .get(format!("http://{proxy_addr}/canvas/templates?mode=status"))
        .send()
        .await
        .unwrap();
    assert_eq!(resp2.status(), StatusCode::OK);

    let metrics: ShadowMetricsSnapshot = client
        .get(format!("http://{proxy_addr}/_shadow/metrics"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    assert_eq!(metrics.total_requests, 2);
    assert_eq!(metrics.shadow_attempted, 2);
    assert_eq!(metrics.zero_diff_matches, 0);
    assert_eq!(metrics.mismatches, 2);
    assert_eq!(metrics.recent_mismatches.len(), 2);

    let first_diffs = &metrics.recent_mismatches[0].report.diffs;
    assert!(first_diffs
        .iter()
        .any(|d| d.path == "$.items[0].title" && d.kind == DiffKind::ValueMismatch));
    assert!(first_diffs
        .iter()
        .any(|d| d.path == "$.items[0].featured" && d.kind == DiffKind::MissingInShadow));
    assert!(first_diffs
        .iter()
        .any(|d| d.path == "$.items.length" && d.kind == DiffKind::ArrayLengthMismatch));

    let second_report = &metrics.recent_mismatches[1].report;
    assert_eq!(second_report.primary_status, 200);
    assert_eq!(second_report.shadow_status, 404);
    assert!(second_report
        .diffs
        .iter()
        .any(|d| d.path == "$status" && d.kind == DiffKind::StatusMismatch));

    proxy_task.abort();
    shadow_task.abort();
    primary_task.abort();
}

#[tokio::test]
async fn shadow_timeout_never_slows_primary_and_increments_shadow_errors() {
    let primary_router = Router::new().route(
        "/canvas/templates",
        get(|| async { Json(json!({ "templates": [{ "id": "fast-primary" }] })) }),
    );

    // Deliberately slow shadow upstream (500ms)
    let shadow_router = Router::new().route(
        "/canvas/templates",
        get(|| async {
            tokio::time::sleep(Duration::from_millis(500)).await;
            Json(json!({ "templates": [{ "id": "slow-shadow" }] }))
        }),
    );

    let (primary_addr, primary_task) = spawn_axum(primary_router).await;
    let (shadow_addr, shadow_task) = spawn_axum(shadow_router).await;

    let config = ShadowConfig::new(
        format!("http://{primary_addr}"),
        format!("http://{shadow_addr}"),
        RoutingMode::ShadowCompare,
    )
    .with_sample_rate(1.0)
    .with_shadow_timeout_ms(50)
    .with_sync_shadow(false);

    let state = Arc::new(ShadowCanaryRouter::new(config));
    let (proxy_addr, proxy_task) = spawn_axum(build_shadow_router(Arc::clone(&state))).await;
    let client = test_client();

    let start = Instant::now();
    let resp = client
        .get(format!("http://{proxy_addr}/canvas/templates"))
        .send()
        .await
        .unwrap();
    let elapsed = start.elapsed();

    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await.unwrap();
    assert_eq!(body["templates"][0]["id"], "fast-primary");
    assert!(
        elapsed < Duration::from_millis(250),
        "primary response was delayed by slow shadow: {:?}",
        elapsed
    );

    assert!(
        state.wait_for_shadows(Duration::from_secs(2)).await,
        "shadow timeout task did not finish within expected bound"
    );

    let metrics: ShadowMetricsSnapshot = client
        .get(format!("http://{proxy_addr}/_shadow/metrics"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    assert_eq!(metrics.total_requests, 1);
    assert_eq!(metrics.shadow_attempted, 1);
    assert_eq!(metrics.shadow_errors, 1);
    assert_eq!(metrics.zero_diff_matches, 0);
    assert_eq!(metrics.mismatches, 0);

    proxy_task.abort();
    shadow_task.abort();
    primary_task.abort();
}

#[tokio::test]
async fn canary_rust_serves_when_healthy_and_falls_back_on_503_or_connection_error() {
    let primary_router = Router::new().route(
        "/canvas/templates",
        get(
            |Query(q): Query<HashMap<String, String>>, headers: HeaderMap| async move {
                let auth = headers
                    .get("authorization")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                (
                    StatusCode::OK,
                    Json(json!({
                        "servedBy": "nestjs-primary",
                        "auth": auth,
                        "org": q.get("org").cloned().unwrap_or_default()
                    })),
                )
            },
        ),
    );

    let fail_with_503 = Arc::new(AtomicBool::new(false));
    let fail_flag = Arc::clone(&fail_with_503);
    let shadow_router = Router::new().route(
        "/canvas/templates",
        get(
            move |Query(q): Query<HashMap<String, String>>, headers: HeaderMap| {
                let flag = Arc::clone(&fail_flag);
                async move {
                    if flag.load(Ordering::SeqCst) {
                        return (
                            StatusCode::SERVICE_UNAVAILABLE,
                            Json(json!({ "error": "rust_overloaded" })),
                        );
                    }
                    let auth = headers
                        .get("authorization")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("")
                        .to_string();
                    (
                        StatusCode::OK,
                        Json(json!({
                            "servedBy": "rust-pg-pilot",
                            "auth": auth,
                            "org": q.get("org").cloned().unwrap_or_default()
                        })),
                    )
                }
            },
        ),
    );

    let (primary_addr, primary_task) = spawn_axum(primary_router).await;
    let (shadow_addr, shadow_task) = spawn_axum(shadow_router).await;

    let config = ShadowConfig::new(
        format!("http://{primary_addr}"),
        format!("http://{shadow_addr}"),
        RoutingMode::CanaryRust,
    )
    .with_shadow_timeout_ms(500);

    let state = Arc::new(ShadowCanaryRouter::new(config));
    let (proxy_addr, proxy_task) = spawn_axum(build_shadow_router(Arc::clone(&state))).await;
    let client = test_client();

    // 1. Healthy Rust canary serves directly
    let resp_healthy = client
        .get(format!("http://{proxy_addr}/canvas/templates?org=boardx"))
        .header("Authorization", "Bearer canary-jwt")
        .send()
        .await
        .unwrap();
    assert_eq!(resp_healthy.status(), StatusCode::OK);
    assert_eq!(
        resp_healthy
            .headers()
            .get("x-shadow-served-by")
            .and_then(|v| v.to_str().ok()),
        Some("canary-rust")
    );
    let body_healthy: Value = resp_healthy.json().await.unwrap();
    assert_eq!(body_healthy["servedBy"], "rust-pg-pilot");
    assert_eq!(body_healthy["auth"], "Bearer canary-jwt");
    assert_eq!(body_healthy["org"], "boardx");

    // 2. Rust returns 503 -> transparent fallback to NestJS primary
    fail_with_503.store(true, Ordering::SeqCst);
    let resp_503_fallback = client
        .get(format!("http://{proxy_addr}/canvas/templates?org=boardx"))
        .header("Authorization", "Bearer canary-jwt")
        .send()
        .await
        .unwrap();
    assert_eq!(resp_503_fallback.status(), StatusCode::OK);
    assert_eq!(
        resp_503_fallback
            .headers()
            .get("x-shadow-served-by")
            .and_then(|v| v.to_str().ok()),
        Some("primary-fallback")
    );
    let body_503_fallback: Value = resp_503_fallback.json().await.unwrap();
    assert_eq!(body_503_fallback["servedBy"], "nestjs-primary");
    assert_eq!(body_503_fallback["auth"], "Bearer canary-jwt");

    // 3. Rust upstream completely down (connection refused) -> transparent fallback to primary
    shadow_task.abort();
    // Bind and immediately drop a listener to guarantee a closed loopback port
    let dead_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let dead_addr = dead_listener.local_addr().unwrap();
    drop(dead_listener);

    let dead_config = ShadowConfig::new(
        format!("http://{primary_addr}"),
        format!("http://{dead_addr}"),
        RoutingMode::CanaryRust,
    )
    .with_shadow_timeout_ms(500);
    let dead_state = Arc::new(ShadowCanaryRouter::new(dead_config));
    let (dead_proxy_addr, dead_proxy_task) =
        spawn_axum(build_shadow_router(Arc::clone(&dead_state))).await;

    let resp_conn_fallback = client
        .get(format!("http://{dead_proxy_addr}/canvas/templates?org=boardx"))
        .header("Authorization", "Bearer dead-test")
        .send()
        .await
        .unwrap();
    assert_eq!(resp_conn_fallback.status(), StatusCode::OK);
    assert_eq!(
        resp_conn_fallback
            .headers()
            .get("x-shadow-served-by")
            .and_then(|v| v.to_str().ok()),
        Some("primary-fallback")
    );
    let body_conn_fallback: Value = resp_conn_fallback.json().await.unwrap();
    assert_eq!(body_conn_fallback["servedBy"], "nestjs-primary");
    assert_eq!(body_conn_fallback["auth"], "Bearer dead-test");

    let metrics: ShadowMetricsSnapshot = client
        .get(format!("http://{proxy_addr}/_shadow/metrics"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(metrics.total_requests, 2);
    assert_eq!(metrics.shadow_attempted, 2);
    assert_eq!(metrics.shadow_errors, 1);
    assert_eq!(metrics.canary_fallbacks, 1);

    let dead_metrics: ShadowMetricsSnapshot = client
        .get(format!("http://{dead_proxy_addr}/_shadow/metrics"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(dead_metrics.total_requests, 1);
    assert_eq!(dead_metrics.shadow_errors, 1);
    assert_eq!(dead_metrics.canary_fallbacks, 1);

    dead_proxy_task.abort();
    proxy_task.abort();
    primary_task.abort();
}
