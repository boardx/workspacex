//! The local image endpoint also serves production artwork. Only an explicit
//! on-device trial may request a smaller, lower-step diagnostic image.
use axum::http::HeaderMap;
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Profile {
    Standard,
    TrialPreview,
}

impl Profile {
    pub(super) fn from_request(headers: &HeaderMap, body: &Value) -> Result<Self, &'static str> {
        let trial = headers
            .get(super::local_trial::HEADER)
            .is_some_and(|value| value == "1");
        let preview = match body.get("trialPreview") {
            None | Some(Value::Bool(false)) => false,
            Some(Value::Bool(true)) => true,
            _ => return Err("trialPreview must be a boolean"),
        };
        if preview && !trial {
            return Err("trialPreview requires a local trial request");
        }
        // Never let either trial mode inherit a cloud policy from the gateway.
        if trial && body.get("policyPreset").and_then(Value::as_str) != Some("local-only") {
            return Err("image trials require local-only policy");
        }
        Ok(if preview {
            Self::TrialPreview
        } else {
            Self::Standard
        })
    }

    fn sampling_args(self) -> [&'static str; 6] {
        let (side, steps) = match self {
            Self::Standard => ("512", "4"),
            Self::TrialPreview => ("320", "2"),
        };
        ["-W", side, "-H", side, "--steps", steps]
    }
}

// Follow the model manager's configured roots, including custom storage and
// legacy aliases. Existing manually installed packs may have no .complete file.
fn resolve_pack(models_dir: &Path) -> Option<PathBuf> {
    let item = crate::models::find_catalog_item("flux2-klein-4b")?;
    let legacy = crate::config::legacy_models_search_dirs(models_dir);
    for root in std::iter::once(models_dir).chain(legacy.iter().map(PathBuf::as_path)) {
        for name in std::iter::once(item.local_subdir)
            .chain(crate::models::legacy_subdirs_for(item.id).iter().copied())
        {
            let dir = root.join(name);
            if crate::models::FLUX2_KLEIN_4B_PACK_FILES
                .iter()
                .all(|file| dir.join(file.local_rel_path).is_file())
            {
                return Some(dir);
            }
        }
    }
    None
}

pub(super) async fn generate(
    state: &super::GatewayState,
    prompt: &str,
    out_path: &Path,
    profile: Profile,
) -> Result<(), String> {
    let sd_cli = crate::models::find_sdcpp_cli_binary(&state.data_root_dir).ok_or_else(|| {
        "本机未安装 stable-diffusion.cpp (sd-cli) 生图运行时，请在「模型管理」点击「安装绘图运行时」。"
            .to_string()
    })?;
    let Some(dir) = resolve_pack(&state.models_dir) else {
        return Err(
            "本机尚未下载完整的 FLUX.2 Klein 4B 模型包，请在「模型管理 → 多模态本地模型管理」下载 flux2-klein-4b。"
                .to_string(),
        );
    };

    let diffusion = dir.join("flux-2-klein-4b-Q4_K_M.gguf");
    let vae = dir.join("flux2-vae.safetensors");
    let llm = dir.join("Qwen3-4B-Instruct-2507-Q4_K_M.gguf");
    let out_owned = out_path.to_path_buf();
    let prompt_owned = prompt.to_string();

    let output = tokio::task::spawn_blocking(move || {
        let mut cmd = std::process::Command::new(&sd_cli);
        cmd.arg("--diffusion-model")
            .arg(&diffusion)
            .arg("--vae")
            .arg(&vae)
            .arg("--llm")
            .arg(&llm)
            .arg("-p")
            .arg(&prompt_owned)
            .args(profile.sampling_args())
            .arg("--cfg-scale")
            .arg("1.0")
            .arg("--diffusion-fa")
            .arg("-o")
            .arg(&out_owned);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        cmd.output()
    })
    .await
    .map_err(|e| format!("sd-cli 任务异常: {e}"))?
    .map_err(|e| format!("无法启动 sd-cli: {e}"))?;

    if !output.status.success() || !out_path.exists() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let tail: String = stderr
            .chars()
            .rev()
            .take(240)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        return Err(format!("FLUX.2 本地生图执行失败: {}", tail.trim()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn trial_headers() -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(super::super::local_trial::HEADER, "1".parse().unwrap());
        headers
    }

    #[test]
    fn configured_models_folder_accepts_a_complete_legacy_pack() {
        let root = std::env::temp_dir().join(format!("wsx-flux-{}", uuid::Uuid::new_v4()));
        let models = root.join("custom");
        let dir = models.join("flux-2-klein-4b");
        std::fs::create_dir_all(&dir).unwrap();
        assert!(resolve_pack(&models).is_none());
        for file in crate::models::FLUX2_KLEIN_4B_PACK_FILES {
            std::fs::write(dir.join(file.local_rel_path), b"weight").unwrap();
        }
        assert_eq!(resolve_pack(&models), Some(dir));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn quick_trial_reduces_pixels_and_steps_only_on_explicit_request() {
        let trial = trial_headers();
        let body = json!({"policyPreset":"local-only", "trialPreview":true});
        let profile = Profile::from_request(&trial, &body).unwrap();
        assert_eq!(
            profile.sampling_args(),
            ["-W", "320", "-H", "320", "--steps", "2"]
        );
        let local = json!({"policyPreset":"local-only"});
        for (headers, request) in [
            (HeaderMap::new(), json!({})),
            (HeaderMap::new(), local.clone()),
            (trial.clone(), local),
            (
                trial,
                json!({"policyPreset":"local-only", "trialPreview":false}),
            ),
        ] {
            assert_eq!(
                Profile::from_request(&headers, &request)
                    .unwrap()
                    .sampling_args(),
                ["-W", "512", "-H", "512", "--steps", "4"]
            );
        }
    }

    #[test]
    fn neither_trial_mode_may_inherit_or_request_cloud_routing() {
        let trial = trial_headers();
        for request in [
            json!({}),
            json!({"trialPreview":true}),
            json!({"policyPreset":"cloud-first","trialPreview":true}),
            json!({"policyPreset":"cloud-first"}),
            json!({"policyPreset":"local-only","trialPreview":"true"}),
        ] {
            assert!(Profile::from_request(&trial, &request).is_err());
        }
        let preview = json!({"policyPreset":"local-only","trialPreview":true});
        assert!(Profile::from_request(&HeaderMap::new(), &preview).is_err());
    }
}
