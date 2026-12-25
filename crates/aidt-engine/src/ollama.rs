use reqwest::Client;
use serde_json::{json, Value};
use std::collections::HashMap;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

static MANAGED_OLLAMA: Mutex<Option<(u16, Child)>> = Mutex::new(None);
static VISION_CAP_CACHE: OnceLock<Mutex<HashMap<String, (bool, usize)>>> = OnceLock::new();

#[cfg(not(target_os = "windows"))]
const OLLAMA_PATHS: &[&str] = &[
    "/Applications/Ollama.app/Contents/Resources/ollama",
    "/opt/homebrew/bin/ollama",
    "/usr/local/bin/ollama",
    "/usr/bin/ollama",
];

fn loopback_client(timeout_secs: u64) -> Client {
    Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .unwrap_or_else(|_| Client::new())
}

fn find_isolated_ollama_binary() -> Option<PathBuf> {
    let bin_name = if cfg!(target_os = "windows") {
        "ollama.exe"
    } else {
        "ollama"
    };
    let roots = crate::isolation_guard::allowed_isolated_roots(None, None);
    if roots.is_empty() {
        return None;
    }
    if let Ok(bundled) = std::env::var("AIDT_OLLAMA_BIN") {
        let trimmed = bundled.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if crate::isolation_guard::is_path_within_isolated_roots(&p, &roots) && p.is_file() {
                return std::fs::canonicalize(&p).ok();
            }
        }
    }
    for root in &roots {
        for cand in [root.join("ollama-runtime").join(bin_name), root.join(bin_name)] {
            if crate::isolation_guard::is_path_within_isolated_roots(&cand, &roots) && cand.is_file() {
                return std::fs::canonicalize(&cand).ok();
            }
        }
    }
    None
}

pub fn find_ollama_binary() -> Option<PathBuf> {
    if crate::isolation_guard::is_isolated_mode() {
        return find_isolated_ollama_binary();
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let candidate = PathBuf::from(local_app_data)
                .join("Programs")
                .join("Ollama")
                .join("ollama.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        if let Some(path_os) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_os) {
                let candidate = dir.join("ollama.exe");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        // Fall back to bundled Ollama runtime inside AIDT Windows install (zero manual install!)
        if let Ok(bundled) = std::env::var("AIDT_OLLAMA_BIN") {
            let p = PathBuf::from(bundled.trim());
            if p.is_file() {
                return Some(p);
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                let direct = exe_dir.join("ollama-runtime").join("ollama.exe");
                if direct.is_file() {
                    return Some(direct);
                }
                if let Some(app_dir) = exe_dir.parent() {
                    let parent_bundled = app_dir.join("ollama-runtime").join("ollama.exe");
                    if parent_bundled.is_file() {
                        return Some(parent_bundled);
                    }
                }
            }
        }
        None
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Some(found) = OLLAMA_PATHS.iter().map(PathBuf::from).find(|p| p.is_file()) {
            return Some(found);
        }
        if let Ok(home) = std::env::var("HOME") {
            let user_app = PathBuf::from(&home).join("Applications/Ollama.app/Contents/Resources/ollama");
            if user_app.is_file() {
                return Some(user_app);
            }
            let local_bin = PathBuf::from(&home).join(".local/bin/ollama");
            if local_bin.is_file() {
                return Some(local_bin);
            }
        }
        if let Some(path_os) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_os) {
                let candidate = dir.join("ollama");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        // Fall back to bundled Ollama runtime inside AIDT.app (zero manual install!)
        if let Ok(bundled) = std::env::var("AIDT_OLLAMA_BIN") {
            let p = PathBuf::from(bundled.trim());
            if p.is_file() {
                return Some(p);
            }
        }
        None
    }
}

pub async fn list_local_models(port: u16) -> Result<Vec<Value>, String> {
    crate::isolation_guard::ensure_isolated_ollama_port_allowed(port)?;
    let client = loopback_client(5);
    let url = format!("http://127.0.0.1:{port}/api/tags");
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("无法连接本地 Ollama ({url}): {e}"))?;
    if !res.status().is_success() {
        return Err(format!("Ollama HTTP {}", res.status()));
    }
    let body: Value = res.json().await.map_err(|e| e.to_string())?;
    let models = body
        .get("models")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let filtered: Vec<Value> = models
        .into_iter()
        .filter(|item| {
            let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let size = item.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
            if name.is_empty() || size == 0 {
                return false;
            }
            if item.get("remote_host").and_then(|v| v.as_str()).is_some()
                || item.get("remote_model").and_then(|v| v.as_str()).is_some()
            {
                return false;
            }
            if name.to_lowercase().contains("embed") {
                return false;
            }
            true
        })
        .map(|item| {
            let digest = item
                .get("digest")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .chars()
                .take(12)
                .collect::<String>();
            json!({
                "name": item.get("name").and_then(|v| v.as_str()).unwrap_or(""),
                "size": item.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                "digest": digest,
                "modified_at": item.get("modified_at").and_then(|v| v.as_str()).unwrap_or("")
            })
        })
        .collect();
    Ok(filtered)
}

pub async fn inspect_model_vision(port: u16, model: &str) -> (bool, usize) {
    if crate::cloud_llm::active_context().is_some() {
        return (true, 4);
    }
    if crate::isolation_guard::ensure_isolated_ollama_port_allowed(port).is_err() {
        return (false, 0);
    }
    let trimmed = model.trim();
    if trimmed.is_empty() {
        return (false, 0);
    }
    let key = format!("{port}|{trimmed}");
    let cache = VISION_CAP_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(&hit) = guard.get(&key) {
            return hit;
        }
    }
    let client = loopback_client(4);
    let mut result = (false, 0usize);
    let mut fetched_ok = false;
    if let Ok(res) = client
        .post(format!("http://127.0.0.1:{port}/api/show"))
        .json(&json!({ "name": trimmed }))
        .send()
        .await
    {
        if res.status().is_success() {
            if let Ok(body) = res.json::<Value>().await {
                fetched_ok = true;
                let caps_has_vision = body
                    .get("capabilities")
                    .and_then(|v| v.as_array())
                    .map(|arr| arr.iter().any(|c| c.as_str() == Some("vision")))
                    .unwrap_or(false);
                let info_has_vision = body
                    .get("model_info")
                    .and_then(|v| v.as_object())
                    .map(|obj| obj.keys().any(|k| k.contains(".vision.")))
                    .unwrap_or(false);
                if caps_has_vision || info_has_vision {
                    let param_str = body
                        .pointer("/details/parameter_size")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_ascii_uppercase();
                    let large_model = param_str.contains("9B")
                        || param_str.contains("12B")
                        || param_str.contains("14B")
                        || param_str.contains("27B")
                        || param_str.contains("32B")
                        || trimmed.to_ascii_lowercase().contains("9b")
                        || trimmed.to_ascii_lowercase().contains("27b");
                    let max_imgs = if large_model { 4 } else { 3 };
                    result = (true, max_imgs);
                }
            }
        }
    }
    if fetched_ok {
        if let Ok(mut guard) = cache.lock() {
            guard.insert(key, result);
        }
    }
    result
}

pub async fn check_engine(port: u16, preferred: &str) -> Value {
    let wsx_policy = crate::wsx_policy::load_active_policy();
    let wsx_gw = crate::wsx_policy::resolve_wsx_gateway_url();
    let wsx_policy_json = wsx_policy.to_status_json(wsx_gw.as_deref());

    // When WorkspaceX policy routes LLM to cloud via WSX_GATEWAY_URL, report ready directly.
    if wsx_policy.use_cloud && wsx_gw.is_some() {
        return json!({
            "ok": true,
            "installed": true,
            "port": port,
            "models": [],
            "activeModel": wsx_policy.effective_model,
            "vision": true,
            "maxImages": 4,
            "message": format!("WorkspaceX Cloud ({}) · {}", wsx_policy.preset, wsx_policy.effective_model),
            "preset": wsx_policy.preset,
            "useCloud": true,
            "effectiveModel": wsx_policy.effective_model,
            "managedByWorkspaceX": true,
            "workspaceXPolicy": wsx_policy_json,
        });
    }

    if let Err(msg) = crate::isolation_guard::ensure_isolated_ollama_port_allowed(port) {
        let installed = find_ollama_binary().is_some();
        return json!({
            "ok": false,
            "installed": installed,
            "port": port,
            "models": [],
            "activeModel": "",
            "vision": false,
            "maxImages": 0,
            "message": msg,
            "preset": wsx_policy.preset,
            "useCloud": wsx_policy.use_cloud,
            "effectiveModel": wsx_policy.effective_model,
            "managedByWorkspaceX": true,
            "workspaceXPolicy": wsx_policy_json,
        });
    }
    match list_local_models(port).await {
        Ok(models) => {
            let names: Vec<String> = models
                .iter()
                .filter_map(|m| m.get("name").and_then(|v| v.as_str()).map(String::from))
                .collect();
            let active = names
                .iter()
                .find(|n| n.as_str() == preferred)
                .or_else(|| names.iter().find(|n| n.as_str() == "qwen3.5:4b"))
                .or_else(|| names.iter().find(|n| n.starts_with("qwen3.5")))
                .or_else(|| names.first())
                .cloned()
                .unwrap_or_default();
            let (vision, max_images) = inspect_model_vision(port, &active).await;
            let msg = if active.is_empty() {
                "本地 Ollama 已连接，但未检测到对话模型权重".to_string()
            } else {
                format!("本地引擎就绪 · {active}")
            };
            let effective_model = if !active.is_empty() {
                active.clone()
            } else {
                wsx_policy.effective_model.clone()
            };
            json!({
                "ok": true,
                "installed": true,
                "port": port,
                "models": models,
                "activeModel": active,
                "vision": vision,
                "maxImages": max_images,
                "message": msg,
                "preset": wsx_policy.preset,
                "useCloud": wsx_policy.use_cloud,
                "effectiveModel": effective_model,
                "managedByWorkspaceX": true,
                "workspaceXPolicy": wsx_policy_json,
            })
        }
        Err(_) => {
            let installed = find_ollama_binary().is_some();
            json!({
                "ok": false,
                "installed": installed,
                "port": port,
                "models": [],
                "activeModel": "",
                "vision": false,
                "maxImages": 0,
                "message": if installed {
                    format!("本机已安装 Ollama，但尚未启动（端口 {port}）")
                } else {
                    "本机尚未安装 Ollama 引擎，请先下载安装 Ollama 后即可一键拉取本地模型".to_string()
                },
                "preset": wsx_policy.preset,
                "useCloud": wsx_policy.use_cloud,
                "effectiveModel": wsx_policy.effective_model,
                "managedByWorkspaceX": true,
                "workspaceXPolicy": wsx_policy_json,
            })
        }
    }
}

pub async fn start_local_engine(port: u16) -> Result<Value, String> {
    crate::isolation_guard::ensure_isolated_ollama_port_allowed(port)?;
    let existing = check_engine(port, "").await;
    if existing.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Ok(existing);
    }
    let bin = find_ollama_binary()
        .ok_or_else(|| "未在本机找到 Ollama 可执行文件，请先安装 Ollama。".to_string())?;
    {
        let mut guard = MANAGED_OLLAMA.lock().map_err(|_| "锁状态异常".to_string())?;
        if let Some((bound, child)) = guard.as_mut() {
            let exited = matches!(child.try_wait(), Ok(Some(_)) | Err(_));
            if *bound != port || exited {
                if !exited {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                *guard = None;
            }
        }
        if guard.is_none() {
            let mut cmd = Command::new(&bin);
            cmd.arg("serve")
                .env("OLLAMA_HOST", format!("127.0.0.1:{port}"))
                .env("OLLAMA_NO_CLOUD", "1")
                .env("OLLAMA_NOPRUNE", "1")
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(target_os = "macos")]
            if let Some(bin_dir) = bin.parent() {
                cmd.env("DYLD_LIBRARY_PATH", bin_dir);
            }
            #[cfg(target_os = "windows")]
            {
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
                if let Some(bin_dir) = bin.parent() {
                    cmd.current_dir(bin_dir);
                }
            }
            let child = cmd
                .spawn()
                .map_err(|e| format!("启动 Ollama 失败：{e}"))?;
            *guard = Some((port, child));
        }
    }
    for _ in 0..25 {
        tokio::time::sleep(Duration::from_millis(300)).await;
        let st = check_engine(port, "").await;
        if st.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
            return Ok(st);
        }
    }
    Err(format!("已启动本地 Ollama（端口 {port}），但等待连接超时。"))
}

pub async fn generate_text(
    model: &str,
    port: u16,
    system: &str,
    user_prompt: &str,
    format: Option<Value>,
    temperature: f32,
    num_predict: i32,
) -> Result<String, String> {
    let result = generate_text_for(
        model, port, system, user_prompt, format, temperature, num_predict, TextTask::General(None),
    ).await;
    track_group_generation(result)
}

// Text and structured prompts both need to flag failed calls before the
// workshop handler can turn them into a template reply.
fn track_group_generation(result: Result<String, String>) -> Result<String, String> {
    if !result.as_ref().is_ok_and(|text| !text.trim().is_empty()) {
        crate::group_workshop::model_failed();
    }
    result
}

/// Report requests have a 300s UI deadline. Leave time to save the result
/// and return it. This does not change the managed/cloud request budget.
pub async fn generate_report_text(
    model: &str,
    port: u16,
    system: &str,
    prompt: &str,
) -> Result<String, String> {
    generate_text_for(model, port, system, prompt, None, 0.25, 2600, TextTask::Report).await
}

#[derive(Clone, Copy)]
enum TextTask<'a> {
    General(Option<&'a str>),
    Report,
}

#[allow(clippy::too_many_arguments)]
async fn generate_text_for(
    model: &str,
    port: u16,
    system: &str,
    user_prompt: &str,
    format: Option<Value>,
    temperature: f32,
    num_predict: i32,
    task: TextTask<'_>,
) -> Result<String, String> {
    if let Some(ctx) = crate::cloud_llm::active_context() {
        let json_mode = format.is_some();
        let sys_owned;
        let effective_sys = match format.as_ref() {
            Some(schema) if schema.is_object() => {
                sys_owned = format!(
                    "{system}\n\nIMPORTANT: Output ONLY a valid JSON object matching this JSON Schema (no markdown fences, no commentary):\n{schema}"
                );
                sys_owned.as_str()
            }
            _ => system,
        };
        return crate::cloud_llm::execute_chat_via_core_gateway(
            &ctx,
            Some(effective_sys),
            user_prompt,
            json_mode,
        )
        .await;
    }
    // Unified WorkspaceX model routing: route Plan B/C/D through WSX_GATEWAY_URL while keeping Plan A on local Ollama.
    let wsx_policy = crate::wsx_policy::load_active_policy();
    if !crate::group_workshop::active() && wsx_policy.use_cloud {
        if let Some(gw_url) = crate::wsx_policy::resolve_wsx_gateway_url() {
            let sys_owned;
            let effective_sys = match format.as_ref() {
                Some(schema) if schema.is_object() => {
                    sys_owned = format!(
                        "{system}\n\nIMPORTANT: Output ONLY a valid JSON object matching this JSON Schema (no markdown fences, no commentary):\n{schema}"
                    );
                    sys_owned.as_str()
                }
                _ => system,
            };
            return crate::wsx_policy::execute_chat_via_wsx_gateway(
                &gw_url,
                &wsx_policy,
                effective_sys,
                user_prompt,
            )
            .await;
        }
    }
    crate::isolation_guard::ensure_isolated_ollama_port_allowed(port)?;
    if model.trim().is_empty() || (crate::group_workshop::active() && model.trim() == "workspacex-cloud") {
        return Err("未指定本地模型".to_string());
    }
    let client = loopback_client(match task {
        TextTask::General(_) => 180,
        TextTask::Report => 270,
    });
    // Additional workshop data belongs only in the loopback payload, never either gateway.
    let user_prompt = match task {
        TextTask::General(Some(local_prompt)) => local_prompt,
        _ => user_prompt,
    };
    let mut payload = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user_prompt }
        ],
        "think": false,
        "stream": false,
        "options": {
            "temperature": temperature,
            "num_ctx": 4096,
            "num_predict": num_predict
        }
    });
    if let Some(fmt) = format {
        payload["format"] = fmt;
    }
    let res = client
        .post(format!("http://127.0.0.1:{port}/api/chat"))
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("本地模型请求失败：{e}"))?;
    if !res.status().is_success() {
        return Err(format!("Ollama HTTP {}", res.status()));
    }
    let body: Value = res.json().await.map_err(|e| e.to_string())?;
    if let Some(err) = body.get("error").and_then(|v| v.as_str()) {
        return Err(format!("Ollama 推理错误：{err}"));
    }
    if matches!(task, TextTask::Report)
        && body.get("done_reason").and_then(Value::as_str) == Some("length")
    {
        return Err("Local model output reached its length limit".to_string());
    }
    Ok(body
        .pointer("/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string())
}

pub async fn analyze_images(
    model: &str,
    port: u16,
    system: &str,
    user_prompt: &str,
    data_urls: &[String],
    num_predict: i32,
) -> Result<String, String> {
    let active_cloud = crate::cloud_llm::active_context();
    if model.trim().is_empty() && active_cloud.is_none() {
        return Err("未指定本地多模态模型".to_string());
    }
    let raw_images: Vec<String> = data_urls
        .iter()
        .filter_map(|d| {
            let s = d
                .trim()
                .split_once(";base64,")
                .map(|(_, b)| b)
                .unwrap_or_else(|| d.trim());
            if s.is_empty() {
                None
            } else {
                Some(s.to_string())
            }
        })
        .collect();
    if raw_images.is_empty() {
        return Err("缺少图片数据".to_string());
    }
    if let Some(ctx) = active_cloud {
        return crate::cloud_llm::execute_vision_via_core_gateway(
            &ctx,
            Some(system),
            user_prompt,
            &raw_images,
        )
        .await;
    }
    crate::isolation_guard::ensure_isolated_ollama_port_allowed(port)?;
    let client = loopback_client(300);
    let payload = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user_prompt, "images": raw_images }
        ],
        "think": false,
        "stream": false,
        "options": {
            "temperature": 0.15,
            "num_ctx": 4096,
            "num_predict": num_predict
        }
    });
    let res = client
        .post(format!("http://127.0.0.1:{port}/api/chat"))
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("本地视觉模型请求失败：{e}"))?;
    if !res.status().is_success() {
        return Err(format!("Ollama Vision HTTP {}", res.status()));
    }
    let body: Value = res.json().await.map_err(|e| e.to_string())?;
    if let Some(err) = body.get("error").and_then(|v| v.as_str()) {
        return Err(format!("Ollama 视觉推理错误：{err}"));
    }
    Ok(body
        .pointer("/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string())
}

pub async fn analyze_images_batched<F>(
    model: &str,
    port: u16,
    system: &str,
    user_prompt: &str,
    data_urls: &[String],
    batch_size: usize,
    num_predict: i32,
    mut on_progress: F,
) -> Result<String, String>
where
    F: FnMut(usize, usize, usize, usize, usize),
{
    if data_urls.is_empty() {
        return Err("缺少图片数据".to_string());
    }
    let step = batch_size.clamp(1, 6);
    let total = data_urls.len();
    let total_batches = total.div_ceil(step);
    let mut parts: Vec<String> = Vec::new();
    let mut last_err: Option<String> = None;

    for (bi, chunk) in data_urls.chunks(step).enumerate() {
        let start_num = bi * step + 1;
        let end_num = (bi * step + chunk.len()).min(total);
        on_progress(bi + 1, total_batches, start_num, end_num, total);

        let batch_prompt = if total_batches > 1 {
            format!(
                "{user_prompt}\n\n（当前为第 {}/{} 批，包含第 {}–{} 张图片，共 {} 张。请准确完整提取本批所有图片中的文字与要点。）",
                bi + 1,
                total_batches,
                start_num,
                end_num,
                total
            )
        } else {
            user_prompt.to_string()
        };

        match analyze_images(model, port, system, &batch_prompt, chunk, num_predict).await {
            Ok(text) if !text.trim().is_empty() => {
                if total_batches > 1 {
                    parts.push(format!(
                        "【第 {}–{} 张图片识别内容（第 {}/{} 批）】\n{}",
                        start_num,
                        end_num,
                        bi + 1,
                        total_batches,
                        text.trim()
                    ));
                } else {
                    parts.push(text.trim().to_string());
                }
            }
            Ok(_) => {}
            Err(e) => {
                last_err = Some(e);
            }
        }
    }

    if !parts.is_empty() {
        Ok(parts.join("\n\n"))
    } else if let Some(err) = last_err {
        Err(err)
    } else {
        Ok(String::new())
    }
}

pub async fn analyze_image(
    model: &str,
    port: u16,
    system: &str,
    user_prompt: &str,
    data_url_or_b64: &str,
    num_predict: i32,
) -> Result<String, String> {
    analyze_images(
        model,
        port,
        system,
        user_prompt,
        &[data_url_or_b64.to_string()],
        num_predict,
    )
    .await
}

pub async fn generate_json(
    model: &str,
    port: u16,
    system: &str,
    user_prompt: &str,
    schema: Value,
    temperature: f32,
    num_predict: i32,
) -> Result<Value, String> {
    generate_json_with_local_prompt(model, port, system, user_prompt, None, schema, temperature, num_predict).await
}

#[allow(clippy::too_many_arguments)]
pub async fn generate_json_with_local_prompt(
    model: &str,
    port: u16,
    system: &str,
    user_prompt: &str,
    local_prompt: Option<&str>,
    schema: Value,
    temperature: f32,
    num_predict: i32,
) -> Result<Value, String> {
    let result = generate_text_for(
        model, port, system, user_prompt, Some(schema.clone()), temperature, num_predict,
        TextTask::General(local_prompt),
    ).await;
    let raw = track_group_generation(result)?;
    parse_structured_answer(&raw, &schema).map_err(|error| {
        crate::group_workshop::model_failed();
        if let Some(ctx) = crate::cloud_llm::active_context() {
            ctx.record_block("cloud_execution_blocked: CLOUD_STRUCTURED_ANSWER_INVALID");
        }
        error
    })
}

// A completed agent turn may include a schema, status objects, and a fenced
// answer. Parse complete top-level values, not the substring between the
// first and last braces. Ignore nested examples and incomplete fragments.
fn parse_structured_answer(raw: &str, schema: &Value) -> Result<Value, String> {
    let matches = |v: &Value| {
        let fields = schema.get("required").and_then(Value::as_array);
        if fields.is_none() && schema["type"] != "object" {
            return true;
        }
        v.is_object() && fields.into_iter().flatten().all(|k| {
            k.as_str().is_some_and(|key| v.get(key).is_some())
        })
    };
    if let Ok(value) = serde_json::from_str::<Value>(raw.trim()) {
        return matches(&value).then_some(value).ok_or_else(|| "JSON 缺少所需字段".into());
    }
    let mut rest = raw;
    let mut last = None;
    // Bound parsing work even for malformed or deeply nested input.
    for _ in 0..64 {
        let Some(start) = rest.find('{') else { break };
        rest = &rest[start..];
        let mut stream = serde_json::Deserializer::from_str(rest).into_iter::<Value>();
        match stream.next() {
            Some(Ok(value)) => {
                if matches(&value) {
                    last = Some(value);
                }
                rest = &rest[stream.byte_offset()..];
            }
            _ => {
                // Do not treat a nested property of a truncated object as an answer.
                let Some(line) = rest.find('\n') else { break };
                rest = &rest[line + 1..];
            }
        }
    }
    last.ok_or_else(|| "JSON 解析失败，未找到完整的结构化结果".into())
}

#[cfg(test)]
mod structured_answer_tests {
    use super::*;
    #[test]
    fn extracts_final_shape_even_after_a_schema_or_progress() {
        let schema = json!({"type":"object","required":["answer"]});
        let raw = r#"说明 {"properties":{"answer":{"type":"string"}}}
```json
{"answer":"保留 } 和 { 字符"}
```
{"status":"done"}"#;
        assert_eq!(parse_structured_answer(raw, &schema).unwrap()["answer"], "保留 } 和 { 字符");
        assert!(parse_structured_answer(r#"{"properties":{"answer":"not a result"}}"#, &schema).is_err());
        assert!(parse_structured_answer(r#"{"answer":"unfinished"#, &schema).is_err());
    }
    #[test]
    fn accepts_the_last_complete_object_without_merging_turns() {
        let schema = json!({"required":["quote","reason"]});
        let raw = r#"{"quote":"draft","reason":"draft"}{"quote":"final","reason":"valid"}"#;
        assert_eq!(parse_structured_answer(raw, &schema).unwrap()["quote"], "final");
        assert!(parse_structured_answer(r#"{"quote":"a"}{"reason":"b"}"#, &schema).is_err());
    }
}

pub async fn unload_idle_models(port: u16) -> Result<(), String> {
    crate::isolation_guard::ensure_isolated_ollama_port_allowed(port)?;
    crate::isolation_guard::ensure_isolated_host_process_ops_allowed("host_service_shutdown")?;
    let client = loopback_client(2);
    if let Ok(resp) = client.get(format!("http://127.0.0.1:{port}/api/ps")).send().await {
        if let Ok(ps) = resp.json::<Value>().await {
            if let Some(models) = ps.get("models").and_then(|v| v.as_array()) {
                for m in models {
                    if let Some(name) = m.get("name").and_then(|v| v.as_str()) {
                        let _ = client
                            .post(format!("http://127.0.0.1:{port}/api/generate"))
                            .json(&json!({ "model": name, "keep_alive": 0 }))
                            .send()
                            .await;
                    }
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_inspect_model_vision_does_not_poison_cache_offline() {
        // Bind an ephemeral port and immediately drop it so it is guaranteed unreachable
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);

        let res = inspect_model_vision(closed_port, "qwen3.5:4b").await;
        assert_eq!(res, (false, 0));

        let key = format!("{closed_port}|qwen3.5:4b");
        let cache = VISION_CAP_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        let guard = cache.lock().unwrap();
        assert!(!guard.contains_key(&key), "unreachable Ollama must not poison VISION_CAP_CACHE");
    }

    #[tokio::test]
    async fn test_generate_text_empty_model_fails_fast() {
        let err = generate_text("", 11434, "sys", "hi", None, 0.2, 16).await;
        assert!(err.is_err());
    }
}
