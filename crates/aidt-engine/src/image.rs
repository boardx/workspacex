mod sdcpp_runtime;
pub(super) mod ui_prompt;

use crate::ollama;
use base64::Engine as _;
use reqwest::Client;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

static MANAGED_IMAGE: Mutex<Option<(u16, Child)>> = Mutex::new(None);

struct BootstrapState {
    running: bool,
    stage: String,
    error: Option<String>,
}

static IMAGE_BOOTSTRAP: Mutex<BootstrapState> = Mutex::new(BootstrapState {
    running: false,
    stage: String::new(),
    error: None,
});

fn set_bootstrap_stage(stage: impl Into<String>) {
    if let Ok(mut guard) = IMAGE_BOOTSTRAP.lock() {
        guard.running = true;
        guard.stage = stage.into();
        guard.error = None;
    }
}

fn finish_bootstrap(error: Option<String>) {
    if let Ok(mut guard) = IMAGE_BOOTSTRAP.lock() {
        guard.running = false;
        guard.stage.clear();
        guard.error = error;
    }
}

fn bootstrap_snapshot() -> (bool, String, Option<String>) {
    if let Ok(guard) = IMAGE_BOOTSTRAP.lock() {
        (guard.running, guard.stage.clone(), guard.error.clone())
    } else {
        (false, String::new(), None)
    }
}

fn configure_hidden_cmd(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

fn loopback_client(timeout_secs: u64) -> Client {
    Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .unwrap_or_else(|_| Client::new())
}

async fn probe_image_health(port: u16) -> Option<Value> {
    if crate::isolation_guard::ensure_isolated_image_port_allowed(port).is_err() {
        return None;
    }
    let client = loopback_client(3);
    if let Ok(res) = client
        .get(format!("http://127.0.0.1:{port}/health"))
        .send()
        .await
    {
        if res.status().is_success() {
            if let Ok(info) = res.json::<Value>().await {
                let model = info
                    .get("model")
                    .and_then(|v| v.as_str())
                    .unwrap_or("SD 1.5 + LCM");
                let device = info.get("device").and_then(|v| v.as_str()).unwrap_or("mps");
                let load_error = info
                    .get("load_error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                if !load_error.is_empty() {
                    return Some(json!({
                        "ok": false,
                        "installing": false,
                        "port": port,
                        "model": model,
                        "device": device,
                        "loadError": load_error,
                        "message": format!("图片引擎依赖异常：{load_error}（点击「启动 SD 1.5 + LCM」将自动创建隔离环境并安装依赖）")
                    }));
                }
                return Some(json!({
                    "ok": true,
                    "installing": false,
                    "port": port,
                    "model": model,
                    "device": device,
                    "message": format!("本地图片引擎就绪 · {model} ({device})")
                }));
            }
        }
    }
    None
}

pub fn find_sdcpp_binary(root_dir: &Path) -> Option<PathBuf> {
    let isolated = is_aidt_isolated_mode();
    let wsx_data_dir = std::env::var("WORKSPACEX_DATA_DIR")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let home_dir = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    find_sdcpp_binary_with_roots(
        root_dir,
        wsx_data_dir.as_deref(),
        home_dir.as_deref(),
        isolated,
        true,
    )
}

fn find_sdcpp_binary_with_roots(
    root_dir: &Path,
    wsx_data_dir: Option<&Path>,
    home_dir: Option<&Path>,
    isolated: bool,
    search_system_paths: bool,
) -> Option<PathBuf> {
    let iso_roots = if isolated {
        crate::isolation_guard::allowed_isolated_roots(Some(root_dir), None)
    } else {
        Vec::new()
    };
    if isolated && iso_roots.is_empty() {
        return None;
    }
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(env_dir) = std::env::var("AIDT_SDCPP_RUNTIME") {
        if !env_dir.trim().is_empty() {
            dirs.push(PathBuf::from(env_dir.trim()));
        }
    }
    dirs.push(root_dir.join("sdcpp-runtime"));
    dirs.push(root_dir.join("runtime"));
    if let Some(wsx_dir) = wsx_data_dir {
        dirs.push(wsx_dir.join("runtime"));
        dirs.push(wsx_dir.join("sdcpp-runtime"));
        dirs.push(wsx_dir.join("models").join("flux2-klein-4b").join("sdcpp-runtime"));
        dirs.push(wsx_dir.join("models").join("flux2-klein-4b"));
    }
    if !isolated {
        if let Some(home) = home_dir {
            let wsx_home = home.join(".workspacex");
            dirs.push(wsx_home.join("runtime"));
            dirs.push(wsx_home.join("sdcpp-runtime"));
            dirs.push(wsx_home.join("models").join("flux2-klein-4b").join("sdcpp-runtime"));
            dirs.push(wsx_home.join("models").join("flux2-klein-4b"));
        }
        if let Some(p) = root_dir.parent() {
            dirs.push(p.join("sdcpp-runtime"));
        }
        if search_system_paths {
            if let Ok(exe) = std::env::current_exe() {
                if let Some(exe_dir) = exe.parent() {
                    dirs.push(exe_dir.join("sdcpp-runtime"));
                    dirs.push(exe_dir.to_path_buf());
                    if let Some(exe_parent) = exe_dir.parent() {
                        dirs.push(exe_parent.join("sdcpp-runtime"));
                        dirs.push(exe_parent.join("runtime"));
                    }
                }
            }
            #[cfg(not(windows))]
            {
                #[cfg(target_os = "macos")]
                {
                    dirs.push(PathBuf::from(
                        "/Applications/AIDT.app/Contents/Resources/sdcpp-runtime",
                    ));
                }
                dirs.push(PathBuf::from("/opt/homebrew/bin"));
                dirs.push(PathBuf::from("/usr/local/bin"));
            }
        }
    }
    dirs.push(root_dir.join("third_party").join("sdcpp-macos"));
    dirs.push(root_dir.join("third_party").join("sdcpp-win"));

    let bin_names: &[&str] = if cfg!(windows) {
        &["sd-cli.exe", "sd.exe"]
    } else {
        &["sd-cli", "sd"]
    };
    for d in dirs {
        for name in bin_names {
            for cand in [d.join(name), d.join("bin").join(name)] {
                if isolated && !crate::isolation_guard::is_path_within_isolated_roots(&cand, &iso_roots) {
                    continue;
                }
                if sdcpp_runtime::is_executable(&cand) {
                    return Some(cand);
                }
            }
        }
    }
    if !isolated && search_system_paths {
        if let Some(path_os) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_os) {
                for name in bin_names {
                    let p = dir.join(name);
                    if sdcpp_runtime::is_executable(&p) {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

fn is_aidt_isolated_mode() -> bool {
    crate::isolation_guard::is_isolated_mode()
}

pub fn find_z_image_weights(root_dir: &Path, models_dir: &Path) -> Option<(PathBuf, PathBuf, PathBuf)> {
    let mut dirs: Vec<PathBuf> = vec![
        models_dir.join("z-image-turbo"),
        root_dir.join("data").join("models").join("z-image-turbo"),
    ];
    if !is_aidt_isolated_mode() && !crate::model_aliases::is_isolated_model_root(models_dir) {
        if let Ok(home) = std::env::var("HOME") {
            dirs.push(
                PathBuf::from(&home)
                    .join("Library")
                    .join("Application Support")
                    .join("AIDT")
                    .join("models")
                    .join("z-image-turbo"),
            );
        }
    }
    let iso_roots = is_aidt_isolated_mode()
        .then(|| crate::isolation_guard::allowed_isolated_roots(Some(root_dir), Some(models_dir)));
    for dir in dirs {
        if let Some(ref roots) = iso_roots {
            if !crate::isolation_guard::is_path_within_isolated_roots(&dir, roots) {
                continue;
            }
        }
        if !crate::models::is_sdcpp_pack_dir_ready("z-image-pack", &dir) {
            continue;
        }
        let d = dir.join(crate::models::Z_IMAGE_PACK_FILES[0].2);
        let l = dir.join(crate::models::Z_IMAGE_PACK_FILES[1].2);
        let v = dir.join(crate::models::Z_IMAGE_PACK_FILES[2].2);
        if let Some(ref roots) = iso_roots {
            if [&d, &l, &v]
                .iter()
                .any(|f| !crate::isolation_guard::is_path_within_isolated_roots(f, roots))
            {
                continue;
            }
        }
        return Some((d, l, v));
    }
    None
}

pub fn is_z_image_ready(root_dir: &Path, models_dir: &Path) -> bool {
    find_sdcpp_binary(root_dir).is_some() && find_z_image_weights(root_dir, models_dir).is_some()
}

pub fn find_flux2_klein_weights(root_dir: &Path, models_dir: &Path) -> Option<(PathBuf, PathBuf, PathBuf)> {
    let mut dirs: Vec<PathBuf> = vec![crate::model_aliases::resolve_ready_model_subdir(
        models_dir,
        "flux2-klein-4b",
        |cand| crate::models::is_sdcpp_pack_dir_ready("flux2-klein-pack", cand),
    )];
    for &alias in crate::model_aliases::subdir_aliases_for("flux2-klein-4b") {
        dirs.push(root_dir.join("data").join("models").join(alias));
    }
    if !is_aidt_isolated_mode() && !crate::model_aliases::is_isolated_model_root(models_dir) {
        if let Ok(home) = std::env::var("HOME") {
            dirs.push(
                PathBuf::from(&home)
                    .join("Library")
                    .join("Application Support")
                    .join("AIDT")
                    .join("models")
                    .join("flux2-klein-4b"),
            );
        }
        if let Ok(appdata) = std::env::var("APPDATA") {
            dirs.push(
                PathBuf::from(&appdata)
                    .join("AIDT")
                    .join("models")
                    .join("flux2-klein-4b"),
            );
        }
        if let Ok(local_appdata) = std::env::var("LOCALAPPDATA") {
            dirs.push(
                PathBuf::from(&local_appdata)
                    .join("AIDT")
                    .join("models")
                    .join("flux2-klein-4b"),
            );
        }
    }
    let iso_roots = is_aidt_isolated_mode()
        .then(|| crate::isolation_guard::allowed_isolated_roots(Some(root_dir), Some(models_dir)));
    for dir in dirs {
        if let Some(ref roots) = iso_roots {
            if !crate::isolation_guard::is_path_within_isolated_roots(&dir, roots) {
                continue;
            }
        }
        if !crate::models::is_sdcpp_pack_dir_ready("flux2-klein-pack", &dir) {
            continue;
        }
        let d = dir.join(crate::models::FLUX2_KLEIN_PACK_FILES[0].2);
        let l = dir.join(crate::models::FLUX2_KLEIN_PACK_FILES[1].2);
        let v = dir.join(crate::models::FLUX2_KLEIN_PACK_FILES[2].2);
        if let Some(ref roots) = iso_roots {
            if [&d, &l, &v]
                .iter()
                .any(|f| !crate::isolation_guard::is_path_within_isolated_roots(f, roots))
            {
                continue;
            }
        }
        return Some((d, l, v));
    }
    None
}

pub fn is_flux2_klein_ready(root_dir: &Path, models_dir: &Path) -> bool {
    find_sdcpp_binary(root_dir).is_some() && find_flux2_klein_weights(root_dir, models_dir).is_some()
}

pub async fn generate_with_sdcpp_model(
    root_dir: &Path,
    diffusion: PathBuf,
    llm: PathBuf,
    vae: PathBuf,
    model_label: &str,
    prompt: &str,
    negative_prompt: &str,
    width: i64,
    height: i64,
    steps: i64,
    cfg_scale: f64,
    seed: Option<i64>,
    init_image_data_url: Option<&str>,
    strength: f64,
) -> Result<Value, String> {
    let bin = find_sdcpp_binary(root_dir).ok_or_else(sdcpp_runtime::missing_message)?;
    let eff_w = ((width.clamp(512, 1024) + 32) / 64) * 64;
    let eff_h = ((height.clamp(384, 1024) + 32) / 64) * 64;
    let eff_steps = steps.clamp(2, 16);
    let eff_cfg = cfg_scale.clamp(1.0, 3.0);
    let eff_seed = seed.filter(|&s| s >= 0).unwrap_or_else(|| {
        (uuid::Uuid::new_v4().as_u128() % 2_000_000_000) as i64
    });

    let out_png = std::env::temp_dir().join(format!("aidt-sdcpp-{}.png", uuid::Uuid::new_v4()));
    let mut init_png_path: Option<PathBuf> = None;
    if let Some(raw_url) = init_image_data_url.map(str::trim).filter(|s| !s.is_empty()) {
        let b64_part = raw_url.split_once(',').map(|(_, b)| b).unwrap_or(raw_url);
        if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64_part) {
            let p = std::env::temp_dir().join(format!("aidt-sdcpp-init-{}.png", uuid::Uuid::new_v4()));
            if std::fs::write(&p, bytes).is_ok() {
                init_png_path = Some(p);
            }
        }
    }

    let prompt_owned = prompt.trim().to_string();
    let neg_owned = negative_prompt.trim().to_string();
    let out_clone = out_png.clone();
    let init_clone = init_png_path.clone();
    let label_owned = model_label.to_string();
    let started = Instant::now();

    // Free Unified Memory on 16GB M1/M2/M3 Macs by unloading idle Ollama models right before Metal sd-cli runs!
    // Never probe or unload host Ollama in isolated mode.
    let _ = crate::ollama::unload_idle_models(crate::isolation_guard::DEFAULT_HOST_OLLAMA_PORT).await;

    let run_res = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut cmd = Command::new(&bin);
        configure_hidden_cmd(&mut cmd);
        if let Some(parent) = bin.parent() {
            cmd.current_dir(parent);
        }
        cmd.arg("--diffusion-model")
            .arg(&diffusion)
            .arg("--llm")
            .arg(&llm)
            .arg("--vae")
            .arg(&vae)
            .arg("-p")
            .arg(&prompt_owned)
            .arg("--cfg-scale")
            .arg(format!("{eff_cfg:.2}"))
            .arg("--steps")
            .arg(eff_steps.to_string())
            .arg("-W")
            .arg(eff_w.to_string())
            .arg("-H")
            .arg(eff_h.to_string())
            .arg("--seed")
            .arg(eff_seed.to_string())
            .arg("--diffusion-fa")
            .arg("-o")
            .arg(&out_clone);
        // Only offload weights to CPU / enable VAE tiling on low-RAM machines or large resolutions;
        // on 16GB+ Apple Silicon (with Ollama already unloaded), keeping weights resident in Metal
        // Unified Memory is 3-5x faster (~15-30s instead of 2-3 min).
        let mem_gb = crate::models::detect_hardware_recommendation()
            .get("memoryGb")
            .and_then(|v| v.as_u64())
            .unwrap_or(16);
        let is_apple_silicon = cfg!(target_os = "macos") && std::env::consts::ARCH == "aarch64";
        if !is_apple_silicon || mem_gb < 14 {
            cmd.arg("--offload-to-cpu");
        }
        if (eff_w * eff_h) > (768 * 512) || mem_gb < 14 {
            cmd.arg("--vae-tiling");
        }
        if !neg_owned.is_empty() && eff_cfg > 1.05 {
            cmd.arg("-n").arg(&neg_owned);
        }
        if let Some(ref ip) = init_clone {
            cmd.arg("-i")
                .arg(ip)
                .arg("--strength")
                .arg(format!("{:.2}", strength.clamp(0.4, 0.9)));
        }
        SDCPP_CANCELLED.store(false, std::sync::atomic::Ordering::SeqCst);
        let child = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("启动本地绘图运行时（sd-cli）失败。{}（{e}）", sdcpp_runtime::install_hint()))?;
        let pid = child.id();
        if let Ok(mut pids) = SDCPP_RUNNING_PIDS.lock() {
            pids.push(pid);
        }
        let output_res = child.wait_with_output();
        if let Ok(mut pids) = SDCPP_RUNNING_PIDS.lock() {
            pids.retain(|p| *p != pid);
        }
        let output = output_res.map_err(|e| format!("stable-diffusion.cpp 运行异常：{e}"))?;
        if SDCPP_CANCELLED.swap(false, std::sync::atomic::Ordering::SeqCst) {
            return Err("已停止生成".to_string());
        }
        if !output.status.success() {
            let tail = summarize_cmd_stderr(&output.stderr, &output.stdout);
            return Err(format!("{label_owned} 生图失败（sd-cli {}）{tail}", output.status));
        }
        sdcpp_runtime::read_output(&out_clone, &label_owned)
    })
    .await
    .map_err(|e| format!("{model_label} 任务异常：{e}"))?;

    let _ = std::fs::remove_file(&out_png);
    if let Some(ip) = init_png_path {
        let _ = std::fs::remove_file(&ip);
    }

    let png_bytes = run_res?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(png_bytes);
    Ok(json!({
        "dataUrl": format!("data:image/png;base64,{b64}"),
        "englishPrompt": prompt,
        "elapsedMs": started.elapsed().as_millis() as u64,
        "model": model_label,
        "device": if cfg!(target_os = "macos") { "Metal GPU" } else { "CPU/Vulkan" },
        "params": {
            "width": eff_w,
            "height": eff_h,
            "steps": eff_steps,
            "guidanceScale": eff_cfg,
            "seed": eff_seed
        }
    }))
}

pub async fn generate_with_flux2_klein(
    root_dir: &Path,
    models_dir: &Path,
    prompt: &str,
    negative_prompt: &str,
    width: i64,
    height: i64,
    steps: i64,
    cfg_scale: f64,
    seed: Option<i64>,
    init_image_data_url: Option<&str>,
    strength: f64,
) -> Result<Value, String> {
    let (diffusion, llm, vae) = find_flux2_klein_weights(root_dir, models_dir).ok_or_else(|| {
        "尚未下载 FLUX.2 Klein 4B Q4 模型权重，请先在右上角「模型管理」中按需下载（约 5.06 GB）。".to_string()
    })?;
    generate_with_sdcpp_model(
        root_dir,
        diffusion,
        llm,
        vae,
        "FLUX.2 Klein 4B Q4 (stable-diffusion.cpp)",
        prompt,
        negative_prompt,
        width,
        height,
        steps.clamp(2, 12),
        cfg_scale,
        seed,
        init_image_data_url,
        strength,
    )
    .await
}

pub async fn generate_with_z_image_turbo(
    root_dir: &Path,
    models_dir: &Path,
    prompt: &str,
    negative_prompt: &str,
    width: i64,
    height: i64,
    steps: i64,
    cfg_scale: f64,
    seed: Option<i64>,
    init_image_data_url: Option<&str>,
    strength: f64,
) -> Result<Value, String> {
    let (diffusion, llm, vae) = find_z_image_weights(root_dir, models_dir).ok_or_else(|| {
        "尚未下载 Z-Image-Turbo Q4 模型权重，请先在右上角「模型管理」中按需下载（约 6.25 GB）。".to_string()
    })?;
    generate_with_sdcpp_model(
        root_dir,
        diffusion,
        llm,
        vae,
        "Z-Image-Turbo Q4 (stable-diffusion.cpp)",
        prompt,
        negative_prompt,
        width,
        height,
        steps,
        cfg_scale,
        seed,
        init_image_data_url,
        strength,
    )
    .await
}

pub async fn check_image_engine_full(root_dir: &Path, models_dir: &Path, port: u16) -> Value {
    let sdcpp_ready = find_sdcpp_binary(root_dir).is_some();
    let flux2_weights_ready = find_flux2_klein_weights(root_dir, models_dir).is_some();
    let flux2_ready = sdcpp_ready && flux2_weights_ready;
    let device = if cfg!(target_os = "macos") {
        "Apple Silicon Metal"
    } else {
        "Vulkan / CPU"
    };
    let message = if flux2_ready {
        format!("FLUX.2 Klein 4B Q4 (stable-diffusion.cpp · {device}) 已就绪 · 4 步极速生图")
    } else if !sdcpp_ready && flux2_weights_ready {
        format!("已检测到 FLUX.2 Klein 4B Q4 模型权重，无需重复下载。{}", sdcpp_runtime::missing_message())
    } else if !sdcpp_ready {
        format!("请在「模型管理」中下载 FLUX.2 Klein 4B Q4 模型权重。{}", sdcpp_runtime::missing_message())
    } else {
        "尚未下载 FLUX.2 Klein 4B Q4 模型权重，请前往右上角「模型管理」下载（约 5.06 GB）。".to_string()
    };

    json!({
        "ok": flux2_ready,
        "installing": false,
        "port": port,
        "sdcppReady": sdcpp_ready,
        "zImageWeightsReady": false,
        "zImageReady": false,
        "flux2WeightsReady": flux2_weights_ready,
        "flux2Ready": flux2_ready,
        "sd15Ready": false,
        "activeBackend": if flux2_ready { "flux2-klein-4b" } else { "none" },
        "model": "FLUX.2 Klein 4B Q4 (stable-diffusion.cpp · 4 步极速)",
        "device": device,
        "message": message
    })
}

pub async fn check_image_engine(port: u16) -> Value {
    if let Err(msg) = crate::isolation_guard::ensure_isolated_image_port_allowed(port) {
        return json!({
            "ok": false,
            "installing": false,
            "port": port,
            "model": "SD 1.5 + LCM (4-6步加速)",
            "device": "",
            "message": msg
        });
    }
    let (running, stage, last_error) = bootstrap_snapshot();
    if running {
        return json!({
            "ok": false,
            "installing": true,
            "port": port,
            "model": "SD 1.5 + LCM (4-6步加速)",
            "device": "",
            "message": if stage.is_empty() {
                "正在自动创建图片引擎隔离环境并安装依赖（首次约需 2–5 分钟）...".to_string()
            } else {
                stage
            }
        });
    }
    if let Some(st) = probe_image_health(port).await {
        if st.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
            if let Ok(mut guard) = IMAGE_BOOTSTRAP.lock() {
                guard.error = None;
            }
        }
        return st;
    }
    if let Some(err) = last_error {
        return json!({
            "ok": false,
            "installing": false,
            "port": port,
            "model": "SD 1.5 + LCM (4-6步加速)",
            "device": "",
            "message": format!("图片引擎隔离环境安装失败：{err}")
        });
    }
    json!({
        "ok": false,
        "installing": false,
        "port": port,
        "model": "SD 1.5 + LCM (4-6步加速)",
        "device": "",
        "message": format!("未检测到 127.0.0.1:{port} 的 SD 1.5 + LCM 图片引擎")
    })
}

fn user_image_venv_dir() -> Option<PathBuf> {
    if is_aidt_isolated_mode() {
        let roots = crate::isolation_guard::allowed_isolated_roots(None, None);
        let raw = std::env::var("AIDT_DATA_DIR")
            .or_else(|_| std::env::var("WORKSPACEX_DATA_DIR"))
            .ok()?;
        let base = PathBuf::from(raw.trim());
        return crate::isolation_guard::is_path_within_isolated_roots(&base, &roots)
            .then(|| base.join("image-venv"));
    }
    if let Ok(data_dir) = std::env::var("AIDT_DATA_DIR") {
        let trimmed = data_dir.trim();
        if !trimmed.is_empty() {
            let base = PathBuf::from(trimmed);
            return Some(base.parent().unwrap_or(&base).join("image-venv"));
        }
    }
    #[cfg(target_os = "windows")]
    {
        std::env::var("APPDATA")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(|appdata| PathBuf::from(appdata).join("AIDT").join("image-venv"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var("HOME")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(|home| PathBuf::from(home).join("Library/Application Support/AIDT/image-venv"))
    }
}

fn venv_python_path(venv_dir: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        venv_dir.join("Scripts").join("python.exe")
    }
    #[cfg(not(target_os = "windows"))]
    {
        let py = venv_dir.join("bin").join("python");
        if py.is_file() {
            py
        } else {
            venv_dir.join("bin").join("python3")
        }
    }
}

fn python_has_image_deps(py: &str) -> bool {
    let mut cmd = Command::new(py);
    cmd.args([
        "-c",
        "import torch, diffusers, transformers, accelerate, peft, PIL; from diffusers import DiffusionPipeline, LCMScheduler; from diffusers.utils import is_torch_available; assert is_torch_available(); assert not getattr(DiffusionPipeline, '_backends', None), 'DiffusionPipeline is DummyObject (torch version incompatible)'",
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null());
    configure_hidden_cmd(&mut cmd);
    cmd.status().map(|s| s.success()).unwrap_or(false)
}

fn find_base_python_candidates() -> Vec<String> {
    if is_aidt_isolated_mode() {
        return Vec::new();
    }
    let mut candidates: Vec<String> = Vec::new();
    let mut push_unique = |s: String| {
        if !candidates.contains(&s) {
            candidates.push(s);
        }
    };
    #[cfg(target_os = "windows")]
    {
        if let Some(path_os) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_os) {
                let dir_lower = dir.to_string_lossy().to_lowercase();
                if dir_lower.contains("windowsapps") {
                    continue;
                }
                for name in ["python3.12.exe", "python3.11.exe", "python3.10.exe", "python.exe"] {
                    let cand = dir.join(name);
                    if cand.is_file() {
                        push_unique(cand.to_string_lossy().to_string());
                    }
                }
            }
        }
        push_unique("python".to_string());
    }
    #[cfg(not(target_os = "windows"))]
    {
        // Strongly prefer Python 3.12 / 3.11 / 3.10 because PyTorch wheels often lag behind 3.13+
        for p in [
            "/opt/homebrew/bin/python3.12",
            "/opt/homebrew/opt/python@3.12/bin/python3.12",
            "/usr/local/bin/python3.12",
            "/usr/local/opt/python@3.12/bin/python3.12",
            "/Library/Frameworks/Python.framework/Versions/3.12/bin/python3.12",
            "/opt/homebrew/bin/python3.11",
            "/opt/homebrew/opt/python@3.11/bin/python3.11",
            "/usr/local/bin/python3.11",
            "/usr/local/opt/python@3.11/bin/python3.11",
            "/Library/Frameworks/Python.framework/Versions/3.11/bin/python3.11",
            "/opt/homebrew/bin/python3.10",
            "/opt/homebrew/opt/python@3.10/bin/python3.10",
            "/usr/local/bin/python3.10",
            "/usr/local/opt/python@3.10/bin/python3.10",
            "/Library/Frameworks/Python.framework/Versions/3.10/bin/python3.10",
            "/opt/homebrew/bin/python3",
            "/usr/local/bin/python3",
            "/Library/Frameworks/Python.framework/Versions/Current/bin/python3",
            "/usr/bin/python3",
        ] {
            if Path::new(p).is_file() {
                push_unique(p.to_string());
            }
        }
        if let Some(path_os) = std::env::var_os("PATH") {
            for name in ["python3.12", "python3.11", "python3.10", "python3"] {
                for dir in std::env::split_paths(&path_os) {
                    let cand = dir.join(name);
                    if cand.is_file() {
                        push_unique(cand.to_string_lossy().to_string());
                    }
                }
            }
        }
        for name in ["python3.12", "python3.11", "python3.10", "python3"] {
            push_unique(name.to_string());
        }
    }
    candidates
}

fn python_version_tuple(py: &str) -> Option<(u32, u32)> {
    let mut cmd = Command::new(py);
    cmd.args([
        "-c",
        "import sys, venv; print(f'{sys.version_info[0]}.{sys.version_info[1]}')",
    ])
    .stdin(Stdio::null())
    .stderr(Stdio::null());
    configure_hidden_cmd(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut parts = text.trim().split('.');
    let major: u32 = parts.next()?.parse().ok()?;
    let minor: u32 = parts.next()?.parse().ok()?;
    Some((major, minor))
}

const STANDALONE_PY312_MAC_ARM64_URL: &str =
    "https://github.com/astral-sh/python-build-standalone/releases/download/20261208/cpython-3.12.16%2B20261208-aarch64-apple-darwin-install_only_stripped.tar.gz";
const STANDALONE_PY312_WIN_X64_URL: &str =
    "https://github.com/astral-sh/python-build-standalone/releases/download/20261208/cpython-3.12.16%2B20261208-x86_64-pc-windows-msvc-install_only_stripped.tar.gz";

fn user_standalone_python_dir() -> Option<PathBuf> {
    if is_aidt_isolated_mode() {
        let roots = crate::isolation_guard::allowed_isolated_roots(None, None);
        let raw = std::env::var("AIDT_DATA_DIR")
            .or_else(|_| std::env::var("WORKSPACEX_DATA_DIR"))
            .ok()?;
        let base = PathBuf::from(raw.trim());
        return crate::isolation_guard::is_path_within_isolated_roots(&base, &roots)
            .then(|| base.join("python-runtime"));
    }
    if let Ok(data_dir) = std::env::var("AIDT_DATA_DIR") {
        let trimmed = data_dir.trim();
        if !trimmed.is_empty() {
            let base = PathBuf::from(trimmed);
            return Some(base.parent().unwrap_or(&base).join("python-runtime"));
        }
    }
    #[cfg(target_os = "windows")]
    {
        std::env::var("APPDATA")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(|appdata| PathBuf::from(appdata).join("AIDT").join("python-runtime"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var("HOME")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(|home| PathBuf::from(home).join("Library/Application Support/AIDT/python-runtime"))
    }
}

fn standalone_python_exe(base_dir: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let p1 = base_dir.join("python").join("python.exe");
        if p1.is_file() {
            return p1;
        }
        base_dir.join("python.exe")
    }
    #[cfg(not(target_os = "windows"))]
    {
        for rel in [
            "python/bin/python3.12",
            "python/bin/python3",
            "bin/python3.12",
            "bin/python3",
        ] {
            let p = base_dir.join(rel);
            if p.is_file() {
                return p;
            }
        }
        base_dir.join("python").join("bin").join("python3.12")
    }
}

fn find_bundled_or_cached_standalone_python() -> Option<String> {
    let isolated = is_aidt_isolated_mode();
    let iso_roots = isolated.then(|| crate::isolation_guard::allowed_isolated_roots(None, None));
    let mut dirs: Vec<PathBuf> = Vec::new();
    if !isolated {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                dirs.push(exe_dir.join("python-runtime"));
                if let Some(parent) = exe_dir.parent() {
                    dirs.push(parent.join("python-runtime"));
                    dirs.push(parent.join("Resources").join("python-runtime"));
                }
            }
        }
        if let Ok(cwd) = std::env::current_dir() {
            dirs.push(cwd.join("python-runtime"));
        }
    } else if let Some(ref roots) = iso_roots {
        for r in roots {
            dirs.push(r.join("python-runtime"));
        }
    }
    if let Some(user_dir) = user_standalone_python_dir() {
        dirs.push(user_dir);
    }
    for d in dirs {
        let py = standalone_python_exe(&d);
        if let Some(ref roots) = iso_roots {
            if !crate::isolation_guard::is_path_within_isolated_roots(&py, roots) {
                continue;
            }
        }
        if py.is_file() {
            return Some(py.to_string_lossy().to_string());
        }
    }
    None
}

fn download_standalone_python_312() -> Option<String> {
    crate::isolation_guard::ensure_isolated_host_process_ops_allowed("python_standalone_download").ok()?;
    let target_dir = user_standalone_python_dir()?;
    let existing = standalone_python_exe(&target_dir);
    if existing.is_file() {
        return Some(existing.to_string_lossy().to_string());
    }
    if std::fs::create_dir_all(&target_dir).is_err() {
        return None;
    }
    #[cfg(target_os = "windows")]
    let (url, curl_bin, tar_bin) = (STANDALONE_PY312_WIN_X64_URL, "curl.exe", "tar.exe");
    #[cfg(not(target_os = "windows"))]
    let (url, curl_bin, tar_bin) = (STANDALONE_PY312_MAC_ARM64_URL, "curl", "tar");

    let archive = target_dir.join("python-3.12-standalone.tar.gz");
    set_bootstrap_stage("正在自动下载内置独立 Python 3.12 运行时（仅约 22 MB，免手动安装）...");
    let mut dl = Command::new(curl_bin);
    dl.args(["-fL", "--retry", "3", "--connect-timeout", "15", "-o"])
        .arg(&archive)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    configure_hidden_cmd(&mut dl);
    if !dl.status().map(|s| s.success()).unwrap_or(false) {
        let _ = std::fs::remove_file(&archive);
        return None;
    }

    set_bootstrap_stage("正在解压独立 Python 3.12 运行时...");
    let mut ex = Command::new(tar_bin);
    ex.args(["-xzf"])
        .arg(&archive)
        .arg("-C")
        .arg(&target_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    configure_hidden_cmd(&mut ex);
    let ok = ex.status().map(|s| s.success()).unwrap_or(false);
    let _ = std::fs::remove_file(&archive);
    if !ok {
        return None;
    }
    let py = standalone_python_exe(&target_dir);
    if py.is_file() {
        Some(py.to_string_lossy().to_string())
    } else {
        None
    }
}

fn find_usable_base_python() -> Option<(String, (u32, u32))> {
    // 1. Prefer bundled or cached zero-dependency standalone Python 3.12 first!
    if let Some(standalone) = find_bundled_or_cached_standalone_python() {
        if let Some((maj, min)) = python_version_tuple(&standalone) {
            if maj == 3 && (10..=12).contains(&min) {
                return Some((standalone, (maj, min)));
            }
        }
    }
    if is_aidt_isolated_mode() {
        return None;
    }

    let mut fallback: Option<(String, (u32, u32))> = None;
    for cand in find_base_python_candidates() {
        if let Some((maj, min)) = python_version_tuple(&cand) {
            if maj == 3 && (10..=12).contains(&min) {
                return Some((cand, (maj, min)));
            }
            if maj == 3 && min >= 9 && fallback.is_none() {
                fallback = Some((cand, (maj, min)));
            }
        }
    }

    // 2. Auto-download official Astral standalone Python 3.12 (~22 MB) on BOTH Windows & macOS!
    if let Some(downloaded) = download_standalone_python_312() {
        if let Some((maj, min)) = python_version_tuple(&downloaded) {
            return Some((downloaded, (maj, min)));
        }
    }
    #[cfg(target_os = "macos")]
    {
        // If only Python 3.13+ (or none) is installed and Homebrew is available, install python@3.12 automatically
        for brew in ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"] {
            if Path::new(brew).is_file() {
                set_bootstrap_stage("检测到本机缺少 Python 3.10–3.12，正在通过 Homebrew 自动安装 python@3.12...");
                let status = Command::new(brew)
                    .args(["install", "python@3.12"])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();
                if status.map(|s| s.success()).unwrap_or(false) {
                    for p in [
                        "/opt/homebrew/bin/python3.12",
                        "/opt/homebrew/opt/python@3.12/bin/python3.12",
                        "/usr/local/bin/python3.12",
                        "/usr/local/opt/python@3.12/bin/python3.12",
                    ] {
                        if Path::new(p).is_file() {
                            if let Some(ver) = python_version_tuple(p) {
                                return Some((p.to_string(), ver));
                            }
                        }
                    }
                }
                break;
            }
        }
    }
    fallback
}

fn find_ready_image_python(root_dir: &Path) -> Option<String> {
    let isolated = is_aidt_isolated_mode();
    let iso_roots = isolated.then(|| crate::isolation_guard::allowed_isolated_roots(Some(root_dir), None));
    let allowed_py = |p: &Path| -> bool {
        match iso_roots {
            Some(ref roots) => crate::isolation_guard::is_path_within_isolated_roots(p, roots),
            None => true,
        }
    };
    if let Ok(env_py) = std::env::var("AIDT_IMAGE_PYTHON") {
        let trimmed = env_py.trim();
        let p = Path::new(trimmed);
        if !trimmed.is_empty() && allowed_py(p) && p.is_file() && python_has_image_deps(trimmed) {
            return Some(trimmed.to_string());
        }
    }
    if let Some(venv_dir) = user_image_venv_dir() {
        let py = venv_python_path(&venv_dir);
        if allowed_py(&py) && py.is_file() {
            let s = py.to_string_lossy().to_string();
            if python_has_image_deps(&s) {
                return Some(s);
            }
        }
    }
    #[cfg(target_os = "windows")]
    let local_venv = root_dir
        .join("image-engine")
        .join(".venv")
        .join("Scripts")
        .join("python.exe");
    #[cfg(not(target_os = "windows"))]
    let local_venv = root_dir
        .join("image-engine")
        .join(".venv")
        .join("bin")
        .join("python3");
    if allowed_py(&local_venv) && local_venv.is_file() {
        let s = local_venv.to_string_lossy().to_string();
        if python_has_image_deps(&s) {
            return Some(s);
        }
    }
    for cand in find_base_python_candidates() {
        if python_has_image_deps(&cand) {
            return Some(cand);
        }
    }
    None
}

fn cleanup_stale_image_server(port: u16) {
    if let Ok(mut guard) = MANAGED_IMAGE.lock() {
        if let Some((_, child)) = guard.as_mut() {
            let _ = child.kill();
            let _ = child.wait();
            *guard = None;
        }
    }
    if crate::isolation_guard::ensure_isolated_host_process_ops_allowed("lsof_sweep").is_err() {
        return;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let out = Command::new("lsof")
            .args([&format!("-tiTCP:{port}"), "-sTCP:LISTEN"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output();
        if let Ok(out) = out {
            let pids = String::from_utf8_lossy(&out.stdout);
            let mut killed_any = false;
            for pid in pids.split_whitespace() {
                if !pid.chars().all(|c| c.is_ascii_digit()) {
                    continue;
                }
                let ps_out = Command::new("ps")
                    .args(["-p", pid, "-o", "command="])
                    .stdin(Stdio::null())
                    .stderr(Stdio::null())
                    .output();
                if let Ok(ps) = ps_out {
                    let cmdline = String::from_utf8_lossy(&ps.stdout);
                    if cmdline.contains("sd15_lcm_server") {
                        let _ = Command::new("kill").args(["-TERM", pid]).status();
                        killed_any = true;
                    }
                }
            }
            if killed_any {
                std::thread::sleep(Duration::from_millis(300));
                for pid in pids.split_whitespace() {
                    if pid.chars().all(|c| c.is_ascii_digit()) {
                        let _ = Command::new("kill").args(["-KILL", pid]).status();
                    }
                }
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        let _ = port;
        let mut cmd = Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-Command",
            "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*sd15_lcm_server.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
        configure_hidden_cmd(&mut cmd);
        let _ = cmd.status();
        std::thread::sleep(Duration::from_millis(300));
    }
}

fn summarize_cmd_stderr(stderr: &[u8], stdout: &[u8]) -> String {
    let raw = if !stderr.is_empty() {
        String::from_utf8_lossy(stderr).to_string()
    } else {
        String::from_utf8_lossy(stdout).to_string()
    };
    let tail: Vec<&str> = raw
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .rev()
        .take(3)
        .collect();
    tail.into_iter().rev().collect::<Vec<_>>().join(" | ")
}

fn bootstrap_image_venv_sync(venv_dir: &Path) -> Result<String, String> {
    crate::isolation_guard::ensure_isolated_host_process_ops_allowed("pip_bootstrap")?;
    set_bootstrap_stage("正在检测本机 Python 3.10–3.12 环境并准备图片引擎隔离环境...");
    let (base_py, (maj, min)) = find_usable_base_python().ok_or_else(|| {
        #[cfg(target_os = "windows")]
        {
            "自动获取内置 Python 3.12 运行时失败，请检查网络连接后重试（也可手动安装 Python 3.12 并勾选 Add to PATH）。".to_string()
        }
        #[cfg(not(target_os = "windows"))]
        {
            "自动获取内置 Python 3.12 运行时失败，请检查网络连接后重试（或运行 brew install python@3.12）。".to_string()
        }
    })?;

    if let Some(parent) = venv_dir.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("无法创建隔离环境目录 {}：{e}", parent.display()))?;
    }

    // If an existing venv was created with an incompatible Python (e.g. 3.13+) and we now have 3.10-3.12, recreate it
    let existing_venv_py = venv_python_path(venv_dir);
    if existing_venv_py.is_file() {
        let existing_ver = python_version_tuple(&existing_venv_py.to_string_lossy());
        let needs_recreate = match existing_ver {
            None => true,
            Some((emaj, emin)) => {
                (emaj != 3 || emin >= 13 || emin < 10) && (maj == 3 && (10..=12).contains(&min))
            }
        };
        if needs_recreate {
            set_bootstrap_stage(format!(
                "检测到旧隔离环境 Python 版本不兼容，正在使用 Python {maj}.{min} 重建隔离环境..."
            ));
            let _ = std::fs::remove_dir_all(venv_dir);
        }
    }

    let venv_py_path = venv_python_path(venv_dir);
    if !venv_py_path.is_file() {
        set_bootstrap_stage(format!(
            "正在使用 Python {maj}.{min} 创建独立隔离环境（image-venv）..."
        ));
        let mut cmd = Command::new(&base_py);
        cmd.args(["-m", "venv"])
            .arg(venv_dir)
            .stdin(Stdio::null());
        configure_hidden_cmd(&mut cmd);
        let out = cmd
            .output()
            .map_err(|e| format!("执行 venv 创建隔离环境失败：{e}"))?;
        if !out.status.success() {
            let detail = summarize_cmd_stderr(&out.stderr, &out.stdout);
            return Err(format!("创建隔离环境失败：{detail}"));
        }
    }

    let venv_py = venv_python_path(venv_dir).to_string_lossy().to_string();

    // Ensure pip exists inside image-venv (handles interrupted venv creation or missing ensurepip)
    let has_pip = |py: &str| -> bool {
        let mut c = Command::new(py);
        c.args(["-m", "pip", "--version"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        configure_hidden_cmd(&mut c);
        c.status().map(|s| s.success()).unwrap_or(false)
    };
    if !has_pip(&venv_py) {
        set_bootstrap_stage("检测到隔离环境缺少 pip，正在通过 ensurepip 自动修复...");
        let mut ep = Command::new(&venv_py);
        ep.args(["-m", "ensurepip", "--upgrade", "--default-pip"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        configure_hidden_cmd(&mut ep);
        let _ = ep.status();
    }
    if !has_pip(&venv_py) {
        // Venv itself is corrupted or half-built; wipe and recreate cleanly
        set_bootstrap_stage(format!(
            "隔离环境不完整，正在使用 Python {maj}.{min} 清理并重建 image-venv..."
        ));
        let _ = std::fs::remove_dir_all(venv_dir);
        let mut cmd = Command::new(&base_py);
        cmd.args(["-m", "venv", "--clear"])
            .arg(venv_dir)
            .stdin(Stdio::null());
        configure_hidden_cmd(&mut cmd);
        let out = cmd
            .output()
            .map_err(|e| format!("重建隔离环境失败：{e}"))?;
        if !out.status.success() {
            let detail = summarize_cmd_stderr(&out.stderr, &out.stdout);
            return Err(format!("重建隔离环境失败：{detail}"));
        }
        let mut ep = Command::new(&venv_py);
        ep.args(["-m", "ensurepip", "--upgrade", "--default-pip"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        configure_hidden_cmd(&mut ep);
        let _ = ep.status();
        if !has_pip(&venv_py) {
            return Err(format!(
                "Python {maj}.{min} 创建的虚拟环境仍缺少 pip，请重新安装 Python 3.12（macOS 运行 brew reinstall python@3.12）后重试。"
            ));
        }
    }

    set_bootstrap_stage("正在更新隔离环境 pip（准备安装 PyTorch / Diffusers）...");
    let mut pip_up = Command::new(&venv_py);
    pip_up
        .args(["-m", "pip", "install", "--upgrade", "pip"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    configure_hidden_cmd(&mut pip_up);
    let _ = pip_up.status();

    #[cfg(target_os = "windows")]
    {
        let mut smi = Command::new("nvidia-smi");
        smi.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        configure_hidden_cmd(&mut smi);
        if smi.status().map(|s| s.success()).unwrap_or(false) {
            set_bootstrap_stage("检测到 NVIDIA GPU，正在安装 CUDA 版 PyTorch（首次约需 2–5 分钟）...");
            let mut cuda_pip = Command::new(&venv_py);
            cuda_pip
                .args([
                    "-m",
                    "pip",
                    "install",
                    "--prefer-binary",
                    "torch",
                    "--index-url",
                    "https://download.pytorch.org/whl/cu121",
                ])
                .stdin(Stdio::null());
            configure_hidden_cmd(&mut cuda_pip);
            let _ = cuda_pip.output();
        }
    }

    set_bootstrap_stage(format!(
        "正在 Python {maj}.{min} 隔离环境中安装 PyTorch / Diffusers / Transformers（使用国内高速镜像，首次约需 2–4 分钟）..."
    ));
    let run_pip_args = |args: &[&str], use_mirror: bool| -> std::io::Result<std::process::Output> {
        let mut cmd = Command::new(&venv_py);
        cmd.args(["-m", "pip", "install", "--prefer-binary"]);
        if use_mirror {
            cmd.args([
                "-i",
                "https://pypi.tuna.tsinghua.edu.cn/simple",
                "--trusted-host",
                "pypi.tuna.tsinghua.edu.cn",
            ]);
        }
        cmd.args(args).stdin(Stdio::null());
        configure_hidden_cmd(&mut cmd);
        cmd.output()
    };

    // Tier 1: Try modern torch>=2.6 + latest diffusers (Tsinghua mirror first, then official PyPI)
    let tier1_pkgs = ["torch>=2.6", "diffusers", "transformers", "accelerate", "peft", "pillow"];
    let mut out = run_pip_args(&tier1_pkgs, true)
        .map_err(|e| format!("调用 pip 安装依赖失败：{e}"))?;
    if !out.status.success() {
        out = run_pip_args(&tier1_pkgs, false)
            .map_err(|e| format!("调用 pip 安装依赖失败：{e}"))?;
    }

    if !out.status.success() || !python_has_image_deps(&venv_py) {
        // Tier 2: Fallback for environments without torch>=2.6 wheels (e.g. older macOS / Intel x86_64)
        set_bootstrap_stage(format!(
            "正在 Python {maj}.{min} 隔离环境中安装兼容版 PyTorch + Diffusers（适配当前系统架构）..."
        ));
        let tier2_pkgs = [
            "--upgrade",
            "torch>=2.1,<2.6",
            "diffusers>=0.27,<0.33",
            "transformers>=4.38,<4.49",
            "accelerate>=0.28,<1.4",
            "peft>=0.10,<0.15",
            "numpy<2",
            "pillow",
        ];
        let mut compat_out = run_pip_args(&tier2_pkgs, true)
            .map_err(|e| format!("调用 pip 安装兼容版依赖失败：{e}"))?;
        if !compat_out.status.success() {
            compat_out = run_pip_args(&tier2_pkgs, false)
                .map_err(|e| format!("调用 pip 安装兼容版依赖失败：{e}"))?;
        }
        if !compat_out.status.success() {
            let detail = summarize_cmd_stderr(&compat_out.stderr, &compat_out.stdout);
            return Err(format!("安装 PyTorch/Diffusers 失败：{detail}"));
        }
    }

    if !python_has_image_deps(&venv_py) {
        return Err(format!(
            "依赖安装完成但 torch 与 diffusers 版本仍不兼容（当前 Python {maj}.{min}，推荐 Python 3.12）。"
        ));
    }

    Ok(venv_py)
}

async fn spawn_and_wait_image_server(root_dir: &Path, py: &str, port: u16) -> Result<Value, String> {
    crate::isolation_guard::ensure_isolated_image_port_allowed(port)?;
    let mut script_candidates = vec![root_dir.join("image-engine").join("sd15_lcm_server.py")];
    if !is_aidt_isolated_mode() {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                script_candidates.push(exe_dir.join("image-engine").join("sd15_lcm_server.py"));
                if let Some(exe_parent) = exe_dir.parent() {
                    script_candidates.push(exe_parent.join("image-engine").join("sd15_lcm_server.py"));
                }
            }
        }
    }
    let iso_roots = is_aidt_isolated_mode()
        .then(|| crate::isolation_guard::allowed_isolated_roots(Some(root_dir), None));
    let Some(script) = script_candidates.into_iter().find(|p| {
        iso_roots
            .as_ref()
            .is_none_or(|roots| crate::isolation_guard::is_path_within_isolated_roots(p, roots))
            && p.is_file()
    }) else {
        return Err("缺少 image-engine/sd15_lcm_server.py 启动脚本。".to_string());
    };

    let _ = tokio::task::spawn_blocking(move || cleanup_stale_image_server(port)).await;

    {
        let mut guard = MANAGED_IMAGE.lock().map_err(|_| "锁异常".to_string())?;
        let mut cmd = Command::new(py);
        cmd.arg(&script)
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(port.to_string())
            .env("PYTHONUNBUFFERED", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        configure_hidden_cmd(&mut cmd);
        if let Ok(models_dir) = std::env::var("AIDT_MODELS_DIR") {
            let sd_local = Path::new(&models_dir).join("sd15-lcm");
            if sd_local.join(".complete.json").is_file()
                || sd_local.join("model_index.json").is_file()
            {
                cmd.env("SD15_LCM_MODEL", &sd_local);
                cmd.env("SD15_LOCAL_FILES_ONLY", "1");
            }
        }
        let child = cmd
            .spawn()
            .map_err(|e| format!("启动 SD 1.5 + LCM 失败：{e}"))?;
        *guard = Some((port, child));
    }

    for _ in 0..30 {
        tokio::time::sleep(Duration::from_millis(400)).await;
        if let Some(st) = probe_image_health(port).await {
            if st.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                return Ok(st);
            }
            if let Some(load_err) = st.get("loadError").and_then(|v| v.as_str()) {
                if !load_err.is_empty() {
                    return Err(format!("图片引擎启动后依赖仍异常：{load_err}"));
                }
            }
        }
    }
    Err(format!(
        "未能在端口 {port} 连接到 SD 1.5 + LCM 服务。请先在「模型管理」下载模型并确认 Python 3.10–3.12 环境可用。"
    ))
}

pub async fn start_image_engine(root_dir: &Path, port: u16) -> Result<Value, String> {
    crate::isolation_guard::ensure_isolated_image_port_allowed(port)?;
    let existing = check_image_engine(port).await;
    if existing.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Ok(existing);
    }
    if existing
        .get("installing")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        return Ok(existing);
    }

    let script = root_dir.join("image-engine").join("sd15_lcm_server.py");
    if !script.is_file() {
        return Err("缺少 image-engine/sd15_lcm_server.py 启动脚本。".to_string());
    }

    let root_owned = root_dir.to_path_buf();
    let ready_py = tokio::task::spawn_blocking(move || find_ready_image_python(&root_owned))
        .await
        .map_err(|e| format!("检查 Python 环境失败：{e}"))?;

    if let Some(py) = ready_py {
        return spawn_and_wait_image_server(root_dir, &py, port).await;
    }

    crate::isolation_guard::ensure_isolated_host_process_ops_allowed("pip_bootstrap")?;
    let venv_dir = user_image_venv_dir()
        .ok_or_else(|| "无法确定用户配置目录，无法自动创建图片引擎隔离环境。".to_string())?;

    {
        let mut guard = IMAGE_BOOTSTRAP.lock().map_err(|_| "锁异常".to_string())?;
        if guard.running {
            return Ok(json!({
                "ok": false,
                "installing": true,
                "port": port,
                "model": "SD 1.5 + LCM (4-6步加速)",
                "device": "",
                "message": guard.stage.clone()
            }));
        }
        guard.running = true;
        guard.stage = "未检测到 PyTorch 依赖，正在后台自动创建隔离环境并安装（首次约需 2–5 分钟）..."
            .to_string();
        guard.error = None;
    }

    let root_clone = root_dir.to_path_buf();
    tokio::spawn(async move {
        let _ = tokio::task::spawn_blocking(move || cleanup_stale_image_server(port)).await;
        let venv_clone = venv_dir.clone();
        let res = tokio::task::spawn_blocking(move || bootstrap_image_venv_sync(&venv_clone)).await;
        match res {
            Ok(Ok(venv_py)) => {
                set_bootstrap_stage("隔离环境依赖安装完成，正在启动 SD 1.5 + LCM 图片引擎...");
                match spawn_and_wait_image_server(&root_clone, &venv_py, port).await {
                    Ok(_) => finish_bootstrap(None),
                    Err(e) => finish_bootstrap(Some(e)),
                }
            }
            Ok(Err(e)) => finish_bootstrap(Some(e)),
            Err(e) => finish_bootstrap(Some(format!("后台安装任务异常：{e}"))),
        }
    });

    Ok(json!({
        "ok": false,
        "installing": true,
        "port": port,
        "model": "SD 1.5 + LCM (4-6步加速)",
        "device": "",
        "message": "未检测到 PyTorch 依赖，正在后台自动创建隔离环境并安装（首次约需 2–5 分钟，可继续使用其他功能）..."
    }))
}

#[derive(Debug, Clone)]
pub struct SdParams {
    pub steps: i64,
    pub guidance_scale: f64,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub seed: Option<i64>,
    pub prompt_prefix: String,
    pub negative_prompt: String,
    pub backend: String, // "auto" | "z-image-turbo" | "sd15-lcm"
}

impl Default for SdParams {
    fn default() -> Self {
        Self {
            steps: 8,
            guidance_scale: 2.0,
            width: None,
            height: None,
            seed: None,
            prompt_prefix: String::new(),
            negative_prompt: String::new(),
            backend: "auto".to_string(),
        }
    }
}

fn clamp_dim(v: i64) -> i64 {
    (v.clamp(256, 1024) / 8) * 8
}

fn build_design_thinking_pencil_sketch_prompt(concept: &str, extra_context: &str) -> String {
    let clean_concept = concept.trim();
    let extra = extra_context.trim();
    let extra_line = if extra.is_empty() {
        String::new()
    } else {
        format!(" ({extra})")
    };
    // Purely positive phrasing (FLUX.2 / Z-Image treat "NO X" as drawing X!):
    format!(
        "Minimalist hand-drawn black 2B graphite pencil line sketch on clean blank white sketchbook paper: {clean_concept}{extra_line}. \
        Quick 10-second industrial designer concept doodle using very few crisp loose thin dark-grey pencil contour lines, simplified outline human figure and simple geometric product outline, uncolored monochrome line drawing, pure white paper background with generous 75% empty white space, clean storyboard single scene."
    )
}

const PENCIL_SKETCH_SD15_STYLE: &str = "(minimalist black pencil line sketch on white paper:1.6), (single continuous scene:1.5), few simple loose graphite strokes, clean white background, 70% empty white space";
const PENCIL_SKETCH_SD15_NEG: &str = "(color:1.75), (colored:1.75), (yellow:1.65), (orange:1.65), (brown:1.65), (sepia:1.65), (blue:1.6), (red:1.6), (green:1.6), (watercolor:1.65), (shading:1.65), (cross-hatching:1.65), (hatching:1.6), (shadows:1.6), (grid:1.75), (split screen:1.75), (multi-panel:1.75), (2x2:1.75), (3x3:1.7), (comic panels:1.75), (collage:1.7), (speech bubble:1.75), (voice bubble:1.75), (dialogue box:1.7), (text:1.75), (letters:1.75), (words:1.75), (Chinese characters:1.75), (UI screen:1.55), (detailed background:1.6), (clutter:1.6), (photorealism:1.55), (3D rendering:1.55), (hand:1.5), (pencil in hand:1.5), (close-up:1.45), (portrait:1.45), borders, frames, watermark, blurry, lowres";

/// Guaranteed 100% pure monochrome graphite pencil post-processor for any PNG data URL.
/// Strips all RGB color channels (zero yellow/orange/skin/blue leaks on SD 1.5, Z-Image-Turbo, or FLUX.2),
/// gently lifts paper background highlights toward crisp white, and subtly crisps graphite strokes.
fn enforce_monochrome_graphite_data_url(data_url: &str) -> String {
    let prefix = "data:image/png;base64,";
    let Some(b64) = data_url.strip_prefix(prefix) else {
        return data_url.to_string();
    };
    let Ok(raw_png) = base64::engine::general_purpose::STANDARD.decode(b64) else {
        return data_url.to_string();
    };
    let decoder = png::Decoder::new(std::io::Cursor::new(&raw_png));
    let Ok(mut reader) = decoder.read_info() else {
        return data_url.to_string();
    };
    let buf_size = reader.output_buffer_size();
    let mut buf = vec![0u8; buf_size];
    let Ok(info) = reader.next_frame(&mut buf) else {
        return data_url.to_string();
    };
    if info.bit_depth != png::BitDepth::Eight {
        return data_url.to_string();
    }
    let bytes = &buf[..info.buffer_size()];
    let pixel_count = (info.width as usize) * (info.height as usize);
    let mut gray_out = Vec::with_capacity(pixel_count);

    let map_graphite = |lum: f32| -> u8 {
        // Crisp black fountain-pen ink on pure white paper: lift paper (>=196) to pure white, deepen ink strokes (<=145) to crisp black
        let v = if lum >= 196.0 {
            let t = ((lum - 196.0) / 59.0).clamp(0.0, 1.0);
            250.0 + t * 5.0
        } else if lum <= 145.0 {
            (lum * 0.72).clamp(8.0, 118.0)
        } else {
            let t = (lum - 145.0) / 51.0;
            118.0 + t * 132.0
        };
        v.round().clamp(0.0, 255.0) as u8
    };

    match info.color_type {
        png::ColorType::Rgb => {
            for px in bytes.chunks_exact(3) {
                let lum = 0.2126 * (px[0] as f32) + 0.7152 * (px[1] as f32) + 0.0722 * (px[2] as f32);
                gray_out.push(map_graphite(lum));
            }
        }
        png::ColorType::Rgba => {
            for px in bytes.chunks_exact(4) {
                let a = (px[3] as f32) / 255.0;
                let lum_fg = 0.2126 * (px[0] as f32) + 0.7152 * (px[1] as f32) + 0.0722 * (px[2] as f32);
                let lum = lum_fg * a + 255.0 * (1.0 - a);
                gray_out.push(map_graphite(lum));
            }
        }
        png::ColorType::Grayscale => {
            for &g in bytes.iter().take(pixel_count) {
                gray_out.push(map_graphite(g as f32));
            }
        }
        png::ColorType::GrayscaleAlpha => {
            for px in bytes.chunks_exact(2) {
                let a = (px[1] as f32) / 255.0;
                let lum = (px[0] as f32) * a + 255.0 * (1.0 - a);
                gray_out.push(map_graphite(lum));
            }
        }
        _ => return data_url.to_string(),
    }

    if gray_out.len() != pixel_count {
        return data_url.to_string();
    }
    let mut out_png = Vec::with_capacity(raw_png.len() / 2);
    {
        let mut encoder = png::Encoder::new(&mut out_png, info.width, info.height);
        encoder.set_color(png::ColorType::Grayscale);
        encoder.set_depth(png::BitDepth::Eight);
        let Ok(mut writer) = encoder.write_header() else {
            return data_url.to_string();
        };
        if writer.write_image_data(&gray_out).is_err() {
            return data_url.to_string();
        }
    }
    format!("{prefix}{}", base64::engine::general_purpose::STANDARD.encode(&out_png))
}

pub async fn generate_prototype_image(
    root_dir: &Path,
    models_dir: &Path,
    port: u16,
    prototype_type: i64,
    purpose: &str,
    description: &str,
    idea: &str,
    scenario: &str,
    style: &str,
    iteration_note: &str,
    local_ui_prompt: Option<String>,
    sd_params: &SdParams,
    ollama_model: &str,
    ollama_port: u16,
) -> Result<Value, String> {
    let _ = (prototype_type, port, scenario, ollama_model, ollama_port);
    let mut concept_parts: Vec<String> = Vec::new();
    if !sd_params.prompt_prefix.trim().is_empty() {
        concept_parts.push(sd_params.prompt_prefix.trim().to_string());
    }
    if !idea.trim().is_empty() {
        concept_parts.push(idea.trim().to_string());
    }
    if !purpose.trim().is_empty() {
        concept_parts.push(purpose.trim().to_string());
    }
    if !description.trim().is_empty() {
        concept_parts.push(description.trim().to_string());
    }
    if !iteration_note.trim().is_empty() {
        concept_parts.push(iteration_note.trim().to_string());
    }
    let ui_concept = if concept_parts.is_empty() {
        "a human-centered interactive UI prototype interface and user flow".to_string()
    } else {
        format!("an interactive UI interface prototype and user interaction flow for: {}", concept_parts.join("；"))
    };
    let prompt_str = if let Some(prompt) = local_ui_prompt {
        prompt
    } else if style == "photorealistic" {
        format!(
            "{}；电影感真实生活广角摄影，24mm自然光，丰富真实场景细节",
            concept_parts.join("；")
        )
    } else {
        build_design_thinking_pencil_sketch_prompt(&ui_concept, "")
    };
    let mut res = generate_with_flux2_klein(
        root_dir,
        models_dir,
        &prompt_str,
        "",
        sd_params.width.unwrap_or(512),
        sd_params.height.unwrap_or(384),
        sd_params.steps.clamp(2, 8),
        1.0,
        sd_params.seed,
        None,
        0.75,
    )
    .await?;
    if style != "photorealistic" {
        if let Some(du) = res.get("dataUrl").and_then(|v| v.as_str()).map(|s| s.to_string()) {
            res["dataUrl"] = json!(enforce_monochrome_graphite_data_url(&du));
        }
    }
    return Ok(res);
    #[allow(unreachable_code)]
    let scenario_subject = match scenario {
        "storyboard" => "single continuous widescreen user journey storyboard scene, friendly character experiencing a key moment with the solution in bright natural daylight, clear expressive posture and environment",
        "app" => "mobile app screens showing cards, map pin, profile avatars, action buttons",
        "web" => "web dashboard interface with sidebar navigation, clean data cards, matching list, colorful status tags",
        "service" => "welcoming community service space with interactive kiosk, wayfinding board, people collaborating",
        "video" => "sequential human-centered story scenes showing a user discovering and enjoying the solution",
        "product" => "ergonomic smart physical device with tactile controls and clean minimal form",
        "event" => "bright interactive pop-up workshop booth with colorful sticky-note wall and smiling participants",
        _ => "clean design thinking prototype layout",
    };

    let (style_prefix, style_negative, width, height) = match style {
        "photorealistic" => (
            "bright natural daylight documentary lifestyle photography, airy sunlit modern campus or community space, smiling people naturally interacting together, clean Fujifilm colors, sharp focus, high brightness",
            "dark, gloomy, night, neon, moody shadow, blurry, deformed hands, ugly, watermark, text",
            768,
            512,
        ),
        _ => (
            PENCIL_SKETCH_SD15_STYLE,
            PENCIL_SKETCH_SD15_NEG,
            768,
            512,
        ),
    };

    // Ask local LLM ONLY to translate the user's specific content/iteration into 10-16 crisp English visual keywords (never overriding our locked style/lighting!)
    let subject_tags = if !ollama_model.trim().is_empty() {
        let user_msg = format!(
            "Extract ONLY 10 to 16 concise English visual keywords (comma-separated nouns/visual elements, NO style words, NO monitor/desk words, NO Chinese, NO explanations) describing what should appear visually in this design prototype:\nIdea: {idea}\nPurpose: {purpose}\nDetails: {description}\nUser tweak: {iteration_note}"
        );
        ollama::generate_text(
            ollama_model,
            ollama_port,
            "Output ONLY comma-separated English visual content keywords (max 18 words). No sentences, no quotes, no markdown.",
            &user_msg,
            None,
            0.25,
            60,
        )
        .await
        .ok()
        .map(|s| s.trim().trim_matches('"').replace('\n', ", "))
        .filter(|s| !s.is_empty() && s.len() < 220)
        .unwrap_or_else(|| scenario_subject.to_string())
    } else {
        scenario_subject.to_string()
    };

    let prefix_clean = sd_params.prompt_prefix.trim();
    // For pencil sketch style on SD 1.5, put the strongly weighted graphite pencil style FIRST so CLIP never drifts into photorealism!
    let base_prompt = if style != "photorealistic" {
        format!("{style_prefix}, {subject_tags}, {scenario_subject}")
    } else {
        format!("{style_prefix}, {scenario_subject}, {subject_tags}")
    };
    let english_prompt = if prefix_clean.is_empty() {
        base_prompt
    } else {
        format!("{prefix_clean}, {base_prompt}")
    };

    let neg_extra = sd_params.negative_prompt.trim();
    let negative_prompt = if neg_extra.is_empty() {
        style_negative.to_string()
    } else {
        format!("{style_negative}, {neg_extra}")
    };

    let eff_width = clamp_dim(sd_params.width.unwrap_or(width));
    let eff_height = clamp_dim(sd_params.height.unwrap_or(height));
    let eff_steps = sd_params.steps.clamp(4, 12);
    let eff_guidance = sd_params.guidance_scale.clamp(0.5, 8.0);
    let eff_seed = sd_params.seed.filter(|&s| s >= 0);

    let mut payload = json!({
        "prompt": english_prompt,
        "negative_prompt": negative_prompt,
        "width": eff_width,
        "height": eff_height,
        "steps": eff_steps,
        "guidance_scale": eff_guidance
    });
    if let Some(seed) = eff_seed {
        payload["seed"] = json!(seed);
    }

    let (bootstrapping, stage, _) = bootstrap_snapshot();
    if bootstrapping {
        return Err(format!("图片引擎正在后台自动安装依赖，请稍候：{stage}"));
    }

    crate::isolation_guard::ensure_isolated_image_port_allowed(port)?;
    let client = loopback_client(120);
    let res = client
        .post(format!("http://127.0.0.1:{port}/api/generate"))
        .json(&payload)
        .send()
        .await
        .map_err(|_| format!("未检测到 127.0.0.1:{port} 上的 SD 1.5 + LCM 本地图片引擎，请先在右上角「本地引擎」或「模型管理」中启动。"))?;

    if !res.status().is_success() {
        return Err(format!("SD 1.5 + LCM 返回 HTTP {}", res.status()));
    }
    let body: Value = res.json().await.map_err(|e| e.to_string())?;
    let b64 = body
        .get("image_base64")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "图片引擎未返回图像数据".to_string())?;
    let mime = body
        .get("mime_type")
        .and_then(|v| v.as_str())
        .unwrap_or("image/png");
    let raw_data_url = format!("data:{mime};base64,{b64}");
    let final_data_url = if style != "photorealistic" {
        enforce_monochrome_graphite_data_url(&raw_data_url)
    } else {
        raw_data_url
    };
    Ok(json!({
        "dataUrl": final_data_url,
        "englishPrompt": english_prompt,
        "elapsedMs": body.get("elapsed_ms").and_then(|v| v.as_u64()).unwrap_or(0),
        "model": body.get("model").and_then(|v| v.as_str()).unwrap_or("SD 1.5 + LCM"),
        "params": {
            "width": eff_width,
            "height": eff_height,
            "steps": eff_steps,
            "guidanceScale": eff_guidance,
            "seed": eff_seed
        }
    }))
}

const FLUX2_OUTLINE_PREFIX: &str = "A simplified black fountain-pen ink line drawing on pure white paper, drawn with crisp, clean, minimal black pen strokes and clear contours. Flat white interiors with zero shading, zero hatching, and generous white negative space.";

fn local_outline_only(cloud_request: bool, policy: &crate::wsx_policy::WorkspaceXPolicy) -> bool {
    !cloud_request && !policy.use_cloud && policy.canonical_preset == "local-only"
}

// The shared storyboard anchor can contain the *entire* plot, including future
// events. Feed FLUX the current panel directly instead of asking a small model to
// retell that plot. Keep dialogue in the caption, outside the drawing.
fn local_panel_prompt(title: &str, desc: &str, prompt: &str, prefix: &str, note: &str) -> String {
    const STYLE: &str = "One silent scene, visual gestures and blank screen shapes.";
    let mut prompt = prompt.trim();
    if let Some(cached) = prompt.strip_prefix(FLUX2_OUTLINE_PREFIX) {
        // Old generated prompts can still describe earlier edits or other frames.
        // The first full-width separator starts the editor's appended revisions.
        // Later separators can be inside a spoken edit or between successive edits.
        prompt = if !desc.trim().is_empty() || !title.trim().is_empty() {
            cached.split_once('；').map(|(_, edits)| edits).unwrap_or_default()
        } else {
            cached.trim().trim_start_matches(STYLE)
        };
    }
    if !note.trim().is_empty() {
        if let Some(base) = prompt.strip_suffix(note.trim()).and_then(|s| s.strip_suffix('；')) {
            prompt = base;
        }
    }
    let mut parts = Vec::new();
    let mut scene: String = desc.trim().chars().take(400).collect();
    for (open, close) in [('“', '”'), ('"', '"'), ('「', '」')] {
        let mut offset = 0;
        while let Some(i) = scene[offset..].find(open) {
            let start = offset + i;
            let rest = &scene[start + open.len_utf8()..];
            let Some(end) = rest.find(close) else { break };
            let after = start + open.len_utf8() + end + close.len_utf8();
            let before = scene[..start].trim_end().trim_end_matches([':', '：', ',']).trim_end();
            if ["说", "问", "回答", "喊", "声音", "对白", " says", " asks", " replies"]
                .iter().any(|verb| before.ends_with(verb)) {
                scene.replace_range(start..after, " ");
                offset = start + 1;
            } else {
                offset = after;
            }
        }
    }
    // Reserve the editor's separator in the generated base only. User edits
    // retain their original punctuation even when redrawn without a new note.
    let title = title.replace('；', ";");
    let scene = scene.replace('；', ";");
    for part in [note, &title, &scene, prompt, prefix] {
        let cue: String = part.trim().chars().take(400).collect();
        if !cue.is_empty() && !parts.iter().any(|s: &String| s.contains(&cue)) {
            parts.push(cue);
        }
    }
    format!("{FLUX2_OUTLINE_PREFIX} {STYLE} {}", parts.join(" · "))
}

#[cfg(test)]
mod panel_tests {
    use super::*;

    #[test]
    fn redrawing_keeps_the_frame_without_repeating_the_generated_prompt() {
        let title = "01 · Entrance";
        let desc = "A cyclist parks outside the library.";
        let initial = local_panel_prompt(title, desc, "", "", "");
        assert_eq!(local_panel_prompt(title, desc, &initial, "", ""), initial);
        let old = format!("{initial}；改为「公交站」");
        let edited = local_panel_prompt("候车", "标牌上写着：“东站”", &old, "", "改为「公交站」");
        assert!(!edited.contains("library"));
        assert_eq!(edited.matches("公交站").count(), 1);
        assert!(edited.contains("东站"));
    }

    #[test]
    fn redraw_preserves_compound_and_successive_voice_edits_once() {
        let title = "门口";
        let desc = "行人等车；雨还在下";
        let base = local_panel_prompt(title, desc, "", "", "");
        let first = "改为近景；加一辆自行车";
        let saved = format!("{base}；{first}；保留站牌");
        for note in ["保留站牌", ""] {
            let prompt = local_panel_prompt(title, desc, &saved, "", note);
            for cue in ["行人等车", "雨还在下", "改为近景", "加一辆自行车", "保留站牌"] {
                assert_eq!(prompt.matches(cue).count(), 1, "{cue}: {prompt}");
            }
        }
        let redraw = local_panel_prompt(title, desc, &format!("{base}；{first}"), "", "");
        assert!(redraw.contains(first));
    }

    #[test]
    fn local_ink_uses_the_current_moment_and_keeps_edits_outside_dialogue() {
        let prompt = local_panel_prompt(
            "图书馆门口",
            "读者问：“能借书吗？”管理员伸手递卡。",
            "玻璃门；改为近景",
            "侧面",
            "改为近景",
        );
        for cue in ["图书馆门口", "管理员伸手递卡", "玻璃门", "侧面", "改为近景"] {
            assert!(prompt.contains(cue));
        }
        assert!(!prompt.contains("能借书吗"));
        assert_eq!(prompt.matches("改为近景").count(), 1);
    }

    #[test]
    fn cloud_requests_and_other_plans_keep_the_existing_editor() {
        for plan in ["A", "B", "C", "D"] {
            let policy = crate::wsx_policy::parse_policy_json(&json!({"preset": plan}), None, false);
            assert_eq!(local_outline_only(false, &policy), plan == "A");
            assert!(!local_outline_only(true, &policy));
        }
    }
}

/// Rewrite a single storyboard scene description into a unified 60–100 word FLUX.2 [klein] 4B
/// simplified black fountain-pen ink line drawing English prompt, using a language-matched prompt editor instruction.
pub async fn rewrite_flux2_outline_prompt(
    raw_scene: &str,
    lang: &str,
    ollama_model: &str,
    ollama_port: u16,
) -> String {
    let clean_scene = raw_scene.trim();
    if clean_scene.is_empty() {
        return FLUX2_OUTLINE_PREFIX.to_string();
    }
    if clean_scene.starts_with("A simplified black fountain-pen ink line drawing") {
        return clean_scene.to_string();
    }
    let fallback = format!(
        "{FLUX2_OUTLINE_PREFIX} A single clear scene showing {clean_scene}. The main figure is visible from head to toe performing the key action, rendered with minimal simplified black fountain-pen contours, clean geometric props, and sparse architectural lines on broad blank white paper."
    );
    if ollama_model.trim().is_empty() {
        return fallback;
    }

    let is_en = lang.eq_ignore_ascii_case("en");
    let (sys_prompt, user_msg) = if is_en {
        (
            "You are an image prompt editor for FLUX.2 [klein] 4B. Output ONLY the final English prompt paragraph (about 60-100 words) with no quotes, no markdown, and no explanation.",
            format!(
                "You are an image prompt editor for FLUX.2 [klein] 4B. Rewrite the input scene description into a single English prompt for a simplified black fountain-pen ink line drawing. The protagonist, action, perspective, and composition from the input define the scene content, while the rendering style must strictly follow the rules below.\n\n\
                Always start with this exact English opening:\n\
                \"{FLUX2_OUTLINE_PREFIX}\"\n\n\
                Then describe the scene in short, natural English sentences:\n\
                1. Preserve the subject, key action, spatial relationships between people and objects, and the requested perspective/composition. When full body is implied or requested, explicitly write \"visible from head to toe\".\n\
                2. Render everything as simplified fountain-pen ink contours: clean crisp black pen strokes, minimal geometric forms, and simplified facial/clothing outlines (e.g., a jacket shown by outer pen contour and two short fold lines, a floor suggested by a single horizon ink line). Avoid pencil smudge, gray shading, cross-hatching, or color.\n\
                3. Simplify the background to just a few essential ink contour lines that identify the setting, leaving wide pure white paper negative space.\n\
                4. Keep every description faithful to simplified black fountain-pen line art on pure white paper. Use affirmative sentences describing what to draw.\n\n\
                Output ONLY one English image prompt paragraph of about 60-100 words. Output the body text directly.\n\n\
                Scene description:\n\
                {clean_scene}"
            ),
        )
    } else {
        (
            "你是 FLUX.2 [klein] 4B 的图像提示词编辑器。只输出一段约 60–100 词的英文图像提示词正文，不要加引号、不要 Markdown、不要任何解释。",
            format!(
                "你是 FLUX.2 [klein] 4B 的图像提示词编辑器。将输入的场景描述改写成一段可直接用于图像生成的英文提示词，画面风格统一为「简化的钢笔画」（白底纯黑钢笔简笔线稿）。输入中的主角、动作、视角和构图是画面内容，渲染方式统一遵循以下规则。\n\n\
                每次使用以下英文开头：\n\
                “{FLUX2_OUTLINE_PREFIX}”\n\n\
                接着用简短的英文自然句描述场景：\n\
                1. 保留主体、关键动作、人物之间或与物体之间的位置关系，以及输入指定的视角和构图。输入要求全身时，明确写出 “visible from head to toe”。\n\
                2. 所有物体与人物都用简化的钢笔黑线轮廓表现：利落清晰的钢笔线条、极简几何造型、平白留空内部（例如，外套用外轮廓与两道短褶线表现，地面用简洁的一道地平墨线暗示）。不要涂色、不要灰调明暗、不要排线阴影。\n\
                3. 把背景简化到仅用寥寥数笔钢笔轮廓即可辨认场景的程度，其余区域保持大面积纯白纸面留白。\n\
                4. 所有描述都服从白底简化钢笔画（simplified black fountain-pen ink line drawing）的风格，用肯定句描述应当画出的内容。\n\n\
                只输出一段英文图像提示词，约 60–100 词。直接输出正文。\n\n\
                场景描述：\n\
                {clean_scene}"
            ),
        )
    };

    let fut = ollama::generate_text(ollama_model, ollama_port, sys_prompt, &user_msg, None, 0.25, 320);
    let Ok(Ok(raw)) = tokio::time::timeout(Duration::from_secs(25), fut).await else {
        return fallback;
    };

    let cleaned = raw
        .trim()
        .trim_matches('`')
        .trim_matches('"')
        .trim_matches('“')
        .trim_matches('”')
        .replace('\n', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    if cleaned.len() < 30 {
        return fallback;
    }
    if cleaned.starts_with(FLUX2_OUTLINE_PREFIX) {
        cleaned
    } else if cleaned.to_lowercase().starts_with("a simplified black fountain-pen ink line drawing") {
        cleaned
    } else {
        format!("{FLUX2_OUTLINE_PREFIX} {cleaned}")
    }
}

pub async fn translate_storyboard_prompts(
    frames: &[(String, String)],
    idea: &str,
    purpose: &str,
    hmw: &str,
    style: &str,
    lang: &str,
    ollama_model: &str,
    ollama_port: u16,
) -> (String, Vec<String>) {
    let is_en = lang.eq_ignore_ascii_case("en");
    let is_photo = style == "photorealistic";

    if !is_photo {
        // Use the unified FLUX.2 [klein] 4B minimalist black-ink outline prompt editor for every storyboard frame!
        let anchor = if is_en {
            format!("Consistent protagonist & product for: {}", if !idea.trim().is_empty() { idea.trim() } else { hmw.trim() })
        } else {
            format!("统一主角与方案轮廓：{}", if !idea.trim().is_empty() { idea.trim() } else { hmw.trim() })
        };
        if local_outline_only(crate::cloud_llm::active_context().is_some(), &crate::wsx_policy::load_active_policy()) {
            let prompts = frames.iter().map(|(t, d)| local_panel_prompt(t, d, "", "", "")).collect();
            return (anchor, prompts);
        }
        let mut out = Vec::with_capacity(frames.len());
        for (i, (title, desc)) in frames.iter().enumerate() {
            let raw_scene = if is_en {
                format!(
                    "Panel {} of {}: {}. {}. Project context: {}. Prototype purpose: {}. Full-body view where appropriate, clear spatial relationship with the product.",
                    i + 1,
                    frames.len(),
                    title.trim(),
                    desc.trim(),
                    idea.trim(),
                    purpose.trim()
                )
            } else {
                format!(
                    "第 {}/{} 格：{}。{}。核心方案：{}。原型用途：{}。需要看清人物全身动作及与核心产品的位置关系。",
                    i + 1,
                    frames.len(),
                    title.trim(),
                    desc.trim(),
                    idea.trim(),
                    purpose.trim()
                )
            };
            let rewritten = rewrite_flux2_outline_prompt(&raw_scene, lang, ollama_model, ollama_port).await;
            out.push(rewritten);
        }
        return (anchor, out);
    }

    let style_tag = if is_en {
        "cinematic 24mm wide film still, natural environmental lighting, deep architectural background, full scene"
    } else {
        "电影感真实广角场景摄影，24mm电影镜头，真实环境纵深与自然光影，非大头照"
    };

    let mut fallback_prompts: Vec<String> = frames
        .iter()
        .enumerate()
        .map(|(i, (title, desc))| {
            if is_en {
                format!("storyboard scene {}: {}, {}, {}", i + 1, title, desc, style_tag)
            } else {
                format!("第{}格画面：{}，{}，{}", i + 1, title, desc, style_tag)
            }
        })
        .collect();

    if ollama_model.trim().is_empty() || frames.is_empty() {
        return (String::new(), fallback_prompts);
    }

    let steps_list = frames
        .iter()
        .enumerate()
        .map(|(i, (t, d))| format!("{}. {} — {}", i + 1, t, d))
        .collect::<Vec<_>>()
        .join("\n");

    let (sys_prompt, user_msg) = if is_en {
        (
            "You are a UX storyboard director. Output ONLY strict JSON with keys 'anchor' (string) and 'prompts' (array of English strings matching the exact frame count). No markdown fences, no commentary.",
            format!(
                "Project context:\nHMW: {hmw}\nCore Solution: {idea}\nPrototype Purpose: {purpose}\n\n\
                Storyboard steps:\n{steps_list}\n\n\
                Return ONLY valid JSON: {{\"anchor\":\"...\",\"prompts\":[\"frame 1 prompt\",\"frame 2 prompt\",...]}}"
            ),
        )
    } else {
        (
            "你是设计思维分镜导演。严格只输出合法 JSON，包含 'anchor'（字符串）和 'prompts'（简短中文字符串数组，长度与分镜步数完全一致）。不要输出 markdown 或解释。",
            format!(
                "项目背景：\nHMW 命题：{hmw}\n核心方案：{idea}\n原型用途：{purpose}\n\n\
                分镜步骤：\n{steps_list}\n\n\
                严格只返回 JSON：{{\"anchor\":\"...\",\"prompts\":[\"第1格场景提示词\",\"第2格场景提示词\",...]}}"
            ),
        )
    };

    let llm_fut = ollama::generate_text(ollama_model, ollama_port, sys_prompt, &user_msg, None, 0.3, 1600);
    let Ok(Ok(raw)) = tokio::time::timeout(Duration::from_secs(45), llm_fut).await else {
        return (String::new(), fallback_prompts);
    };
    let trimmed = raw.trim();
    let json_slice = if let (Some(s), Some(e)) = (trimmed.find('{'), trimmed.rfind('}')) {
        &trimmed[s..=e]
    } else {
        trimmed
    };
    let Ok(parsed) = serde_json::from_str::<Value>(json_slice) else {
        return (String::new(), fallback_prompts);
    };
    let anchor = parsed.get("anchor").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    if let Some(arr) = parsed.get("prompts").and_then(|v| v.as_array()) {
        for (i, item) in arr.iter().enumerate() {
            if i >= fallback_prompts.len() { break; }
            if let Some(p) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                let sep = if is_en { ", " } else { "，" };
                fallback_prompts[i] = format!("{p}{sep}{style_tag}");
            }
        }
    }
    (anchor, fallback_prompts)
}

#[allow(dead_code)]
pub async fn generate_storyboard_frame_image(
    root_dir: &Path,
    models_dir: &Path,
    port: u16,
    frame_index: usize,
    total_frames: usize,
    frame_title: &str,
    frame_desc: &str,
    explicit_image_prompt: &str,
    story_anchor: &str,
    prev_frame_data_url: Option<&str>,
    img2img_strength: f64,
    idea: &str,
    purpose: &str,
    style: &str,
    iteration_note: &str,
    sd_params: &SdParams,
    ollama_model: &str,
    ollama_port: u16,
) -> Result<Value, String> {
    let total = total_frames.max(1);
    let step_num = frame_index + 1;

    // Always use FLUX.2 Klein 4B Q4 (stable-diffusion.cpp)
    let _ = (port, idea, purpose);
    let is_ppt_visual = iteration_note.contains("presentation slide key visual");
    {
        let mut scene_parts: Vec<String> = Vec::new();
        let text_core = format!("{frame_title}：{frame_desc}").trim_matches('：').trim().to_string();
        if !text_core.is_empty() {
            scene_parts.push(format!("本格文字剧情：{text_core}"));
        }
        if !explicit_image_prompt.trim().is_empty() {
            scene_parts.push(format!("画面补充提示：{}", explicit_image_prompt.trim()));
        }
        if !story_anchor.trim().is_empty() {
            scene_parts.push(format!("主角与场景一致设定：{}", story_anchor.trim()));
        }
        if !sd_params.prompt_prefix.trim().is_empty() {
            scene_parts.push(sd_params.prompt_prefix.trim().to_string());
        }
        let scene_body = if !scene_parts.is_empty() {
            scene_parts.join("；")
        } else {
            format!("{frame_title}，{frame_desc}")
        };
        let outline = !is_ppt_visual && style != "photorealistic";
        let (final_prompt, final_neg) = if outline && local_outline_only(
            crate::cloud_llm::active_context().is_some(), &crate::wsx_policy::load_active_policy(),
        ) {
            let p = local_panel_prompt(frame_title, frame_desc, explicit_image_prompt, &sd_params.prompt_prefix, iteration_note);
            (p, String::new())
        } else if outline {
            let trimmed_note = iteration_note.trim();
            let raw_with_note = if !trimmed_note.is_empty() && !scene_body.contains(trimmed_note) {
                format!("{scene_body}（重点修改要求：{trimmed_note}）")
            } else {
                scene_body
            };
            let lang_hint = if raw_with_note.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)) { "zh" } else { "en" };
            let p = rewrite_flux2_outline_prompt(&raw_with_note, lang_hint, ollama_model, ollama_port).await;
            (p, String::new())
        } else {
            let style_zh = match style {
                "photorealistic" => "电影感真实生活广角实拍镜头，24mm电影镜头景深，真实建筑环境与自然光线，完整交代空间与人物动作，绝非大头照",
                _ => "全画幅温暖手绘水彩水粉场景插画，丰富真实室内外建筑与道具细节，暖色调自然光影，人物全身或半身融入环境，无白边，绝非大头照",
            };
            let mut zh_parts: Vec<String> = Vec::new();
            if !sd_params.prompt_prefix.trim().is_empty() {
                zh_parts.push(sd_params.prompt_prefix.trim().to_string());
            }
            zh_parts.push(format!("单格宽屏画面（第{step_num}幕/共{total}幕），广角或中全景环境镜头，画面中完整展现真实场景与道具：{scene_body}"));
            if !story_anchor.trim().is_empty() {
                zh_parts.push(format!("固定主角与场景设定：{}", story_anchor.trim()));
            }
            if !iteration_note.trim().is_empty() {
                zh_parts.push(format!("微调要求：{}", iteration_note.trim()));
            }
            zh_parts.push(style_zh.to_string());
            (zh_parts.join("。"), String::new())
        };
        let base_seed = sd_params.seed.filter(|&s| s >= 0).unwrap_or(424242);
        let frame_seed = base_seed + (frame_index as i64) * 137;
        // Cap storyboard frame dimensions to fast 640x384 widescreen (~2.2x faster than 960x512)
        let eff_sb_w = sd_params.width.unwrap_or(640).min(640);
        let eff_sb_h = sd_params.height.unwrap_or(384).min(448);
        let mut res = generate_with_flux2_klein(
            root_dir,
            models_dir,
            &final_prompt,
            &final_neg,
            eff_sb_w,
            eff_sb_h,
            sd_params.steps.clamp(2, 6),
            1.0,
            Some(frame_seed),
            prev_frame_data_url,
            img2img_strength,
        )
        .await?;
        if !is_ppt_visual && style != "photorealistic" {
            if let Some(du) = res.get("dataUrl").and_then(|v| v.as_str()).map(|s| s.to_string()) {
                res["dataUrl"] = json!(enforce_monochrome_graphite_data_url(&du));
            }
        }
        res["index"] = json!(frame_index);
        res["title"] = json!(frame_title);
        res["desc"] = json!(frame_desc);
        res["imagePrompt"] = json!(if !explicit_image_prompt.trim().is_empty() {
            explicit_image_prompt.trim()
        } else {
            final_prompt.as_str()
        });
        return Ok(res);
    }

    #[allow(unreachable_code)]
    let (style_prefix, _style_name_en) = match style {
        "photorealistic" => (
            "24mm wide angle film still, natural environmental daylight, deep depth of field, authentic architecture, documentary scene",
            "24mm wide-angle realistic film still",
        ),
        _ => (
            PENCIL_SKETCH_SD15_STYLE,
            "hand-drawn graphite pencil concept sketch on warm sketchbook paper",
        ),
    };

    let is_pencil_sketch = style != "photorealistic" && !is_ppt_visual;
    // For pencil sketches, keep framing ultra-simple & single-scene (NEVER over-the-shoulder / two-shot / warm / deep background which cause split-style ghosts & duplicate people!)
    let shot_directive = if is_pencil_sketch {
        let simple_shots = [
            "single full-body scene, clean simple view",
            "single medium-wide scene, clean side view",
            "single full-body action scene, clean open space",
        ];
        simple_shots[frame_index % simple_shots.len()]
    } else {
        let shot_directives = [
            "(wide establishing shot:1.35), (environmental scenery:1.25), (full body in distance:1.2)",
            "(medium wide shot:1.3), (full room scenery:1.25), (full body action:1.15)",
            "(wide over-the-shoulder shot:1.3), (deep architectural background:1.25)",
            "(dramatic wide angle shot:1.35), (full room perspective:1.25), (small figure in room:1.2)",
            "(medium wide action shot:1.3), (clear environment and props:1.25), (waist-up in scene:1.15)",
            "(warm wide two-shot:1.35), (full doorway and interior background:1.25), (full body people:1.15)",
        ];
        shot_directives[frame_index % shot_directives.len()]
    };

    // SD 1.5 ignores negative words inside positive prompts ("no text" actually draws text!);
    // all portrait & artifact suppression must live strongly weighted in negative_prompt.
    let base_negative = if is_pencil_sketch {
        PENCIL_SKETCH_SD15_NEG
    } else {
        "(close-up:1.45), (portrait:1.45), (headshot:1.45), (face close-up:1.35), selfie, mugshot, cropped shoulders, looking at camera, shallow depth of field, bokeh, blurred background, studio backdrop, plain background, white border, paper border, margin, vignette, picture frame, grid, split screen, multi-panel, collage, 2x2, 3x3, comic panels, borders, frames, text, watermark, signature, speech bubbles, blurry, lowres, deformed hands, extra limbs, duplicate face, bad anatomy, mutated fingers"
    };

    // Sanitize LLM output for SD 1.5: strip portrait triggers, strip text/bubble/comic/color triggers, and cap word count so total stays safely < 75 CLIP tokens!
    let sanitize_sd15_scene = |raw: &str| -> String {
        let banned_substrings = [
            "close-up", "closeup", "close up", "headshot", "portrait", "selfie",
            "looking at camera", "blurred background", "bokeh", "no text", "no watermark",
            "without text", "no words", "not a portrait", "no portrait", "16:9", "aspect ratio",
            "chinese character", "characters on screen", "on screen", "voice bubble",
            "speech bubble", "bubble icon", "digital display", "multi-panel", "comic",
            "split screen", "collage", "watermark", "label", "icon",
        ];
        let color_substrings = [
            "warm ", "golden", "yellow", "orange", "brown", "wooden", "red ", "blue ",
            "green ", "glowing", "steam rising", "frosty", "shading", "cross-hatching", "shadows",
        ];
        let mut kept: Vec<String> = Vec::new();
        for seg in raw.split(',') {
            let clean = seg.trim().trim_matches('"').trim_matches('.');
            if clean.is_empty() {
                continue;
            }
            let low = clean.to_lowercase();
            if banned_substrings.iter().any(|b| low.contains(b)) {
                continue;
            }
            if is_pencil_sketch && color_substrings.iter().any(|b| low.contains(b)) {
                continue;
            }
            kept.push(clean.to_string());
        }
        let joined = kept.join(", ");
        let max_words = if is_pencil_sketch { 22 } else { 36 };
        let words: Vec<&str> = joined.split_whitespace().collect();
        if words.len() > max_words {
            words[..max_words].join(" ").trim_end_matches(',').to_string()
        } else {
            joined
        }
    };

    let explicit_clean = explicit_image_prompt.trim();
    let has_cjk = |s: &str| s.chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c));
    let display_prompt = if !explicit_clean.is_empty() {
        explicit_clean.to_string()
    } else {
        String::new()
    };
    let english_prompt = if !explicit_clean.is_empty() && !has_cjk(explicit_clean) {
        let tweak = iteration_note.trim();
        let prefix_clean = sd_params.prompt_prefix.trim();
        let clean_scene = sanitize_sd15_scene(explicit_clean);
        let mut parts: Vec<String> = Vec::new();
        if !prefix_clean.is_empty() {
            parts.push(prefix_clean.to_string());
        }
        if style != "photorealistic" && !is_ppt_visual {
            parts.push(style_prefix.to_string());
        }
        parts.push(shot_directive.to_string());
        if !clean_scene.is_empty() {
            parts.push(clean_scene);
        }
        if !tweak.is_empty() {
            parts.push(sanitize_sd15_scene(tweak));
        }
        if style == "photorealistic" || is_ppt_visual {
            parts.push(style_prefix.to_string());
        }
        parts.join(", ")
    } else {
        // Scene-first SD 1.5 fallback (concrete architecture & objects, small figure in room)
        let fallback_scene = "old Chinese apartment living room, wooden furniture, sunlit window, doorway, small figure of East Asian person standing by table holding object, warm ambient lighting".to_string();
        let subject_tags = if !ollama_model.trim().is_empty() {
            let anchor_hint = if !story_anchor.trim().is_empty() {
                format!("\nConsistent setting & clothing reference (distill character to <=5 words like 'elderly Chinese woman in grey sweater', NEVER describe face/glasses/wrinkles): {story_anchor}")
            } else {
                String::new()
            };
            let source_hint = if !explicit_clean.is_empty() {
                format!(
                    "Scene title: {frame_title}\nScene plot: {frame_desc}\nVisual scene description: {explicit_clean}"
                )
            } else {
                format!(
                    "Scene title: {frame_title}\nScene plot: {frame_desc}\nSolution: {idea}\nPurpose: {purpose}"
                )
            };
            let user_msg = format!(
                "Write ultra-minimalist, comma-separated line-sketch tags (STRICTLY 10-18 English words total!) for THIS SINGLE storyboard frame (Frame {step_num}/{total}).\n\
                RULES:\n\
                1. Describe ONLY: [1 simple outline human figure + 1 clear full-body action], [1 simple geometric product/prop], [blank white space].\n\
                2. Ideal example: 'simple outline of elderly woman gripping wall grab bar, small shower stool beside her, minimal clean white background'\n\
                3. NEVER include lighting, shadows, shading, cluttered background objects, facial details, or text/letters/screens.\n\
                4. Output ONLY comma-separated English visual tags. NO Chinese, NO quotes, NO sentences.{anchor_hint}\n{source_hint}\nUser tweak: {iteration_note}"
            );
            let fut = ollama::generate_text(
                ollama_model,
                ollama_port,
                "You are a minimalist UX wireframe prompt engineer. Output ONLY 10-18 comma-separated ultra-simple English visual tags: 1 simple outline person + 1 action + 1 simple prop on blank white space. Zero clutter, zero shading/lighting, zero text on screens, zero Chinese.",
                &user_msg,
                None,
                0.2,
                80,
            );
            tokio::time::timeout(Duration::from_secs(45), fut)
                .await
                .ok()
                .and_then(|r| r.ok())
                .map(|s| {
                    let cleaned = s
                        .trim()
                        .trim_matches('"')
                        .trim_start_matches("Prompt:")
                        .trim_start_matches("prompt:")
                        .replace('\n', ", ");
                    sanitize_sd15_scene(&cleaned)
                })
                .filter(|s| !s.is_empty() && !has_cjk(s))
                .unwrap_or(fallback_scene)
        } else {
            fallback_scene
        };
        let prefix_clean = sd_params.prompt_prefix.trim();
        let body = if style != "photorealistic" && !is_ppt_visual {
            format!("{style_prefix}, {shot_directive}, {subject_tags}")
        } else {
            format!("{shot_directive}, {subject_tags}, {style_prefix}")
        };
        if prefix_clean.is_empty() {
            body
        } else {
            format!("{prefix_clean}, {body}")
        }
    };

    let neg_extra = sd_params.negative_prompt.trim();
    let negative_prompt = if neg_extra.is_empty() {
        base_negative.to_string()
    } else {
        format!("{base_negative}, {neg_extra}")
    };

    let eff_width = clamp_dim(sd_params.width.unwrap_or(640));
    let eff_height = clamp_dim(sd_params.height.unwrap_or(384));
    let eff_steps = sd_params.steps.clamp(4, 12);
    let eff_guidance = sd_params.guidance_scale.clamp(0.5, 8.0);
    // Deterministic per-frame seed offset so every panel changes composition/pose/camera angle cleanly
    // instead of cloning the exact same pose across all 9 frames!
    let base_seed = sd_params.seed.filter(|&s| s >= 0).unwrap_or(424242);
    let frame_seed = base_seed.saturating_add((frame_index as i64) * 137);
    let eff_seed = Some(frame_seed);

    let mut payload = json!({
        "prompt": english_prompt,
        "negative_prompt": negative_prompt,
        "width": eff_width,
        "height": eff_height,
        "steps": eff_steps,
        "guidance_scale": eff_guidance,
        "seed": frame_seed
    });
    if let Some(prev_img) = prev_frame_data_url.map(str::trim).filter(|s| !s.is_empty()) {
        payload["init_image_base64"] = json!(prev_img);
        payload["strength"] = json!(img2img_strength.clamp(0.45, 0.9));
    }

    let (bootstrapping, stage, _) = bootstrap_snapshot();
    if bootstrapping {
        return Err(format!("图片引擎正在后台自动安装依赖，请稍候：{stage}"));
    }

    crate::isolation_guard::ensure_isolated_image_port_allowed(port)?;
    let client = loopback_client(240);
    let res = client
        .post(format!("http://127.0.0.1:{port}/api/generate"))
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("调用 127.0.0.1:{port} 生图服务失败：{e}（请先在右上角「本地引擎」点击「测试生图」确认引擎状态）"))?;

    if !res.status().is_success() {
        let status = res.status();
        let err_txt = res.text().await.unwrap_or_default();
        return Err(format!("SD 1.5 + LCM 返回 HTTP {status}：{err_txt}"));
    }
    let body: Value = res.json().await.map_err(|e| e.to_string())?;
    let b64 = body
        .get("image_base64")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "图片引擎未返回图像数据".to_string())?;
    let mime = body
        .get("mime_type")
        .and_then(|v| v.as_str())
        .unwrap_or("image/png");
    let raw_data_url = format!("data:{mime};base64,{b64}");
    let final_data_url = if is_pencil_sketch {
        enforce_monochrome_graphite_data_url(&raw_data_url)
    } else {
        raw_data_url
    };
    Ok(json!({
        "index": frame_index,
        "title": frame_title,
        "desc": frame_desc,
        "imagePrompt": if !display_prompt.is_empty() { display_prompt } else { english_prompt.clone() },
        "dataUrl": final_data_url,
        "englishPrompt": english_prompt,
        "elapsedMs": body.get("elapsed_ms").and_then(|v| v.as_u64()).unwrap_or(0),
        "model": body.get("model").and_then(|v| v.as_str()).unwrap_or("SD 1.5 + LCM"),
        "params": {
            "width": eff_width,
            "height": eff_height,
            "steps": eff_steps,
            "guidanceScale": eff_guidance,
            "seed": eff_seed
        }
    }))
}


static SDCPP_RUNNING_PIDS: std::sync::Mutex<Vec<u32>> = std::sync::Mutex::new(Vec::new());
static SDCPP_CANCELLED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Immediately terminate any running stable-diffusion.cpp generation (user pressed Stop).
pub fn cancel_running_generations() -> usize {
    let pids: Vec<u32> = SDCPP_RUNNING_PIDS.lock().map(|p| p.clone()).unwrap_or_default();
    if pids.is_empty() {
        return 0;
    }
    SDCPP_CANCELLED.store(true, std::sync::atomic::Ordering::SeqCst);
    for pid in &pids {
        #[cfg(unix)]
        {
            let _ = Command::new("kill").args(["-TERM", &pid.to_string()]).status();
        }
        #[cfg(windows)]
        {
            let mut k = Command::new("taskkill");
            configure_hidden_cmd(&mut k);
            let _ = k.args(["/PID", &pid.to_string(), "/T", "/F"]).status();
        }
    }
    pids.len()
}
