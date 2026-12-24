use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::Router;
use tokio::net::TcpListener;
use workspacex_core::config::{legacy_models_search_dirs, CoreConfig};
use workspacex_core::voice::{detect_stt_layout_in_dir, find_stt_runtime, STT_ENGINE_ID};
use workspacex_core::models::{
    build_catalog_status_with_roots, download_single_file_resumable,
    download_single_file_resumable_with_fallback, find_catalog_item, hf_mirror_fallback_url,
    is_model_dir_ready, merge_disk_resumable_pulls_with_roots, ollama_model_matches,
    pinned_pack_files_for, resolve_existing_model_dir_in_roots, sherpa_stt_runtime_archive_spec,
    spawn_model_pull_task, ModelPullProgress,
};

static ENV_LOCK: Mutex<()> = Mutex::new(());

fn make_temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "wsx-reinstall-persist-{tag}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn reinstall_reuses_models_in_primary_persistent_dir_without_redownload() {
    let root = make_temp_dir("primary");
    let models_dir = root.join("models");
    let ocr_dir = models_dir.join("pp-ocrv5-mobile");
    fs::create_dir_all(&ocr_dir).unwrap();
    fs::write(ocr_dir.join("det.onnx"), b"synthetic-onnx-weights").unwrap();
    fs::write(ocr_dir.join(".complete.json"), br#"{"completed":true}"#).unwrap();

    // Simulate fresh startup after reinstalling a new app version (empty in-memory pulls map).
    let mut pulls: HashMap<String, ModelPullProgress> = HashMap::new();
    merge_disk_resumable_pulls_with_roots(&mut pulls, &models_dir, &[]);
    assert_eq!(
        pulls.get("pp-ocrv5-mobile").map(|p| p.status.as_str()),
        Some("installed"),
        "existing model in persistent models_dir must be discovered as installed after reinstall"
    );

    let catalog = build_catalog_status_with_roots(
        &[],
        &pulls,
        &root,
        &models_dir,
        &[],
        &serde_json::json!({}),
    );
    let ocr = catalog
        .iter()
        .find(|v| v.get("id").and_then(|s| s.as_str()) == Some("pp-ocrv5-mobile"))
        .expect("pp-ocrv5-mobile entry");
    assert_eq!(ocr.get("installed").and_then(|v| v.as_bool()), Some(true));
    assert_eq!(
        ocr.get("status").and_then(|v| v.as_str()),
        Some("installed")
    );

    let _ = fs::remove_dir_all(&root);
}

fn write_sherpa_fixture(dir: &std::path::Path) {
    let binary = dir.join(workspacex_core::voice::sherpa_binary_name());
    fs::write(&binary, b"synthetic-bin").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(binary, fs::Permissions::from_mode(0o755)).unwrap();
    }
}

#[test]
fn legacy_stt_runtime_is_usable_without_claiming_qwen_is_installed() {
    let root = make_temp_dir("legacy-stt-runtime");
    let models = root.join("custom-models");
    let pack = models.join("stt-runtime");
    fs::create_dir_all(pack.join("sensevoice")).unwrap();
    write_sherpa_fixture(&pack);
    fs::write(pack.join("sensevoice/model.int8.onnx"), b"fixture").unwrap();
    assert!(find_stt_runtime(&root, &models).is_none());
    fs::write(pack.join("sensevoice/tokens.txt"), b"a 0\n").unwrap();
    let runtime = find_stt_runtime(&root, &models).expect("nested legacy pack");
    assert_eq!(runtime.engine_id, STT_ENGINE_ID);
    assert_eq!(runtime.bin_path.parent(), Some(pack.as_path()));
    let catalog = build_catalog_status_with_roots(
        &[], &HashMap::new(), &root, &models, &[], &serde_json::json!({}),
    );
    let qwen = catalog.iter().find(|v| v["id"] == "qwen3-asr-0.6b-int8").unwrap();
    assert_eq!(qwen["installed"], false);
    assert_eq!(qwen["status"], "idle");

    // Removing Qwen must keep the separate, still-usable legacy installation.
    let qwen_dir = models.join("qwen3-asr-0.6b-int8");
    fs::create_dir_all(&qwen_dir).unwrap();
    fs::write(qwen_dir.join("encoder.int8.onnx"), b"partial").unwrap();
    assert!(workspacex_core::models::delete_model(&models, "qwen3-asr-0.6b-int8").unwrap().deleted);
    assert!(!qwen_dir.exists());
    assert!(pack.join("sensevoice/tokens.txt").is_file());

    // The actual weights determine the engine even under a misleading directory name.
    fs::rename(&pack, models.join("qwen3-asr-0.6b-int8")).unwrap();
    assert_eq!(find_stt_runtime(&root, &models).unwrap().engine_id, STT_ENGINE_ID);
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn reinstall_adopts_legacy_subdir_and_legacy_persistent_root() {
    let root = make_temp_dir("legacy");
    let primary_models_dir = root.join("v2-models");
    let legacy_models_dir = root.join("v1-app-support-models");
    fs::create_dir_all(&primary_models_dir).unwrap();

    // 1. Old version stored ASR under legacy subdir `sensevoice-small-int8` in legacy root.
    let legacy_asr = legacy_models_dir.join("sensevoice-small-int8");
    fs::create_dir_all(&legacy_asr).unwrap();
    write_sherpa_fixture(&legacy_asr);
    fs::write(legacy_asr.join("model.int8.onnx"), b"synthetic-model").unwrap();
    fs::write(legacy_asr.join("tokens.txt"), b"a 0\n").unwrap();

    // 2. Old version stored u2netp in legacy root under `u2netp-onnx`.
    let legacy_u2net = legacy_models_dir.join("u2netp-onnx");
    fs::create_dir_all(&legacy_u2net).unwrap();
    fs::write(legacy_u2net.join("u2netp.onnx"), b"synthetic-u2netp").unwrap();
    fs::write(
        legacy_u2net.join(".complete.json"),
        br#"{"completed":true}"#,
    )
    .unwrap();

    let extra_roots = vec![legacy_models_dir.clone()];
    let asr_item = find_catalog_item("qwen3-asr-0.6b-int8").expect("asr catalog item");
    assert_eq!(
        resolve_existing_model_dir_in_roots(asr_item, &primary_models_dir, &extra_roots),
        None,
        "legacy SenseVoice does not install Qwen3-ASR"
    );

    let mut pulls: HashMap<String, ModelPullProgress> = HashMap::new();
    merge_disk_resumable_pulls_with_roots(&mut pulls, &primary_models_dir, &extra_roots);
    assert!(!pulls.contains_key("qwen3-asr-0.6b-int8"));
    assert_eq!(
        pulls.get("u2netp").map(|p| p.status.as_str()),
        Some("installed")
    );

    let catalog = build_catalog_status_with_roots(
        &[],
        &pulls,
        &root,
        &primary_models_dir,
        &extra_roots,
        &serde_json::json!({}),
    );
    for (id, expected) in [("qwen3-asr-0.6b-int8", false), ("u2netp", true)] {
        let entry = catalog.iter().find(|v| v["id"] == id).unwrap();
        assert_eq!(entry["installed"], expected);
        assert_eq!(entry["status"] == "installed", expected);
    }

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn qwen3_asr_new_six_file_layout_and_legacy_sensevoice_layout_both_recognized() {
    let root = make_temp_dir("qwen3-asr-dual-layout");
    let models_dir = root.join("models");
    let asr_dir = models_dir.join("qwen3-asr-0.6b-int8");
    fs::create_dir_all(asr_dir.join("bin")).unwrap();
    fs::create_dir_all(asr_dir.join("tokenizer")).unwrap();

    let asr_item = find_catalog_item("qwen3-asr-0.6b-int8").expect("asr catalog item");

    // Populate runtime binary + partial Qwen3-ASR files (missing tokenizer/vocab.json) -> NOT ready
    write_sherpa_fixture(&asr_dir.join("bin"));
    fs::write(asr_dir.join("conv_frontend.onnx"), b"conv").unwrap();
    fs::write(asr_dir.join("encoder.int8.onnx"), b"enc").unwrap();
    fs::write(asr_dir.join("decoder.int8.onnx"), b"dec").unwrap();
    assert!(
        !is_model_dir_ready(asr_item, &asr_dir),
        "Qwen3-ASR dir missing tokenizer/vocab.json must not be ready"
    );

    // Add tokenizer files -> Qwen3-ASR layout is now ready!
    fs::write(asr_dir.join("tokenizer").join("vocab.json"), b"{}").unwrap();
    fs::write(asr_dir.join("tokenizer").join("merges.txt"), b"a b\n").unwrap();
    fs::write(
        asr_dir.join("tokenizer").join("tokenizer_config.json"),
        b"{}",
    )
    .unwrap();
    assert!(
        is_model_dir_ready(asr_item, &asr_dir),
        "Complete Qwen3-ASR layout with runtime binary must be ready"
    );

    let mut pulls = HashMap::new();
    merge_disk_resumable_pulls_with_roots(&mut pulls, &models_dir, &[]);
    assert_eq!(
        pulls.get("qwen3-asr-0.6b-int8").map(|p| p.status.as_str()),
        Some("installed")
    );

    // Also verify nested legacy SenseVoice layout (`sensevoice/model.int8.onnx` + `sensevoice/tokens.txt`)
    let nested_sv_dir = root.join("nested-sv");
    fs::create_dir_all(nested_sv_dir.join("sensevoice")).unwrap();
    write_sherpa_fixture(&nested_sv_dir);
    fs::write(
        nested_sv_dir.join("sensevoice").join("model.int8.onnx"),
        b"sv-onnx",
    )
    .unwrap();
    fs::write(
        nested_sv_dir.join("sensevoice").join("tokens.txt"),
        b"tok 0\n",
    )
    .unwrap();
    assert!(!is_model_dir_ready(asr_item, &nested_sv_dir));
    assert_eq!(detect_stt_layout_in_dir(&nested_sv_dir).unwrap().1, STT_ENGINE_ID);

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn pinned_pack_specs_and_8_model_catalog_sizes_repos_and_aliases_are_consistent() {
    // 1. qwen3-asr-0.6b-int8
    let asr = find_catalog_item("qwen3-asr-0.6b-int8").expect("qwen3-asr");
    assert_eq!(
        asr.repo,
        "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25"
    );
    let asr_specs = pinned_pack_files_for("qwen3-asr-0.6b-int8").expect("asr pinned specs");
    assert_eq!(asr_specs.len(), 6);
    let asr_hf_bytes: u64 = asr_specs.iter().map(|s| s.expected_size).sum();
    assert_eq!(asr_hf_bytes, 987_015_347);
    if let Ok((arch_name, arch_size)) = sherpa_stt_runtime_archive_spec() {
        assert!(
            arch_name.contains("-shared-") && arch_name.contains("no-tts.tar.bz2"),
            "unexpected runtime archive name: {arch_name}"
        );
        assert!(arch_size >= 30_000_000);
    }

    // 2. pp-ocrv5-mobile
    let ocr = find_catalog_item("pp-ocrv5-mobile").expect("pp-ocrv5-mobile");
    assert_eq!(ocr.repo, "PaddlePaddle/PP-OCRv5_mobile_det_onnx");
    assert_eq!(ocr.estimated_bytes, 21_584_560);
    assert_eq!(ocr.size_label, "21.58 MB");
    let ocr_specs = pinned_pack_files_for("pp-ocrv5-mobile").expect("ocr pinned specs");
    assert_eq!(ocr_specs.len(), 5);
    assert_eq!(
        ocr_specs.iter().map(|s| s.expected_size).sum::<u64>(),
        21_584_560
    );
    assert_eq!(ocr_specs[0].local_rel_path, "det.onnx");
    assert_eq!(ocr_specs[1].local_rel_path, "det_config.yml");
    assert_eq!(ocr_specs[2].local_rel_path, "rec.onnx");
    assert_eq!(ocr_specs[3].local_rel_path, "rec_config.yml");
    assert_eq!(ocr_specs[4].local_rel_path, "dict.txt");

    // 3. u2netp
    let u2 = find_catalog_item("u2netp").expect("u2netp");
    assert_eq!(u2.repo, "BritishWerewolf/U-2-Netp");
    assert_eq!(u2.estimated_bytes, 4_575_687);
    assert_eq!(u2.size_label, "4.58 MB");
    let u2_specs = pinned_pack_files_for("u2netp").expect("u2netp pinned specs");
    assert_eq!(u2_specs.len(), 3);
    assert_eq!(
        u2_specs.iter().map(|s| s.expected_size).sum::<u64>(),
        4_575_687
    );
    assert_eq!(u2_specs[0].remote_path, "onnx/model.onnx");
    assert_eq!(u2_specs[0].local_rel_path, "u2netp.onnx");
    assert_eq!(
        u2_specs[0].fallback_url,
        Some("https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx")
    );

    // 4. qwen3-tts-0.6b-customvoice
    let tts = find_catalog_item("qwen3-tts-0.6b-customvoice").expect("qwen3-tts");
    assert_eq!(tts.repo, "sakasegawa/Qwen3-TTS-12Hz-0.6B-CustomVoice-GGUF");
    assert_eq!(tts.estimated_bytes, 880_686_079);
    assert_eq!(tts.size_label, "880.69 MB");

    // 5. depth-anything-v2-small
    let depth = find_catalog_item("depth-anything-v2-small").expect("depth-anything-v2-small");
    assert_eq!(depth.repo, "onnx-community/depth-anything-v2-small");
    assert_eq!(depth.estimated_bytes, 99_061_338);
    assert_eq!(depth.size_label, "99.06 MB");
    let depth_specs =
        pinned_pack_files_for("depth-anything-v2-small").expect("depth pinned specs");
    assert_eq!(depth_specs.len(), 3);
    assert_eq!(
        depth_specs.iter().map(|s| s.expected_size).sum::<u64>(),
        99_061_338
    );

    // 6. flux2-klein-4b + flux-2-klein-4b alias
    let flux = find_catalog_item("flux-2-klein-4b").expect("flux-2-klein-4b alias");
    assert_eq!(flux.id, "flux2-klein-4b");
    assert_eq!(flux.estimated_bytes, 5_437_805_780);
    assert_eq!(flux.size_label, "5.06 GB");
    let flux_specs = pinned_pack_files_for("flux-2-klein-4b").expect("flux pinned specs");
    assert_eq!(flux_specs.len(), 3);
    assert_eq!(
        flux_specs.iter().map(|s| s.expected_size).sum::<u64>(),
        5_437_805_780
    );
}

#[test]
fn ollama_latest_tag_normalization_prevents_false_redownload() {
    let llm = find_catalog_item("qwen3.5:4b").expect("llm item");
    let emb = find_catalog_item("qwen3-embedding:0.6b").expect("embedding item");

    assert!(ollama_model_matches("qwen3.5:4b", llm));
    assert!(ollama_model_matches("qwen3.5:4b:latest", llm));
    assert!(ollama_model_matches("QWEN3.5:4B:LATEST", llm));
    assert!(ollama_model_matches("qwen3-embedding:0.6b:latest", emb));
    assert!(!ollama_model_matches("llama3:8b", llm));
}

#[test]
fn negative_incomplete_part_file_is_never_marked_installed() {
    let root = make_temp_dir("negative-part");
    let models_dir = root.join("models");
    let ocr_dir = models_dir.join("pp-ocrv5-mobile");
    fs::create_dir_all(&ocr_dir).unwrap();
    fs::write(ocr_dir.join("det.onnx.part"), b"partial-bytes").unwrap();
    fs::write(ocr_dir.join(".complete.json"), br#"{"completed":true}"#).unwrap();

    let mut pulls: HashMap<String, ModelPullProgress> = HashMap::new();
    merge_disk_resumable_pulls_with_roots(&mut pulls, &models_dir, &[]);
    assert_eq!(
        pulls.get("pp-ocrv5-mobile").map(|p| p.status.as_str()),
        Some("paused"),
        "dangling .part file must NOT be treated as installed even with stale .complete.json"
    );

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn negative_isolated_mode_and_hf_mirror_env_configuration() {
    let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());

    let prev_iso = std::env::var("WORKSPACEX_ISOLATED_MODE").ok();
    let prev_mirror = std::env::var("WORKSPACEX_HF_MIRROR").ok();

    std::env::set_var("WORKSPACEX_ISOLATED_MODE", "1");
    let dirs = legacy_models_search_dirs(std::path::Path::new("/tmp/wsx-isolated-models"));
    assert!(
        dirs.is_empty(),
        "isolated mode must return empty legacy_models_search_dirs"
    );

    std::env::remove_var("WORKSPACEX_ISOLATED_MODE");
    assert!(
        legacy_models_search_dirs(std::path::Path::new("/tmp/wsx-temp-models")).is_empty(),
        "/tmp primary_models_dir must never scan host legacy dirs"
    );
    assert!(
        legacy_models_search_dirs(std::path::Path::new("/opt/non-home-wsx/models")).is_empty(),
        "primary_models_dir outside $HOME must never scan host legacy dirs"
    );

    // Verify default mirror fallback URL rewriting vs custom mirror override
    std::env::remove_var("WORKSPACEX_HF_MIRROR");
    assert_eq!(
        hf_mirror_fallback_url("https://hf-mirror.com/BritishWerewolf/U-2-Netp/resolve/main/config.json"),
        Some("https://huggingface.co/BritishWerewolf/U-2-Netp/resolve/main/config.json".to_string())
    );

    std::env::set_var("WORKSPACEX_HF_MIRROR", "https://custom-hf.internal.example/");
    let cfg = CoreConfig::from_env();
    assert_eq!(
        cfg.hf_mirror.as_deref(),
        Some("https://custom-hf.internal.example")
    );
    assert_eq!(
        hf_mirror_fallback_url("https://hf-mirror.com/BritishWerewolf/U-2-Netp/resolve/main/config.json"),
        None,
        "custom WORKSPACEX_HF_MIRROR must disable automatic fallback to huggingface.co"
    );

    match prev_iso {
        Some(v) => std::env::set_var("WORKSPACEX_ISOLATED_MODE", v),
        None => std::env::remove_var("WORKSPACEX_ISOLATED_MODE"),
    }
    match prev_mirror {
        Some(v) => std::env::set_var("WORKSPACEX_HF_MIRROR", v),
        None => std::env::remove_var("WORKSPACEX_HF_MIRROR"),
    }
}

#[tokio::test]
async fn spawn_model_pull_skips_network_when_model_already_exists_on_disk() {
    let root = make_temp_dir("skip-redownload");
    let models_dir = root.join("models");
    let u2_dir = models_dir.join("u2netp");
    fs::create_dir_all(&u2_dir).unwrap();
    fs::write(u2_dir.join("u2netp.onnx"), b"synthetic-u2netp").unwrap();
    fs::write(u2_dir.join(".complete.json"), br#"{"completed":true}"#).unwrap();

    let pulls_map = Arc::new(Mutex::new(HashMap::<String, ModelPullProgress>::new()));
    let handle = spawn_model_pull_task(
        "u2netp".to_string(),
        Some("http://127.0.0.1:1".to_string()), // unreachable port — proves 0 network calls!
        "http://127.0.0.1:1".to_string(),
        models_dir.clone(),
        reqwest::Client::new(),
        pulls_map.clone(),
    );
    handle.await.unwrap();

    let guard = pulls_map.lock().unwrap();
    let st = guard.get("u2netp").expect("pull progress entry");
    assert_eq!(st.status, "installed");
    assert_eq!(st.percent, 100);
    assert!(st.error.is_none());

    let _ = fs::remove_dir_all(&root);
}

#[tokio::test]
async fn hardened_downloader_promotes_complete_part_retries_416_checks_size_and_falls_back() {
    let root = make_temp_dir("hardened-dl");
    let client = reqwest::Client::new();
    let pulls_map = Arc::new(Mutex::new(HashMap::<String, ModelPullProgress>::new()));

    // 1. Direct promotion when existing .part already equals expected_size (0 HTTP calls!)
    let promoted_path = root.join("already-done.bin");
    let promoted_part = root.join("already-done.bin.part");
    let exact_bytes = b"0123456789abcdef";
    fs::write(&promoted_part, exact_bytes).unwrap();
    let promoted_len = download_single_file_resumable(
        &client,
        "http://127.0.0.1:1/unreachable",
        &promoted_path,
        "already-done.bin",
        "test-promote",
        0,
        exact_bytes.len() as u64,
        Some(exact_bytes.len() as u64),
        &pulls_map,
    )
    .await
    .expect("complete .part should promote directly without network");
    assert_eq!(promoted_len, exact_bytes.len() as u64);
    assert_eq!(fs::read(&promoted_path).unwrap(), exact_bytes);
    assert!(!promoted_part.exists());

    // 2. HTTP 416 resets stale .part and retries cleanly from byte 0; size mismatch rejected before rename; fallback works
    let hits_416 = Arc::new(AtomicUsize::new(0));
    let hits_416_clone = Arc::clone(&hits_416);
    let good_payload: Vec<u8> = (0..128u8).collect();
    let good_for_416 = good_payload.clone();
    let good_for_fb = good_payload.clone();

    let app = Router::new()
        .route(
            "/retry-416.bin",
            get(move |headers: HeaderMap| {
                let counter = Arc::clone(&hits_416_clone);
                let body = good_for_416.clone();
                async move {
                    counter.fetch_add(1, Ordering::SeqCst);
                    if headers.contains_key(header::RANGE) {
                        StatusCode::RANGE_NOT_SATISFIABLE.into_response()
                    } else {
                        (StatusCode::OK, body).into_response()
                    }
                }
            }),
        )
        .route(
            "/truncated.bin",
            get(|| async { (StatusCode::OK, vec![1u8; 32]) }),
        )
        .route(
            "/primary-404.bin",
            get(|| async { StatusCode::NOT_FOUND }),
        )
        .route(
            "/fallback-ok.bin",
            get(move || {
                let body = good_for_fb.clone();
                async move { (StatusCode::OK, body) }
            }),
        );

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base_url = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let server_task = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    // 2a. Stale oversized .part triggers Range -> 416 -> removes .part -> retries from byte 0 -> succeeds!
    let target_416 = root.join("retry-416.bin");
    fs::write(root.join("retry-416.bin.part"), vec![0xFFu8; 250]).unwrap();
    let written_416 = download_single_file_resumable(
        &client,
        &format!("{base_url}/retry-416.bin"),
        &target_416,
        "retry-416.bin",
        "test-416",
        0,
        128,
        Some(128),
        &pulls_map,
    )
    .await
    .expect("HTTP 416 should discard .part and succeed from byte 0");
    assert_eq!(written_416, 128);
    assert_eq!(hits_416.load(Ordering::SeqCst), 2);
    assert_eq!(fs::read(&target_416).unwrap(), good_payload);

    // 2b. Truncated payload fails expected_size validation BEFORE fs::rename
    let target_trunc = root.join("truncated.bin");
    let err_trunc = download_single_file_resumable(
        &client,
        &format!("{base_url}/truncated.bin"),
        &target_trunc,
        "truncated.bin",
        "test-trunc",
        0,
        128,
        Some(128),
        &pulls_map,
    )
    .await
    .expect_err("size mismatch must fail before rename");
    assert!(err_trunc.contains("128") && err_trunc.contains("32"));
    assert!(
        !target_trunc.exists(),
        "corrupt/truncated download must never be renamed to final_path"
    );

    // 2c. Per-file mirror fallback succeeds when primary mirror fails
    let target_fb = root.join("fallback.bin");
    let written_fb = download_single_file_resumable_with_fallback(
        &client,
        &format!("{base_url}/primary-404.bin"),
        Some(&format!("{base_url}/fallback-ok.bin")),
        &target_fb,
        "fallback.bin",
        "test-fb",
        0,
        128,
        Some(128),
        &pulls_map,
    )
    .await
    .expect("fallback mirror should succeed when primary returns 404");
    assert_eq!(written_fb, 128);
    assert_eq!(fs::read(&target_fb).unwrap(), good_payload);

    server_task.abort();
    let _ = fs::remove_dir_all(&root);
}
