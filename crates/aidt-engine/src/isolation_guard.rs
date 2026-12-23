use std::fs;
use std::path::{Component, Path, PathBuf};

pub const DEFAULT_HOST_OLLAMA_PORT: u16 = 11434;
pub const DEFAULT_HOST_IMAGE_PORT: u16 = 8090;
pub const DEFAULT_HOST_VOICE_PORT: u16 = 8088;

fn env_flag_truthy(key: &str) -> bool {
    std::env::var(key)
        .ok()
        .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
}

pub fn is_isolated_mode() -> bool {
    env_flag_truthy("AIDT_ISOLATED_MODE") || env_flag_truthy("WORKSPACEX_ISOLATED_MODE")
}

fn first_configured_env(keys: &[&str]) -> Option<String> {
    keys.iter()
        .find_map(|k| std::env::var(k).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty()))
}

fn check_service_port_allowlist(
    port: u16, keys: &[&str], block_ollama_default: bool, default_port: u16, default_err: &str, unallowed_err: &str,
) -> Result<(), String> {
    if !is_isolated_mode() { return Ok(()); }
    if block_ollama_default && port == DEFAULT_HOST_OLLAMA_PORT { return Err(default_err.to_string()); }
    if port == 0 || port == DEFAULT_HOST_OLLAMA_PORT { return Err(unallowed_err.to_string()); }
    match first_configured_env(keys).and_then(|v| v.parse::<u16>().ok()).filter(|&p| p != 0 && p != DEFAULT_HOST_OLLAMA_PORT) {
        Some(allowed_port) if port == allowed_port => Ok(()),
        _ if port == default_port => Err(default_err.to_string()),
        _ => Err(unallowed_err.to_string()),
    }
}

pub fn ensure_isolated_ollama_port_allowed(port: u16) -> Result<(), String> {
    check_service_port_allowlist(port, &["AIDT_ISOLATED_ALLOWED_OLLAMA_PORT", "WSX_ISOLATED_ALLOWED_OLLAMA_PORT", "AIDT_ISOLATED_OLLAMA_PORT"],
        true, DEFAULT_HOST_OLLAMA_PORT, "isolated_mode_blocks_host_ollama_port_11434", "isolated_mode_ollama_port_not_allowlisted")
}

pub fn ensure_isolated_image_port_allowed(port: u16) -> Result<(), String> {
    check_service_port_allowlist(port, &["AIDT_ISOLATED_ALLOWED_IMAGE_PORT", "WSX_ISOLATED_ALLOWED_IMAGE_PORT", "AIDT_ISOLATED_IMAGE_PORT"],
        false, DEFAULT_HOST_IMAGE_PORT, "isolated_mode_blocks_host_image_port_8090", "isolated_mode_image_port_not_allowlisted")
}

pub fn ensure_isolated_voice_port_allowed(port: u16) -> Result<(), String> {
    check_service_port_allowlist(port, &["AIDT_ISOLATED_ALLOWED_VOICE_PORT", "WSX_ISOLATED_ALLOWED_VOICE_PORT", "AIDT_ISOLATED_VOICE_PORT"],
        false, DEFAULT_HOST_VOICE_PORT, "isolated_mode_blocks_host_voice_port_8088", "isolated_mode_voice_port_not_allowlisted")
}

pub fn ensure_isolated_gateway_port_allowed(port: u16, from_explicit_env_url: bool) -> Result<(), &'static str> {
    if !is_isolated_mode() { return Ok(()); }
    if port == 0 || port == DEFAULT_HOST_OLLAMA_PORT { return Err("isolated_mode_blocks_host_ollama_port_11434"); }
    if let Some(raw) = first_configured_env(&["WSX_ISOLATED_ALLOWED_GATEWAY_PORT", "AIDT_ISOLATED_ALLOWED_GATEWAY_PORT"]) {
        let allowed = raw.parse::<u16>().ok().filter(|&p| p != 0 && p != DEFAULT_HOST_OLLAMA_PORT).ok_or("isolated_mode_gateway_port_not_allowlisted")?;
        return (port == allowed).then_some(()).ok_or("isolated_mode_gateway_port_not_allowlisted");
    }
    from_explicit_env_url.then_some(()).ok_or("isolated_mode_gateway_port_not_allowlisted")
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => { out.pop(); }
            other => out.push(other.as_os_str()),
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(rest) = out.strip_prefix("/tmp") {
            return PathBuf::from("/private/tmp").join(rest);
        }
        if let Ok(rest) = out.strip_prefix("/var") {
            return PathBuf::from("/private/var").join(rest);
        }
    }
    out
}

fn is_forbidden_system_or_host_app_path(path: &Path) -> bool {
    let norm = normalize_lexical(path);
    let lower = norm.to_string_lossy().to_ascii_lowercase();
    let lp = Path::new(&lower);
    lp.starts_with("/opt/homebrew")
        || lp.starts_with("/usr/local")
        || lp.starts_with("/usr/bin")
        || lp.starts_with("/applications")
        || lp.starts_with("/library/frameworks")
        || lower.starts_with("c:\\program files")
        || lower.contains("/library/application support/aidt")
        || lower.contains("/.ollama")
        || lower.contains("\\appdata\\roaming\\aidt")
        || lower.contains("\\appdata\\local\\aidt")
        || lower.contains("\\appdata\\local\\programs\\ollama")
}

fn real_home_candidates() -> Vec<PathBuf> {
    let mut homes = Vec::new();
    for key in ["HOME", "USERPROFILE"] {
        if let Some(val) = first_configured_env(&[key]) {
            let norm = normalize_lexical(Path::new(&val));
            if !norm.as_os_str().is_empty() && !homes.contains(&norm) {
                homes.push(norm);
            }
        }
    }
    if let Some(user) = first_configured_env(&["USER", "LOGNAME"]) {
        #[cfg(target_os = "macos")]
        let os_home = PathBuf::from("/Users").join(&user);
        #[cfg(target_os = "linux")]
        let os_home = PathBuf::from("/home").join(&user);
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        let os_home = PathBuf::new();
        if !os_home.as_os_str().is_empty() && !homes.contains(&os_home) {
            homes.push(os_home);
        }
    }
    homes
}

fn is_lexically_forbidden_host_path(candidate: &Path, roots: &[PathBuf]) -> bool {
    if is_forbidden_system_or_host_app_path(candidate) {
        return true;
    }
    let cand_norm = normalize_lexical(candidate);
    real_home_candidates().into_iter().any(|home| {
        cand_norm.starts_with(&home)
            && !roots.iter().any(|r| cand_norm.starts_with(normalize_lexical(r)) || candidate.starts_with(r))
    })
}

fn canonicalize_root_or_child(raw: &Path) -> Option<PathBuf> {
    if raw.as_os_str().is_empty() || is_forbidden_system_or_host_app_path(raw) {
        return None;
    }
    let norm = normalize_lexical(raw);
    if real_home_candidates().iter().any(|h| *h == norm) {
        return None;
    }
    if let Ok(canon) = fs::canonicalize(raw) {
        return (!is_forbidden_system_or_host_app_path(&canon)).then_some(canon);
    }
    let (mut tail, mut cur) = (Vec::new(), raw);
    while let Some(name) = cur.file_name() {
        tail.push(name.to_os_string());
        cur = cur.parent()?;
        if let Ok(mut built) = fs::canonicalize(cur) {
            for seg in tail.into_iter().rev() {
                built.push(seg);
            }
            return (!is_forbidden_system_or_host_app_path(&built)).then_some(built);
        }
    }
    None
}

pub fn allowed_isolated_roots(data_dir: Option<&Path>, models_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let mut push_root = |p: &Path| {
        if let Some(canon) = canonicalize_root_or_child(p) {
            if !roots.contains(&canon) {
                roots.push(canon);
            }
        }
    };
    if let Some(d) = data_dir { push_root(d); }
    if let Some(m) = models_dir { push_root(m); }
    for key in ["AIDT_DATA_DIR", "AIDT_MODELS_DIR", "WORKSPACEX_DATA_DIR", "WORKSPACEX_MODELS_DIR", "AIDT_BUNDLED_RESOURCES_DIR"] {
        if let Some(val) = first_configured_env(&[key]) {
            push_root(Path::new(&val));
        }
    }
    roots
}

pub fn is_path_within_isolated_roots(candidate: &Path, roots: &[PathBuf]) -> bool {
    if candidate.as_os_str().is_empty() || roots.is_empty() || is_lexically_forbidden_host_path(candidate, roots) {
        return false;
    }
    let Ok(canonical_candidate) = fs::canonicalize(candidate) else { return false };
    !is_lexically_forbidden_host_path(&canonical_candidate, roots)
        && roots.iter().any(|canonical_root| canonical_candidate.starts_with(canonical_root))
}

pub fn ensure_isolated_host_process_ops_allowed(op: &str) -> Result<(), String> {
    if is_isolated_mode() {
        return Err(format!("isolated_mode_blocks_host_process_op:{op}"));
    }
    Ok(())
}

pub fn ensure_model_delete_allowed(models_dir: &Path, target_dir: &Path) -> Result<(), String> {
    if is_isolated_mode() {
        let env_roots = allowed_isolated_roots(None, None);
        if env_roots.is_empty() || !is_path_within_isolated_roots(models_dir, &env_roots) {
            return Err("isolated_mode_models_dir_outside_isolated_roots".to_string());
        }
        if is_lexically_forbidden_host_path(target_dir, &env_roots) {
            return Err("isolated_mode_model_delete_forbidden_host_path".to_string());
        }
    }
    let models_canon = fs::canonicalize(models_dir).map_err(|_| "model_delete_models_dir_not_found".to_string())?;
    let sym_meta = fs::symlink_metadata(target_dir).map_err(|_| "model_delete_target_not_found".to_string())?;
    let target_canon = fs::canonicalize(target_dir).map_err(|_| {
        if is_isolated_mode() { "isolated_mode_model_delete_broken_symlink" } else { "model_delete_target_unresolvable" }.to_string()
    })?;
    if target_canon == models_canon || !target_canon.starts_with(&models_canon) {
        return Err("model_delete_outside_models_root".to_string());
    }
    if sym_meta.file_type().is_symlink() {
        return Err(if is_isolated_mode() { "isolated_mode_model_delete_symlink_rejected" } else { "model_delete_symlink_rejected" }.to_string());
    }
    if is_isolated_mode() && !is_path_within_isolated_roots(&target_canon, &allowed_isolated_roots(None, None)) {
        return Err("isolated_mode_model_delete_outside_isolated_roots".to_string());
    }
    Ok(())
}

#[cfg(test)]
pub(crate) async fn run_env_test_in_child() -> bool {
    // A lock between writers cannot protect other tests that read process-wide routing settings.
    // Only the child runs this test's body. Its environment goes away even if an assertion fails.
    const CHILD_TEST: &str = "AIDT_ENV_TEST_CHILD";
    let thread = std::thread::current();
    let name = thread.name().expect("expected a named libtest thread");
    if let Ok(child_name) = std::env::var(CHILD_TEST) {
        assert_eq!(child_name, name, "unexpected test in isolated process");
        return false;
    }

    const ROUTING_VARS: &[&str] = &[
        "AIDT_ISOLATED_MODE", "WORKSPACEX_ISOLATED_MODE",
        "AIDT_ISOLATED_ALLOWED_OLLAMA_PORT", "WSX_ISOLATED_ALLOWED_OLLAMA_PORT", "AIDT_ISOLATED_OLLAMA_PORT",
        "AIDT_ISOLATED_ALLOWED_IMAGE_PORT", "WSX_ISOLATED_ALLOWED_IMAGE_PORT", "AIDT_ISOLATED_IMAGE_PORT",
        "WSX_ISOLATED_ALLOWED_GATEWAY_PORT", "AIDT_ISOLATED_ALLOWED_GATEWAY_PORT", "AIDT_CORE_GATEWAY_URL",
        "WORKSPACEX_POLICY_PATH", "WSX_GATEWAY_URL",
        "AIDT_DATA_DIR", "AIDT_MODELS_DIR", "WORKSPACEX_DATA_DIR", "WORKSPACEX_MODELS_DIR", "AIDT_BUNDLED_RESOURCES_DIR",
    ];

    let mut cmd = tokio::process::Command::new(std::env::current_exe().unwrap());
    cmd.args(["--exact", name, "--nocapture", "--test-threads=1"])
        .env(CHILD_TEST, name)
        .kill_on_drop(true);
    for key in ROUTING_VARS {
        cmd.env_remove(key);
    }
    let output = tokio::time::timeout(std::time::Duration::from_secs(30), cmd.output())
        .await
        .unwrap_or_else(|_| panic!("isolated test timed out: {name}"))
        .expect("start isolated test process");
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && stdout.contains(name),
        "isolated test {name} failed or did not run: {stdout}\n{}",
        String::from_utf8_lossy(&output.stderr)
    );
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::{HeaderMap, StatusCode}, routing::post, Json, Router};
    use serde_json::{json, Value};
    use std::sync::{atomic::{AtomicUsize, Ordering}, Arc};
    use uuid::Uuid;

    fn make_sandbox(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("wsx-r12-iso-{tag}-{}", Uuid::new_v4()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[tokio::test]
    async fn test_1_isolated_port_allowlist_rejects_11434_and_unallowlisted_allows_exact() {
        if run_env_test_in_child().await {
            return;
        }
        let l1 = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let l2 = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let (p1, p2) = (l1.local_addr().unwrap().port(), l2.local_addr().unwrap().port());
        assert!(p1 != p2 && p1 != DEFAULT_HOST_OLLAMA_PORT && p2 != DEFAULT_HOST_OLLAMA_PORT);

        assert!(ensure_isolated_ollama_port_allowed(DEFAULT_HOST_OLLAMA_PORT).is_ok());
        std::env::set_var("AIDT_ISOLATED_MODE", "1");
        assert_eq!(ensure_isolated_ollama_port_allowed(0).unwrap_err(), "isolated_mode_ollama_port_not_allowlisted");
        assert_eq!(ensure_isolated_ollama_port_allowed(11434).unwrap_err(), "isolated_mode_blocks_host_ollama_port_11434");
        assert_eq!(ensure_isolated_ollama_port_allowed(p1).unwrap_err(), "isolated_mode_ollama_port_not_allowlisted");
        std::env::set_var("AIDT_ISOLATED_ALLOWED_OLLAMA_PORT", "11434");
        assert_eq!(ensure_isolated_ollama_port_allowed(11434).unwrap_err(), "isolated_mode_blocks_host_ollama_port_11434");

        std::env::set_var("AIDT_ISOLATED_ALLOWED_OLLAMA_PORT", p2.to_string());
        assert_eq!(ensure_isolated_ollama_port_allowed(p1).unwrap_err(), "isolated_mode_ollama_port_not_allowlisted");
        assert!(ensure_isolated_ollama_port_allowed(p2).is_ok());
        assert!(ensure_isolated_image_port_allowed(DEFAULT_HOST_IMAGE_PORT).is_err());
        assert!(ensure_isolated_image_port_allowed(p1).is_err());
        std::env::set_var("WSX_ISOLATED_ALLOWED_IMAGE_PORT", p2.to_string());
        assert!(ensure_isolated_image_port_allowed(p2).is_ok());
    }

    #[tokio::test]
    async fn test_2_ppt_slides_llm_and_generate_json_blocked_with_zero_http_hits() {
        if run_env_test_in_child().await {
            return;
        }
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_port = listener.local_addr().unwrap().port();
        let hits = Arc::new(AtomicUsize::new(0));
        let hc = Arc::clone(&hits);
        let srv = tokio::spawn(async move { while listener.accept().await.is_ok() { hc.fetch_add(1, Ordering::SeqCst); } });

        std::env::set_var("WORKSPACEX_ISOLATED_MODE", "true");
        let err = crate::ollama::generate_json("qwen3.5:4b", mock_port, "s", "p", json!({"type":"object"}), 0.2, 64).await.unwrap_err();
        assert_eq!(err, "isolated_mode_ollama_port_not_allowlisted");
        let ws = json!({ "title": "Isolated Deck", "steps": [] });
        let (_title, _sub, slides) = crate::generate_ppt_slides_llm(&ws, 4, "", "default", "qwen3.5:4b", mock_port).await;
        assert_eq!((slides.len(), hits.load(Ordering::SeqCst)), (4, 0));
        srv.abort();
    }

    #[tokio::test]
    async fn test_3_symlink_escape_rejected_and_data_dir_parent_not_trusted() {
        if run_env_test_in_child().await {
            return;
        }
        let sb = make_sandbox("c03");
        let profile = sb.join("profile");
        let (data_dir, models_dir, sibling, outside) = (
            profile.join("workshops"), profile.join("models"), profile.join("parent-sibling"), sb.join("outside-secret"),
        );
        for d in [&data_dir, &models_dir, &sibling, &outside] { fs::create_dir_all(d).unwrap(); }
        let (valid_weight, sibling_secret, outside_secret) = (models_dir.join("valid.gguf"), sibling.join("host.db"), outside.join("secret.gguf"));
        for f in [&valid_weight, &sibling_secret, &outside_secret] { fs::write(f, b"synthetic").unwrap(); }
        #[cfg(unix)]
        {
            fs::create_dir_all(data_dir.join("sdcpp-runtime")).unwrap();
            std::os::unix::fs::symlink(&outside_secret, models_dir.join("escape.gguf")).unwrap();
            std::os::unix::fs::symlink(&outside_secret, data_dir.join("sdcpp-runtime").join("sd-cli")).unwrap();
        }

        std::env::set_var("AIDT_ISOLATED_MODE", "1");
        std::env::set_var("AIDT_DATA_DIR", &data_dir);
        std::env::set_var("AIDT_MODELS_DIR", &models_dir);
        let roots = allowed_isolated_roots(None, None);
        assert!(is_path_within_isolated_roots(&valid_weight, &roots));
        assert!(!is_path_within_isolated_roots(&sibling_secret, &roots));
        #[cfg(unix)]
        assert!(!is_path_within_isolated_roots(&models_dir.join("escape.gguf"), &roots) && crate::image::find_sdcpp_binary(&data_dir).is_none());
        assert!(!is_path_within_isolated_roots(Path::new("/opt/homebrew/bin/ollama"), &roots));
        assert!(!is_path_within_isolated_roots(Path::new("/Applications/Ollama.app/Contents/Resources/ollama"), &roots));
        let _ = fs::remove_dir_all(&sb);
    }

    #[tokio::test]
    async fn test_4_model_delete_rejects_symlink_and_outside_root_allows_valid_catalog_dir() {
        if run_env_test_in_child().await {
            return;
        }
        let sb = make_sandbox("del");
        let (iso_models, out_models) = (sb.join("iso-models"), sb.join("outside-models"));
        let (out_flux, out_qwen, valid_qwen) = (
            out_models.join("flux2-klein-4b"), out_models.join("qwen3-tts-q5-k"), iso_models.join("qwen3-tts-q5-k"),
        );
        for d in [&iso_models, &out_flux, &out_qwen, &valid_qwen] { fs::create_dir_all(d).unwrap(); }
        fs::write(out_flux.join("keep.gguf"), b"host-flux").unwrap();
        fs::write(out_qwen.join("keep.gguf"), b"host-qwen").unwrap();
        fs::write(valid_qwen.join("model.gguf"), b"iso-qwen").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&out_flux, iso_models.join("flux2-klein-4b")).unwrap();

        std::env::set_var("AIDT_ISOLATED_MODE", "1");
        std::env::set_var("AIDT_MODELS_DIR", &iso_models);
        let mgr = crate::models::ModelManager::new();
        assert_eq!(ensure_model_delete_allowed(&out_models, &out_qwen).unwrap_err(), "isolated_mode_models_dir_outside_isolated_roots");
        #[cfg(unix)]
        {
            assert_eq!(mgr.delete_model("flux2-klein-4b", &iso_models, 11434).await.unwrap_err(), "model_delete_outside_models_root");
            assert!(out_flux.join("keep.gguf").is_file());
        }
        mgr.delete_model("qwen3-tts-q5-k", &iso_models, 11434).await.unwrap();
        assert!(!valid_qwen.exists() && out_qwen.join("keep.gguf").is_file());
        let _ = fs::remove_dir_all(&sb);
    }

    #[tokio::test]
    async fn test_5_host_process_ops_blocked_in_isolated_mode() {
        if run_env_test_in_child().await {
            return;
        }
        assert!(ensure_isolated_host_process_ops_allowed("lsof_sweep").is_ok());
        std::env::set_var("AIDT_ISOLATED_MODE", "yes");
        for op in ["lsof_sweep", "pip_bootstrap", "host_service_shutdown"] {
            assert_eq!(ensure_isolated_host_process_ops_allowed(op).unwrap_err(), format!("isolated_mode_blocks_host_process_op:{op}"));
        }
        let sb = make_sandbox("c05");
        fs::create_dir_all(sb.join("image-engine")).unwrap();
        fs::write(sb.join("image-engine").join("sd15_lcm_server.py"), b"# stub").unwrap();
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let p = l.local_addr().unwrap().port();
        drop(l);
        std::env::set_var("AIDT_ISOLATED_ALLOWED_IMAGE_PORT", p.to_string());
        std::env::set_var("AIDT_DATA_DIR", &sb);
        assert_eq!(crate::image::start_image_engine(&sb, p).await.unwrap_err(), "isolated_mode_blocks_host_process_op:pip_bootstrap");
        let _ = fs::remove_dir_all(&sb);
    }

    #[tokio::test]
    async fn test_6_cloud_llm_authorized_loopback_gateway_works_in_isolated_mode() {
        if run_env_test_in_child().await {
            return;
        }
        let gw_hits = Arc::new(AtomicUsize::new(0));
        let ghc = Arc::clone(&gw_hits);
        let app = Router::new().route("/v1/runtime/execute", post(move |Json(_): Json<Value>| {
            let h = Arc::clone(&ghc);
            async move { h.fetch_add(1, Ordering::SeqCst); (StatusCode::OK, Json(json!({"ok": true, "output": {"text": "iso-cloud-ok"}}))) }
        }));
        let gw_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let gw_port = gw_listener.local_addr().unwrap().port();
        let gw_srv = tokio::spawn(async move { let _ = axum::serve(gw_listener, app).await; });
        let trap = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let trap_port = trap.local_addr().unwrap().port();
        let trap_hits = Arc::new(AtomicUsize::new(0));
        let thc = Arc::clone(&trap_hits);
        let trap_srv = tokio::spawn(async move { while trap.accept().await.is_ok() { thc.fetch_add(1, Ordering::SeqCst); } });

        std::env::set_var("AIDT_ISOLATED_MODE", "1");
        std::env::set_var("AIDT_CORE_GATEWAY_URL", format!("http://127.0.0.1:{gw_port}"));
        std::env::set_var("WSX_ISOLATED_ALLOWED_GATEWAY_PORT", gw_port.to_string());
        let req = json!({
            "cloud": {
                "enabled": true, "preset": "hybrid-cn", "slotId": "chat.reasoning", "selectionMode": "explicit-user",
                "modelId": "qwen4-max", "provider": "dashscope", "explicitUserCloudConsent": true,
                "authorizationBinding": { "userId": "u-iso", "modelId": "qwen4-max", "provider": "dashscope" }
            }
        });
        let ctx = crate::cloud_llm::parse_cloud_context_from_request(&HeaderMap::new(), &req).unwrap().unwrap();
        let out = crate::cloud_llm::ACTIVE_CLOUD_LLM
            .scope(Some(ctx), crate::ollama::generate_text("qwen3.5:4b", trap_port, "s", "hi", None, 0.2, 32))
            .await
            .unwrap();
        assert_eq!((out.as_str(), gw_hits.load(Ordering::SeqCst), trap_hits.load(Ordering::SeqCst)), ("iso-cloud-ok", 1, 0));

        std::env::set_var("WSX_ISOLATED_ALLOWED_GATEWAY_PORT", trap_port.to_string());
        assert!(crate::cloud_llm::parse_cloud_context_from_request(&HeaderMap::new(), &req).is_err());
        gw_srv.abort();
        trap_srv.abort();
    }
}
