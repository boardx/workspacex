use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use axum::http::{header, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use uuid::Uuid;
use workspacex_core::models::{catalog_english_meta, CATALOG};
use workspacex_core::{start_gateway, CoreConfig};

struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    fn new(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "wsx-r18-brain-{tag}-{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(root.join("models")).expect("create temp models dir");
        Self { root }
    }

    fn config(&self, ollama_url: Option<String>) -> CoreConfig {
        CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: String::new(),
            web_upstream: None,
            static_web_dir: None,
            models_dir: Some(self.root.join("models")),
            knowledge_db_path: Some(self.root.join("knowledge.sqlite")),
            policy_path: Some(self.root.join("model-routing.json")),
            ollama_base_url: ollama_url,
            ..CoreConfig::default()
        }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn contains_cjk(s: &str) -> bool {
    s.chars().any(|c| {
        ('\u{3400}'..='\u{4DBF}').contains(&c)
            || ('\u{4E00}'..='\u{9FFF}').contains(&c)
            || ('\u{F900}'..='\u{FAFF}').contains(&c)
    })
}

fn assert_exact_keys(obj: &Value, expected: &[&str], label: &str) {
    let map = obj
        .as_object()
        .unwrap_or_else(|| panic!("{label} must be a JSON object, got: {obj}"));
    let actual: BTreeSet<&str> = map.keys().map(String::as_str).collect();
    let want: BTreeSet<&str> = expected.iter().copied().collect();
    assert_eq!(actual, want, "{label} .strict() key mismatch");
}

fn sample_evidence(asset_id: &str, excerpt: &str) -> Value {
    json!({
        "sourceKind": "interview_segment",
        "assetId": asset_id,
        "assetRev": 1,
        "spanLocator": "00:01:15-00:02:00",
        "sha256Checksum": "1111111111111111111111111111111111111111111111111111111111111111",
        "excerptPreview": excerpt,
        "revokedAt": null
    })
}

#[tokio::test]
async fn bilingual_model_catalog_status_preserves_zh_default_and_localizes_explicit_en() {
    assert_eq!(CATALOG.len(), 8);
    for item in CATALOG {
        let (name_en, cat_en, desc_en, tier_en) = catalog_english_meta(item.id);
        for field in [name_en, cat_en, desc_en, tier_en] {
            assert!(!field.is_empty(), "empty English meta for {}", item.id);
            assert!(
                !contains_cjk(field),
                "English metadata for {} contains CJK: {field}",
                item.id
            );
        }
    }

    let ws = TempWorkspace::new("catalog-i18n");
    // Seed one installed pack (`u2netp`) and one paused `.part` pack (`depth-anything-v2-small`)
    let u2_dir = ws.root.join("models").join("u2netp");
    fs::create_dir_all(&u2_dir).unwrap();
    fs::write(u2_dir.join("u2netp.onnx"), vec![1u8; 64]).unwrap();
    fs::write(u2_dir.join(".complete.json"), "{}").unwrap();

    let depth_dir = ws.root.join("models").join("depth-anything-v2-small");
    fs::create_dir_all(&depth_dir).unwrap();
    fs::write(depth_dir.join("model.onnx.part"), vec![2u8; 128]).unwrap();

    let gw = start_gateway(ws.config(None)).await.unwrap();
    let client = reqwest::Client::new();

    // 1. Default request (no headers / no locale param) preserves Chinese fields AND exposes *En fields
    let zh_default: Value = client
        .get(format!("{}/_core/models/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let zh_cat = zh_default["catalog"].as_array().unwrap();
    assert_eq!(zh_cat.len(), 8);
    for entry in zh_cat {
        assert!(!entry["nameEn"].as_str().unwrap_or("").is_empty());
        assert!(!contains_cjk(entry["categoryLabelEn"].as_str().unwrap()));
        assert!(!contains_cjk(entry["descriptionEn"].as_str().unwrap()));
        assert!(!contains_cjk(entry["installTierLabelEn"].as_str().unwrap()));
    }
    let zh_u2 = zh_cat.iter().find(|c| c["id"] == "u2netp").unwrap();
    assert_eq!(zh_u2["categoryLabel"], "一键去背景");
    assert_eq!(zh_u2["currentFile"], "已安装就绪");
    let zh_depth = zh_cat
        .iter()
        .find(|c| c["id"] == "depth-anything-v2-small")
        .unwrap();
    assert_eq!(zh_depth["currentFile"], "已暂停 · 支持断点续传");

    // 2. Explicit English via ?locale=en, ?lang=en, Cookie workspacex-locale=en, and Accept-Language: en
    for req_builder in [
        client.get(format!("{}/_core/models/status?locale=en", gw.url)),
        client.get(format!("{}/_core/models/status?lang=en", gw.url)),
        client
            .get(format!("{}/_core/models/status", gw.url))
            .header("Cookie", "foo=1; workspacex-locale=en; bar=2"),
        client
            .get(format!("{}/_core/models/status", gw.url))
            .header("Accept-Language", "en-US,en;q=0.9"),
    ] {
        let en_res: Value = req_builder.send().await.unwrap().json().await.unwrap();
        let en_cat = en_res["catalog"].as_array().unwrap();
        assert_eq!(en_cat.len(), 8);
        for entry in en_cat {
            for k in ["name", "categoryLabel", "description", "installTierLabel", "currentFile"] {
                let s = entry[k].as_str().unwrap_or("");
                assert!(
                    !contains_cjk(s),
                    "Expected zero CJK in {k} for {} under English locale, got: {s}",
                    entry["id"]
                );
            }
        }
        let en_u2 = en_cat.iter().find(|c| c["id"] == "u2netp").unwrap();
        assert_eq!(en_u2["categoryLabel"], "One-Click Background Removal");
        assert_eq!(en_u2["currentFile"], "Installed & Ready");
        let en_depth = en_cat
            .iter()
            .find(|c| c["id"] == "depth-anything-v2-small")
            .unwrap();
        assert_eq!(en_depth["currentFile"], "Paused · Resumable");
    }

    gw.shutdown().await;
}

#[tokio::test]
async fn local_project_brain_bootstrap_presets_anti_self_review_and_sqlite_persistence() {
    let ws = TempWorkspace::new("bootstrap");
    let gw = start_gateway(ws.config(None)).await.unwrap();
    let client = reqwest::Client::new();

    // 1. Rejects self-review on bootstrap (`ownerNaturalPersonId === reviewerNaturalPersonId` -> 403 SELF_REVIEW)
    let self_rev_resp = client
        .post(format!("{}/api/projects/proj-self/brain/bootstrap", gw.url))
        .json(&json!({
            "idempotencyKey": "idem-self-1",
            "industryPackCode": "S00",
            "presetKey": "diagnostic_selection",
            "title": { "zh": "自审拦截测试", "en": "Self Review Guard Test" },
            "defaultBoundary": "joint_project_room",
            "initialAssignments": [{
                "brainStepCode": "01.1",
                "ownerUserId": "user-a",
                "ownerNaturalPersonId": "np-same-person",
                "ownerRole": "partner_consultant",
                "reviewerUserId": "user-b",
                "reviewerNaturalPersonId": "np-same-person",
                "reviewerRole": "sponsor_business_lead",
                "backupOwnerUserId": "user-backup",
                "backupRole": "frontline_backup"
            }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(self_rev_resp.status(), StatusCode::FORBIDDEN);
    let self_rev_err: Value = self_rev_resp.json().await.unwrap();
    assert_eq!(self_rev_err["errorCode"], "SELF_REVIEW");

    // 2. Verify all 4 presets (9 / 21 / 27 / 30 zero-progress steps, board-<projectId>, seq = 1)
    for (preset, expected_steps) in [
        ("diagnostic_selection", 9usize),
        ("controlled_pilot", 21usize),
        ("client_handover", 27usize),
        ("full_transformation", 30usize),
    ] {
        let pid = format!("proj-{preset}");
        let resp = client
            .post(format!("{}/api/projects/{pid}/brain/bootstrap", gw.url))
            .json(&json!({
                "idempotencyKey": format!("idem-boot-{preset}"),
                "industryPackCode": "S00",
                "presetKey": preset,
                "title": { "zh": "离线项目大脑", "en": "Offline Project Brain" },
                "defaultBoundary": "joint_project_room"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::CREATED);
        let out: Value = resp.json().await.unwrap();
        assert_exact_keys(
            &out,
            &[
                "projectId",
                "boardId",
                "planRev",
                "presetKey",
                "selectedStepCodes",
                "latestSeq",
                "bootstrappedAt",
            ],
            "bootstrapEngagement.out",
        );
        assert_eq!(out["boardId"], format!("board-{pid}"));
        assert_eq!(out["latestSeq"], 1);
        assert_eq!(out["selectedStepCodes"].as_array().unwrap().len(), expected_steps);

        let read_model: Value = client
            .get(format!("{}/api/projects/{pid}/brain", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_exact_keys(
            &read_model,
            &[
                "projectId",
                "boardId",
                "industryPackCode",
                "presetKey",
                "planRev",
                "latestSeq",
                "title",
                "activeBoundary",
                "selectedStepCodes",
                "assignments",
                "stepRuns",
                "workingActions",
                "clientSummaryRecords",
                "notes",
                "edges",
                "comments",
                "votes",
                "blockingObjections",
                "nextCursor",
            ],
            "getBrain.out",
        );
        let runs = read_model["stepRuns"].as_array().unwrap();
        assert_eq!(runs.len(), expected_steps);
        assert_eq!(runs[0]["brainStepCode"], "01.1");
        assert_eq!(runs[0]["state"], "ready");
        assert_eq!(runs[0]["attempt"], 0);
        assert!(runs[1..].iter().all(|r| r["state"] == "blocked" && r["attempt"] == 0));
    }

    gw.shutdown().await;

    // 3. Restart gateway against same SQLite workspace and verify persistence
    let gw2 = start_gateway(ws.config(None)).await.unwrap();
    let persisted: Value = client
        .get(format!("{}/api/projects/proj-full_transformation/brain", gw2.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(persisted["selectedStepCodes"].as_array().unwrap().len(), 30);
    assert_eq!(persisted["latestSeq"], 1);
    gw2.shutdown().await;
}

#[tokio::test]
async fn local_project_brain_board_commands_as_of_seq_history_and_ai_run_gates() {
    let llm_calls = Arc::new(AtomicUsize::new(0));
    let seen_prompts: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));

    let calls_clone = Arc::clone(&llm_calls);
    let prompts_clone = Arc::clone(&seen_prompts);
    let mock_ollama = Router::new().route(
        "/api/chat",
        post(move |Json(body): Json<Value>| {
            let calls = Arc::clone(&calls_clone);
            let prompts = Arc::clone(&prompts_clone);
            async move {
                calls.fetch_add(1, Ordering::SeqCst);
                let joined = serde_json::to_string(&body["messages"]).unwrap_or_default();
                prompts.lock().unwrap().push(joined);
                Json(json!({
                    "model": "qwen3.5:4b",
                    "message": {
                        "role": "assistant",
                        "content": "Grounded synthesis of picked Co-Creation Desk notes."
                    }
                }))
            }
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_url = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(listener, mock_ollama).await;
    });

    let ws = TempWorkspace::new("board-ai");
    let gw = start_gateway(ws.config(Some(ollama_url))).await.unwrap();
    let client = reqwest::Client::new();
    let pid = "proj-collab";
    let bid = "board-proj-collab";

    client
        .post(format!("{}/api/projects/{pid}/brain/bootstrap", gw.url))
        .json(&json!({
            "idempotencyKey": "boot-1",
            "industryPackCode": "S01",
            "presetKey": "client_handover",
            "title": { "zh": "酒店服务蓝图转型", "en": "Hospitality Service Transformation" },
            "defaultBoundary": "joint_project_room"
        }))
        .send()
        .await
        .unwrap();

    // Create 2 sticky notes + 1 edge + vote 1-per-user + Co-Creation Desk pick & synthesize
    let cmd_res: Value = client
        .post(format!("{}/api/projects/{pid}/brain/boards/{bid}/commands", gw.url))
        .header("x-wsx-user-id", "user-alice")
        .json(&json!({
            "idempotencyKey": "cmd-1",
            "baseSeq": 1,
            "commands": [
                {
                    "op": "create_note",
                    "noteId": "note-picked",
                    "kind": "fact",
                    "title": "Front-desk check-in latency is 8.5 minutes",
                    "preview": "8.5m peak latency",
                    "body": "Measured across 120 peak-hour check-ins.",
                    "x": 400.0,
                    "y": 320.0,
                    "visibility": "joint_room",
                    "evidenceRefs": [sample_evidence("asset-1", "8.5m peak check-in")]
                },
                {
                    "op": "create_note",
                    "noteId": "note-unpicked-secret",
                    "kind": "observation",
                    "title": "UNPICKED_CANVAS_SECRET_MARKER",
                    "preview": "Secret unpicked note",
                    "body": "UNPICKED_CANVAS_SECRET_BODY_DO_NOT_LEAK",
                    "x": 800.0,
                    "y": 500.0,
                    "visibility": "joint_room"
                },
                {
                    "op": "create_edge",
                    "edgeId": "edge-1",
                    "kind": "reference",
                    "fromNoteId": "note-unpicked-secret",
                    "toNoteId": "note-picked",
                    "sourceRev": 1
                },
                { "op": "record_vote", "noteId": "note-picked" },
                { "op": "record_vote", "noteId": "note-picked" }
            ]
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&cmd_res, &["boardId", "appliedSeq", "events"], "executeBoardCommands.out");
    let seq_after_create = cmd_res["appliedSeq"].as_u64().unwrap();
    assert_eq!(seq_after_create, 6);

    // Self-loop edge & duplicate edge are rejected
    let self_loop_resp = client
        .post(format!("{}/api/projects/{pid}/brain/boards/{bid}/commands", gw.url))
        .json(&json!({
            "idempotencyKey": "cmd-self-loop",
            "baseSeq": seq_after_create,
            "commands": [{
                "op": "create_edge",
                "edgeId": "edge-self",
                "kind": "related",
                "fromNoteId": "note-picked",
                "toNoteId": "note-picked"
            }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(self_loop_resp.status(), StatusCode::CONFLICT);

    // Co-Creation Desk pick & synthesize + update/move/unvote
    let desk_res = client
        .post(format!("{}/api/projects/{pid}/brain/boards/{bid}/commands", gw.url))
        .header("x-wsx-user-id", "user-alice")
        .json(&json!({
            "idempotencyKey": "cmd-desk",
            "baseSeq": seq_after_create,
            "commands": [
                { "op": "pick_notes", "pickedNoteIds": ["note-picked"] },
                { "op": "synthesize_desk_notes", "noteId": "note-desk-1" },
                { "op": "move_note", "noteId": "note-picked", "expectedRev": 1, "x": 450.0, "y": 350.0 },
                { "op": "unvote_note", "noteId": "note-picked" }
            ]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(desk_res.status(), StatusCode::OK);

    // Historical read-only projection (`?asOfSeq=1` and `?asOfSeq=6`)
    let hist_seq_1: Value = client
        .get(format!("{}/api/projects/{pid}/brain?asOfSeq=1", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(hist_seq_1["latestSeq"], 1);
    assert_eq!(hist_seq_1["notes"].as_array().unwrap().len(), 0);

    let hist_seq_6: Value = client
        .get(format!("{}/api/projects/{pid}/brain?asOfSeq=6", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(hist_seq_6["latestSeq"], 6);
    assert_eq!(hist_seq_6["notes"].as_array().unwrap().len(), 2);
    // At seq 6, user-alice voted twice -> deduplicated to 1 vote and kind remains "fact" (not "decision")
    assert_eq!(hist_seq_6["votes"].as_array().unwrap().len(), 1);
    assert_eq!(hist_seq_6["notes"][0]["kind"], "fact");

    let live_brain: Value = client
        .get(format!("{}/api/projects/{pid}/brain", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(live_brain["notes"].as_array().unwrap().len(), 3);
    assert_eq!(live_brain["votes"].as_array().unwrap().len(), 0);

    // HARD GATE: AI runs on "09.2" and "09.3" MUST return 403 with 0 LLM calls!
    for human_only_step in ["09.2", "09.3"] {
        let gate_resp = client
            .post(format!("{}/api/projects/{pid}/brain/ai-runs", gw.url))
            .json(&json!({
                "idempotencyKey": format!("idem-gate-{human_only_step}"),
                "brainStepCode": human_only_step,
                "boardId": bid,
                "mode": "verification_assistant",
                "scope": "picked_only",
                "pickedNoteIds": ["note-picked"],
                "instruction": "Try to assist blind drill or takeover",
                "boundary": "client_operations"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(gate_resp.status(), StatusCode::FORBIDDEN);
        let gate_json: Value = gate_resp.json().await.unwrap();
        assert_eq!(gate_json["errorCode"], "HUMAN_ONLY_AI_FORBIDDEN");
        assert_eq!(
            gate_json["details"]["reasonCode"],
            "AI_FORBIDDEN_ON_RELEASE_GATE"
        );
    }
    assert_eq!(
        llm_calls.load(Ordering::SeqCst),
        0,
        "09.2 and 09.3 release/handover gates MUST perform 0 LLM calls"
    );

    // Valid `picked_only` AI run on "01.1" calls runtime_v2 and strictly scopes out unpicked notes
    let ai_resp = client
        .post(format!("{}/api/projects/{pid}/brain/ai-runs", gw.url))
        .json(&json!({
            "idempotencyKey": "idem-ai-01-1",
            "brainStepCode": "01.1",
            "boardId": bid,
            "mode": "workshop_assistant",
            "scope": "picked_only",
            "pickedNoteIds": ["note-picked"],
            "instruction": "Summarize check-in latency root cause",
            "boundary": "joint_project_room"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(ai_resp.status(), StatusCode::CREATED);
    let ai_out: Value = ai_resp.json().await.unwrap();
    assert_exact_keys(
        &ai_out,
        &[
            "aiRunId",
            "projectId",
            "brainStepCode",
            "mode",
            "scope",
            "draftVisibility",
            "latestSeq",
            "createdAt",
        ],
        "createAiRun.out",
    );
    assert_eq!(ai_out["draftVisibility"], "private_draft");
    assert_eq!(llm_calls.load(Ordering::SeqCst), 1);
    let prompts = seen_prompts.lock().unwrap();
    assert!(prompts[0].contains("Front-desk check-in latency"));
    assert!(
        !prompts[0].contains("UNPICKED_CANVAS_SECRET"),
        "picked_only AI run leaked unpicked canvas note!"
    );

    gw.shutdown().await;
    ollama_task.abort();
}

#[tokio::test]
async fn local_project_brain_blocking_objections_step_lifecycle_release_handover_and_blank_template() {
    let ws = TempWorkspace::new("lifecycle");
    let gw = start_gateway(ws.config(None)).await.unwrap();
    let client = reqwest::Client::new();
    let pid = "proj-handover";
    let bid = "board-proj-handover";
    let digest_a = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let digest_b = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    let digest_c = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
    let digest_d = "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

    client
        .post(format!("{}/api/projects/{pid}/brain/bootstrap", gw.url))
        .json(&json!({
            "idempotencyKey": "boot-ho",
            "industryPackCode": "S02",
            "presetKey": "client_handover",
            "title": { "zh": "教育集团交付接管", "en": "Education Group Takeover" },
            "defaultBoundary": "joint_project_room"
        }))
        .send()
        .await
        .unwrap();

    // Add client sticky note + raise blocking objection
    client
        .post(format!("{}/api/projects/{pid}/brain/boards/{bid}/commands", gw.url))
        .header("x-wsx-user-id", "user-qa-raiser")
        .json(&json!({
            "idempotencyKey": "cmd-obj-1",
            "baseSeq": 1,
            "commands": [
                {
                    "op": "create_note",
                    "noteId": "note-client-pii",
                    "kind": "conflict",
                    "title": "CONFIDENTIAL_ACME_SCHOOL_DATA",
                    "preview": "Client-specific PII note",
                    "body": "CONFIDENTIAL_CLIENT_EVIDENCE_DO_NOT_EXPORT",
                    "x": 500.0,
                    "y": 400.0,
                    "visibility": "joint_room",
                    "evidenceRefs": [sample_evidence("asset-client-99", "CONFIDENTIAL_EXCERPT")]
                },
                {
                    "op": "raise_blocking_objection",
                    "objectionId": "obj-1",
                    "targetKind": "brain_step",
                    "targetId": "01.1",
                    "ownerUserId": "user-consultant-lead",
                    "backupApproverUserId": "user-qa-backup",
                    "reason": "Scope excludes regional campus SLA"
                }
            ]
        }))
        .send()
        .await
        .unwrap();

    // Create artifact for 01.1
    let art_01_1: Value = client
        .post(format!("{}/api/projects/{pid}/brain/artifacts", gw.url))
        .json(&json!({
            "idempotencyKey": "art-01-1",
            "brainStepCode": "01.1",
            "title": { "zh": "委托章程", "en": "Mandate Charter" },
            "format": "markdown",
            "contentMarkdown": "# Mandate Charter v1",
            "contentDigest": digest_a,
            "evidenceRefs": [sample_evidence("asset-1", "Mandate scope")],
            "sourceNoteIds": ["note-client-pii"],
            "visibility": "joint_project_room"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &art_01_1,
        &["artifactId", "artifactRev", "brainStepCode", "contentDigest", "latestSeq", "createdAt"],
        "createArtifact.out",
    );

    // 1. Submitting step 01.1 while blocking objection is open -> 409 BLOCKING_OBJECTION_OPEN
    let blocked_submit = client
        .post(format!("{}/api/projects/{pid}/brain/steps/01.1/submit", gw.url))
        .json(&json!({
            "idempotencyKey": "sub-blocked",
            "expectedAttempt": 0,
            "deliverableArtifactId": art_01_1["artifactId"],
            "deliverableArtifactRev": 1,
            "deliverableDigest": digest_a,
            "evidenceRefs": [sample_evidence("asset-1", "Mandate scope")],
            "submissionNote": "Attempt submit while objection open"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(blocked_submit.status(), StatusCode::CONFLICT);
    let blocked_err: Value = blocked_submit.json().await.unwrap();
    assert_eq!(blocked_err["errorCode"], "BLOCKING_OBJECTION_OPEN");

    // 2. Owner responds, then owner attempts self-dismissal -> rejected 409 BLOCKING_OBJECTION_OPEN
    client
        .post(format!("{}/api/projects/{pid}/brain/boards/{bid}/commands", gw.url))
        .header("x-wsx-user-id", "user-consultant-lead")
        .json(&json!({
            "idempotencyKey": "obj-resp",
            "baseSeq": 1,
            "commands": [{
                "op": "respond_blocking_objection",
                "objectionId": "obj-1",
                "ownerResponse": "Added regional campus SLA clauses to Section 3"
            }]
        }))
        .send()
        .await
        .unwrap();

    let self_dismiss = client
        .post(format!("{}/api/projects/{pid}/brain/boards/{bid}/commands", gw.url))
        .header("x-wsx-user-id", "user-consultant-lead")
        .json(&json!({
            "idempotencyKey": "obj-self-dismiss",
            "baseSeq": 1,
            "commands": [{
                "op": "resolve_blocking_objection",
                "objectionId": "obj-1",
                "resolutionSummary": "Owner trying to self-dismiss"
            }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(self_dismiss.status(), StatusCode::CONFLICT);

    // Raiser resolves blocking objection -> succeeds
    let raiser_resolve = client
        .post(format!("{}/api/projects/{pid}/brain/boards/{bid}/commands", gw.url))
        .header("x-wsx-user-id", "user-qa-raiser")
        .json(&json!({
            "idempotencyKey": "obj-resolve",
            "baseSeq": 1,
            "commands": [{
                "op": "resolve_blocking_objection",
                "objectionId": "obj-1",
                "resolutionSummary": "Verified regional campus SLA in Section 3"
            }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(raiser_resolve.status(), StatusCode::OK);

    // Clear note-level target objection none left -> submit 01.1 succeeds
    let sub_resp = client
        .post(format!("{}/api/projects/{pid}/brain/steps/01.1/submit", gw.url))
        .header("x-wsx-natural-person-id", "np-alice")
        .json(&json!({
            "idempotencyKey": "sub-01-1-ok",
            "expectedAttempt": 1,
            "deliverableArtifactId": art_01_1["artifactId"],
            "deliverableArtifactRev": 1,
            "deliverableDigest": digest_a,
            "evidenceRefs": [sample_evidence("asset-1", "Mandate scope")],
            "submissionNote": "Ready for sponsor signoff"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(sub_resp.status(), StatusCode::CREATED);
    let sub_out: Value = sub_resp.json().await.unwrap();
    assert_exact_keys(
        &sub_out,
        &[
            "submissionId",
            "projectId",
            "brainStepCode",
            "state",
            "attempt",
            "submitterNaturalPersonId",
            "latestSeq",
            "submittedAt",
        ],
        "submitBrainStep.out",
    );
    let sub_id = sub_out["submissionId"].as_str().unwrap();

    // 3. Natural-person self-review on decision -> 403 SELF_REVIEW
    let self_decide = client
        .post(format!("{}/api/projects/{pid}/brain/submissions/{sub_id}/decisions", gw.url))
        .header("x-wsx-natural-person-id", "np-alice")
        .json(&json!({
            "idempotencyKey": "dec-self",
            "decision": "accept",
            "deliverableDigest": digest_a,
            "rationale": "Approving my own submission"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(self_decide.status(), StatusCode::FORBIDDEN);
    assert_eq!(self_decide.json::<Value>().await.unwrap()["errorCode"], "SELF_REVIEW");

    // Independent natural person accepts -> 01.1 accepted & 01.2 unlocked to ready
    let ok_decide: Value = client
        .post(format!("{}/api/projects/{pid}/brain/submissions/{sub_id}/decisions", gw.url))
        .header("x-wsx-natural-person-id", "np-bob-sponsor")
        .json(&json!({
            "idempotencyKey": "dec-ok",
            "decision": "accept",
            "deliverableDigest": digest_a,
            "rationale": "Mandate verified against evidence"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &ok_decide,
        &[
            "submissionId",
            "projectId",
            "brainStepCode",
            "decision",
            "resultingState",
            "attempt",
            "reviewerNaturalPersonId",
            "latestSeq",
            "decidedAt",
        ],
        "decideSubmission.out",
    );
    assert_eq!(ok_decide["resultingState"], "accepted");

    // 4. Release execution enforces dual-signature + packetDigest match
    client
        .post(format!("{}/api/projects/{pid}/brain/artifacts", gw.url))
        .json(&json!({
            "idempotencyKey": "art-08-3",
            "brainStepCode": "08.3",
            "title": { "zh": "生产灰度发布包", "en": "Production Release Packet" },
            "format": "packet",
            "contentMarkdown": "# Release Packet v1",
            "contentDigest": digest_b,
            "evidenceRefs": [sample_evidence("asset-rel", "Shadow replay passed")],
            "sourceNoteIds": [],
            "visibility": "client_operations"
        }))
        .send()
        .await
        .unwrap();

    let bad_rel = client
        .post(format!("{}/api/projects/{pid}/brain/releases/rel-1/execute", gw.url))
        .json(&json!({
            "idempotencyKey": "rel-bad-digest",
            "packetDigest": digest_a,
            "businessSignoffUserId": "user-biz-lead",
            "itSignoffUserId": "user-it-owner",
            "rollbackPlanRef": "rb-plan-1",
            "firstWaveSampleLimit": 50
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_rel.status(), StatusCode::CONFLICT);
    assert_eq!(bad_rel.json::<Value>().await.unwrap()["errorCode"], "DIGEST_MISMATCH");

    let ok_rel: Value = client
        .post(format!("{}/api/projects/{pid}/brain/releases/rel-1/execute", gw.url))
        .json(&json!({
            "idempotencyKey": "rel-ok",
            "packetDigest": digest_b,
            "businessSignoffUserId": "user-biz-lead",
            "itSignoffUserId": "user-it-owner",
            "rollbackPlanRef": "rb-plan-1",
            "firstWaveSampleLimit": 50
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &ok_rel,
        &[
            "releaseId",
            "projectId",
            "brainStepCode",
            "packetDigest",
            "businessSignoffUserId",
            "itSignoffUserId",
            "state",
            "latestSeq",
            "executedAt",
        ],
        "executeRelease.out",
    );

    // 5. Handover completion enforces 3/3 primary + 3/3 backup zero-hint blind drill
    let incomplete_drill: Value = client
        .post(format!("{}/api/projects/{pid}/brain/artifacts", gw.url))
        .json(&json!({
            "idempotencyKey": "art-drill-incomplete",
            "brainStepCode": "09.2",
            "title": { "zh": "盲演记录（未达标）", "en": "Blind Drill Log (Incomplete)" },
            "format": "markdown",
            "contentMarkdown": "Primary: 3/3 | Backup: 2/3 | Zero-hint (0 hints)",
            "contentDigest": digest_c,
            "evidenceRefs": [sample_evidence("asset-drill-1", "Backup missed 1 scenario")],
            "sourceNoteIds": [],
            "visibility": "client_operations"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    let bad_ho = client
        .post(format!("{}/api/projects/{pid}/brain/handovers/ho-1/complete", gw.url))
        .json(&json!({
            "idempotencyKey": "ho-incomplete",
            "handoverDigest": digest_d,
            "blindDrillArtifactId": incomplete_drill["artifactId"],
            "blindDrillDigest": digest_c,
            "clientBusinessSignerUserId": "user-client-biz",
            "clientItSignerUserId": "user-client-it",
            "revokeConsultantPrivileges": true
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_ho.status(), StatusCode::CONFLICT);
    assert_eq!(
        bad_ho.json::<Value>().await.unwrap()["errorCode"],
        "BLIND_DRILL_INCOMPLETE"
    );

    let full_drill: Value = client
        .post(format!("{}/api/projects/{pid}/brain/artifacts", gw.url))
        .json(&json!({
            "idempotencyKey": "art-drill-pass",
            "brainStepCode": "09.2",
            "title": { "zh": "无辅助盲演通过记录", "en": "Unassisted Blind Drill Pass Log" },
            "format": "markdown",
            "contentMarkdown": "Primary operator: 3/3 | Backup operator: 3/3 | Zero-hint blind drill (hints: 0)",
            "contentDigest": digest_d,
            "evidenceRefs": [sample_evidence("asset-drill-2", "3/3 primary + 3/3 backup zero-hint")],
            "sourceNoteIds": [],
            "visibility": "client_operations"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    let ok_ho: Value = client
        .post(format!("{}/api/projects/{pid}/brain/handovers/ho-1/complete", gw.url))
        .json(&json!({
            "idempotencyKey": "ho-ok",
            "handoverDigest": digest_d,
            "blindDrillArtifactId": full_drill["artifactId"],
            "blindDrillDigest": digest_d,
            "clientBusinessSignerUserId": "user-client-biz",
            "clientItSignerUserId": "user-client-it",
            "revokeConsultantPrivileges": true
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &ok_ho,
        &[
            "handoverId",
            "projectId",
            "brainStepCode",
            "handoverDigest",
            "clientBusinessSignerUserId",
            "clientItSignerUserId",
            "consultantPrivilegesRevoked",
            "resultingBoundary",
            "latestSeq",
            "completedAt",
        ],
        "completeHandover.out",
    );
    assert_eq!(ok_ho["consultantPrivilegesRevoked"], true);
    assert_eq!(ok_ho["resultingBoundary"], "client_operations");

    // 6. Blank method template export strips all sticky notes, evidence, and member user IDs
    let tpl: Value = client
        .get(format!("{}/api/projects/{pid}/brain/template-export", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &tpl,
        &[
            "schemaVersion",
            "industryPackCode",
            "presetKey",
            "title",
            "defaultBoundary",
            "selectedStepCodes",
            "roleSlots",
            "boardSheetCount",
        ],
        "BlankMethodTemplate",
    );
    let tpl_raw = serde_json::to_string(&tpl).unwrap();
    assert!(!tpl_raw.contains("CONFIDENTIAL_ACME_SCHOOL_DATA"));
    assert!(!tpl_raw.contains("CONFIDENTIAL_CLIENT_EVIDENCE_DO_NOT_EXPORT"));
    assert!(!tpl_raw.contains("CONFIDENTIAL_EXCERPT"));
    assert!(!tpl_raw.contains("user-consultant-lead"));
    assert!(!tpl_raw.contains("np-alice"));
    assert!(!tpl_raw.contains("np-bob-sponsor"));

    // 7. Events log contains append-only ordered events
    let ev_list: Value = client
        .get(format!("{}/api/projects/{pid}/brain/events?afterSeq=0&limit=50", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&ev_list, &["items", "latestSeq", "hasMore"], "listEvents.out");
    let items = ev_list["items"].as_array().unwrap();
    assert!(items.len() >= 8);
    assert_eq!(items[0]["seq"], 1);
    assert_eq!(items[0]["kind"], "engagement.bootstrapped");

    gw.shutdown().await;
}

#[tokio::test]
async fn local_session_briefing_endpoints_and_web_sidecar_redirect_rewrite() {
    let web_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let web_port = web_listener.local_addr().unwrap().port();
    let mock_web = Router::new()
        .route(
            "/redirect-localhost",
            get(move || async move {
                (
                    StatusCode::TEMPORARY_REDIRECT,
                    [(
                        header::LOCATION,
                        format!("http://localhost:{web_port}/chat?from=sidecar"),
                    )],
                )
            }),
        )
        .route(
            "/redirect-loopback",
            get(move || async move {
                (
                    StatusCode::PERMANENT_REDIRECT,
                    [(
                        header::LOCATION,
                        format!("http://127.0.0.1:{web_port}/projects"),
                    )],
                )
            }),
        );
    let web_task = tokio::spawn(async move {
        let _ = axum::serve(web_listener, mock_web).await;
    });

    let ws = TempWorkspace::new("briefing-redirect");
    let gw = start_gateway(ws.config(None)).await.unwrap();

    let no_redirect_client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap();

    // 1. Fresh local guest chat briefing returns 200 OK {"dismissed": false, "items": []}
    let b0: Value = no_redirect_client
        .get(format!("{}/api/knowledge-graph/briefing", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&b0, &["dismissed", "items"], "KgSessionBriefing");
    assert_eq!(b0, json!({ "dismissed": false, "items": [] }));

    // 2. PUT preference updates dismissed flag and POST events returns {"recorded": true}
    let pref: Value = no_redirect_client
        .put(format!("{}/api/knowledge-graph/briefing/preference", gw.url))
        .json(&json!({ "dismissed": true }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&pref, &["dismissed"], "setSessionBriefingPreference.out");
    assert_eq!(pref, json!({ "dismissed": true }));

    let b1: Value = no_redirect_client
        .get(format!("{}/knowledge-graph/briefing", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(b1, json!({ "dismissed": true, "items": [] }));

    let ev_rec: Value = no_redirect_client
        .post(format!("{}/api/knowledge-graph/briefing/events", gw.url))
        .json(&json!({ "event": "dismissed", "itemIds": [] }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&ev_rec, &["recorded"], "recordSessionBriefingEvent.out");
    assert_eq!(ev_rec, json!({ "recorded": true }));
    gw.shutdown().await;

    // Upgrading a local profile to the installed desktop must not expose its guest data.
    let mut cfg = ws.config(None);
    cfg.web_upstream = Some(format!("http://127.0.0.1:{web_port}"));
    let gw = start_gateway(cfg).await.unwrap();
    for path in ["/api/knowledge-graph/briefing", "/knowledge-graph/briefing"] {
        let response = no_redirect_client.get(format!("{}{path}", gw.url)).send().await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    // 3. Web sidecar 307/308 redirects rewrite internal sidecar port to gateway origin
    let r307 = no_redirect_client
        .get(format!("{}/redirect-localhost", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(r307.status(), StatusCode::TEMPORARY_REDIRECT);
    let loc307 = r307.headers().get(header::LOCATION).unwrap().to_str().unwrap();
    assert_eq!(loc307, format!("{}/chat?from=sidecar", gw.url));
    assert!(!loc307.contains(&format!(":{web_port}")));

    let r308 = no_redirect_client
        .get(format!("{}/redirect-loopback", gw.url))
        .header("Host", format!("localhost:{}", gw.addr.port()))
        .send()
        .await
        .unwrap();
    assert_eq!(r308.status(), StatusCode::PERMANENT_REDIRECT);
    let loc308 = r308.headers().get(header::LOCATION).unwrap().to_str().unwrap();
    assert_eq!(loc308, format!("http://localhost:{}/projects", gw.addr.port()));

    gw.shutdown().await;
    web_task.abort();
}
