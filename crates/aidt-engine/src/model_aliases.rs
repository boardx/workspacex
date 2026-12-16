use std::path::{Path, PathBuf};

pub fn subdir_aliases_for(subdir: &str) -> &'static [&'static str] {
    match subdir {
        "qwen3-tts-q5-k" | "qwen3-tts-0.6b-customvoice" => &["qwen3-tts-q5-k", "qwen3-tts-0.6b-customvoice"],
        "flux2-klein-4b" | "flux-2-klein-4b" => &["flux2-klein-4b", "flux-2-klein-4b"],
        "sensevoice-small-int8" | "sherpa-sense-voice" => &["sensevoice-small-int8", "sherpa-sense-voice"],
        _ => &[],
    }
}

fn env_flag_truthy(key: &str) -> bool {
    std::env::var(key)
        .ok()
        .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
}

fn non_empty_env_path(key: &str) -> Option<PathBuf> {
    std::env::var(key).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).map(PathBuf::from)
}

pub fn is_temp_model_path(path: &Path) -> bool {
    let temp = std::env::temp_dir();
    path.starts_with(&temp)
        || path.starts_with("/tmp")
        || path.starts_with("/private/tmp")
        || path.starts_with("/var/folders")
        || path.starts_with("/private/var/folders")
}

pub fn is_isolated_model_root(primary_models_dir: &Path) -> bool {
    if env_flag_truthy("AIDT_ISOLATED_MODE")
        || env_flag_truthy("WORKSPACEX_ISOLATED_MODE")
        || is_temp_model_path(primary_models_dir)
    {
        return true;
    }
    let home = non_empty_env_path("HOME").or_else(|| non_empty_env_path("USERPROFILE"));
    home.is_none_or(|h| !primary_models_dir.starts_with(&h))
}

pub const SHARED_MODEL_BUNDLE_IDS: &[&str] = &[
    "com.workspacex.local",
    "us.workspacex.desktop",
    "us.boardx.workspacex",
    "WorkspaceX",
    "com.workspacex.aidt",
    "AIDT",
];

fn build_candidate_model_roots_for_env(
    primary_models_dir: &Path,
    isolated_env: bool,
    home: Option<&Path>,
    localappdata: Option<&Path>,
    appdata: Option<&Path>,
    enforce_temp_short_circuit: bool,
) -> Vec<PathBuf> {
    let mut roots = vec![primary_models_dir.to_path_buf()];
    if isolated_env || (enforce_temp_short_circuit && is_temp_model_path(primary_models_dir)) {
        return roots;
    }
    let Some(home_dir) = home.filter(|h| primary_models_dir.starts_with(h)) else {
        return roots;
    };

    let app_support = home_dir.join("Library").join("Application Support");
    let mut shared = Vec::new();
    shared.push(home_dir.join(".workspacex").join("models"));
    for id in SHARED_MODEL_BUNDLE_IDS {
        shared.push(app_support.join(id).join("models"));
    }
    shared.push(home_dir.join(".aidt").join("models"));

    if let Some(lad) = localappdata.filter(|p| !enforce_temp_short_circuit || !is_temp_model_path(p)) {
        for id in SHARED_MODEL_BUNDLE_IDS {
            shared.push(lad.join(id).join("models"));
        }
    } else {
        let win_local = home_dir.join("AppData").join("Local");
        for id in SHARED_MODEL_BUNDLE_IDS {
            shared.push(win_local.join(id).join("models"));
        }
    }

    if let Some(ad) = appdata.filter(|p| !enforce_temp_short_circuit || !is_temp_model_path(p)) {
        for id in SHARED_MODEL_BUNDLE_IDS {
            shared.push(ad.join(id).join("models"));
        }
    } else {
        let win_roaming = home_dir.join("AppData").join("Roaming");
        for id in SHARED_MODEL_BUNDLE_IDS {
            shared.push(win_roaming.join(id).join("models"));
        }
    }

    for cand in shared {
        if cand.is_dir() && !roots.contains(&cand) {
            roots.push(cand);
        }
    }
    roots
}

fn build_candidate_model_roots(
    primary_models_dir: &Path,
    isolated_env: bool,
    home: Option<&Path>,
    appdata: Option<&Path>,
) -> Vec<PathBuf> {
    build_candidate_model_roots_for_env(primary_models_dir, isolated_env, home, None, appdata, true)
}

pub fn candidate_model_roots(primary_models_dir: &Path) -> Vec<PathBuf> {
    let isolated = env_flag_truthy("AIDT_ISOLATED_MODE") || env_flag_truthy("WORKSPACEX_ISOLATED_MODE");
    let home = non_empty_env_path("HOME").or_else(|| non_empty_env_path("USERPROFILE"));
    let localappdata = non_empty_env_path("LOCALAPPDATA");
    let appdata = non_empty_env_path("APPDATA");
    build_candidate_model_roots_for_env(
        primary_models_dir,
        isolated,
        home.as_deref(),
        localappdata.as_deref(),
        appdata.as_deref(),
        true,
    )
}

pub fn resolve_ready_model_subdir_in_roots<F: Fn(&Path) -> bool>(
    roots: &[PathBuf],
    primary_models_dir: &Path,
    subdir: &str,
    is_ready: F,
) -> PathBuf {
    let aliases = subdir_aliases_for(subdir);
    for root in roots {
        let direct = root.join(subdir);
        if direct.is_dir() && is_ready(&direct) {
            return direct;
        }
        for &alias in aliases {
            if alias != subdir {
                let candidate = root.join(alias);
                if candidate.is_dir() && is_ready(&candidate) {
                    return candidate;
                }
            }
        }
    }
    primary_models_dir.join(subdir)
}

pub fn resolve_ready_model_subdir<F: Fn(&Path) -> bool>(
    primary_models_dir: &Path,
    subdir: &str,
    is_ready: F,
) -> PathBuf {
    let roots = candidate_model_roots(primary_models_dir);
    resolve_ready_model_subdir_in_roots(&roots, primary_models_dir, subdir, is_ready)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use uuid::Uuid;

    fn make_sandbox(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("aidt-alias-{tag}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_workspacex_qwen3_tts_customvoice_reused_by_q5_k() {
        let sandbox = make_sandbox("qwen-reuse");
        let aidt_root = sandbox.join("aidt-models");
        let wsx_root = sandbox.join("workspacex-models");
        let wsx_tts = wsx_root.join("qwen3-tts-0.6b-customvoice");
        fs::create_dir_all(&aidt_root).unwrap();
        fs::create_dir_all(&wsx_tts).unwrap();
        let bin_name = if cfg!(windows) { "speech.exe" } else { "speech" };
        fs::write(wsx_tts.join(bin_name), b"stub-bin").unwrap();
        fs::write(wsx_tts.join("model.gguf"), vec![7u8; 4096]).unwrap();

        let roots = vec![aidt_root.clone(), wsx_root];
        let resolved = resolve_ready_model_subdir_in_roots(&roots, &aidt_root, "qwen3-tts-q5-k", |d| {
            crate::models::is_qwen3_tts_dir_ready_with_expected(d, 4096)
        });
        assert_eq!(resolved, wsx_tts);
        assert!(!aidt_root.join("qwen3-tts-q5-k").exists());
        assert_eq!(subdir_aliases_for("flux-2-klein-4b"), &["flux2-klein-4b", "flux-2-klein-4b"]);
        assert_eq!(subdir_aliases_for("sherpa-sense-voice"), &["sensevoice-small-int8", "sherpa-sense-voice"]);
        let _ = fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn test_truncated_alias_dir_rejected_preserving_b04_strictness() {
        let sandbox = make_sandbox("b04-strict");
        let aidt_root = sandbox.join("aidt-models");
        let wsx_root = sandbox.join("workspacex-models");
        let wsx_tts = wsx_root.join("qwen3-tts-0.6b-customvoice");
        let wsx_flux = wsx_root.join("flux-2-klein-4b");
        fs::create_dir_all(&wsx_tts).unwrap();
        fs::create_dir_all(&wsx_flux).unwrap();
        let bin_name = if cfg!(windows) { "speech.exe" } else { "speech" };
        fs::write(wsx_tts.join(".complete.json"), r#"{"completed":true}"#).unwrap();
        fs::write(wsx_tts.join(bin_name), b"stub-bin").unwrap();
        fs::write(wsx_tts.join("model.gguf"), vec![1u8; 512]).unwrap();

        let roots = vec![aidt_root.clone(), wsx_root];
        let tts_resolved = resolve_ready_model_subdir_in_roots(&roots, &aidt_root, "qwen3-tts-q5-k", |d| {
            crate::models::is_qwen3_tts_dir_ready_with_expected(d, 4096)
        });
        assert_eq!(tts_resolved, aidt_root.join("qwen3-tts-q5-k"));

        fs::write(wsx_flux.join(".complete.json"), r#"{"completed":true}"#).unwrap();
        fs::write(wsx_flux.join("flux-2-klein-4b-Q4_K_M.gguf"), vec![2u8; 512]).unwrap();
        let pack = &[("r", "f", "flux-2-klein-4b-Q4_K_M.gguf", 4096u64)];
        let flux_resolved = resolve_ready_model_subdir_in_roots(&roots, &aidt_root, "flux2-klein-4b", |d| {
            crate::models::is_pack_files_ready(d, pack)
        });
        assert_eq!(flux_resolved, aidt_root.join("flux2-klein-4b"));
        let _ = fs::remove_dir_all(&sandbox);
    }

    #[test]
    fn test_isolated_mode_and_tmp_primary_never_scan_host_home() {
        let tmp_primary = make_sandbox("iso-guard").join("models");
        assert_eq!(candidate_model_roots(&tmp_primary), vec![tmp_primary.clone()]);
        assert_eq!(candidate_model_roots(Path::new("/tmp/wsx-unit/models")), vec![PathBuf::from("/tmp/wsx-unit/models")]);
        assert_eq!(candidate_model_roots(Path::new("/opt/wsx-outside-home/models")), vec![PathBuf::from("/opt/wsx-outside-home/models")]);
        let fake_home = Path::new("/Users/synthetic-iso-user");
        let inside_home = fake_home.join("AIDT").join("models");
        assert_eq!(build_candidate_model_roots(&inside_home, true, Some(fake_home), None), vec![inside_home]);
        assert_eq!(
            candidate_model_roots(Path::new("/var/folders/ab/cd/T/wsx/models")),
            vec![PathBuf::from("/var/folders/ab/cd/T/wsx/models")]
        );
        assert_eq!(
            candidate_model_roots(Path::new("/private/var/folders/ab/cd/T/wsx/models")),
            vec![PathBuf::from("/private/var/folders/ab/cd/T/wsx/models")]
        );

        let sandbox_home = make_sandbox("shared-bundles").join("home");
        let primary = sandbox_home.join(".workspacex").join("models");
        let tauri_local = sandbox_home
            .join("Library")
            .join("Application Support")
            .join("com.workspacex.local")
            .join("models");
        let boardx_id = sandbox_home
            .join("Library")
            .join("Application Support")
            .join("us.boardx.workspacex")
            .join("models");
        let dot_aidt = sandbox_home.join(".aidt").join("models");
        fs::create_dir_all(&primary).unwrap();
        fs::create_dir_all(&tauri_local).unwrap();
        fs::create_dir_all(&boardx_id).unwrap();
        fs::create_dir_all(&dot_aidt).unwrap();

        let roots = build_candidate_model_roots_for_env(
            &primary,
            false,
            Some(&sandbox_home),
            None,
            None,
            false,
        );
        assert_eq!(roots, vec![primary, tauri_local, boardx_id, dot_aidt]);
        if let Some(p) = sandbox_home.parent() {
            let _ = fs::remove_dir_all(p);
        }
        if let Some(p) = tmp_primary.parent() {
            let _ = fs::remove_dir_all(p);
        }
    }
}
