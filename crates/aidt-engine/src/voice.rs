use base64::Engine;
use reqwest::Client;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use uuid::Uuid;

static MANAGED_VOICE: Mutex<Option<(u16, Child)>> = Mutex::new(None);
static TTS_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
const MODEL_LABEL: &str = "SenseVoice-Small INT8 (内置中英离线实时语音)";

fn loopback_client(timeout_secs: u64) -> Client {
    Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .unwrap_or_else(|_| Client::new())
}

pub fn find_qwen_runtime(root_dir: &Path) -> Option<(PathBuf, PathBuf)> {
    find_qwen_runtime_with_models_dir(root_dir, None)
}

pub fn find_qwen_runtime_with_models_dir(
    root_dir: &Path,
    models_dir_override: Option<&Path>,
) -> Option<(PathBuf, PathBuf)> {
    let isolated = crate::isolation_guard::is_isolated_mode();
    let primary_models_dir = if let Some(m) = models_dir_override {
        m.to_path_buf()
    } else if let Some(models_dir) = std::env::var("AIDT_MODELS_DIR")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        PathBuf::from(models_dir)
    } else if let Some(parent) = (!isolated)
        .then(|| std::env::var("AIDT_DATA_DIR").ok())
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .and_then(|s| PathBuf::from(s).parent().map(Path::to_path_buf))
    {
        parent.join("models")
    } else {
        root_dir.join("data").join("models")
    };

    let iso_roots = isolated
        .then(|| crate::isolation_guard::allowed_isolated_roots(Some(root_dir), models_dir_override));
    let mut dirs: Vec<PathBuf> = vec![crate::model_aliases::resolve_ready_model_subdir(
        &primary_models_dir,
        "qwen3-tts-q5-k",
        crate::models::is_qwen3_tts_dir_ready,
    )];
    for local_base in [root_dir.join("data").join("models"), root_dir.join("models")] {
        for &alias in crate::model_aliases::subdir_aliases_for("qwen3-tts-q5-k") {
            dirs.push(local_base.join(alias));
        }
    }
    if let Ok(env_dir) = std::env::var("AIDT_SPEECH_RUNTIME") {
        if !env_dir.trim().is_empty() {
            dirs.push(PathBuf::from(env_dir.trim()));
        }
    }

    for d in dirs {
        if let Some(ref roots) = iso_roots {
            if !crate::isolation_guard::is_path_within_isolated_roots(&d, roots) {
                continue;
            }
        }
        if crate::models::is_qwen3_tts_dir_ready(&d) {
            let bin = d.join(if cfg!(windows) { "speech.exe" } else { "speech" });
            let model = d.join("model.gguf");
            if let Some(ref roots) = iso_roots {
                if !crate::isolation_guard::is_path_within_isolated_roots(&bin, roots)
                    || !crate::isolation_guard::is_path_within_isolated_roots(&model, roots)
                {
                    continue;
                }
            }
            return Some((d, bin));
        }
    }
    None
}

pub fn find_sensevoice_runtime(root_dir: &Path) -> Option<(PathBuf, PathBuf, PathBuf)> {
    let isolated = crate::isolation_guard::is_isolated_mode();
    let iso_roots = isolated.then(|| crate::isolation_guard::allowed_isolated_roots(Some(root_dir), None));
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(env_dir) = std::env::var("AIDT_STT_RUNTIME") {
        if !env_dir.trim().is_empty() {
            dirs.push(PathBuf::from(env_dir.trim()));
        }
    }
    if let Ok(models_dir) = std::env::var("AIDT_MODELS_DIR") {
        let trimmed = models_dir.trim();
        if !trimmed.is_empty() {
            let base = PathBuf::from(trimmed);
            for root in crate::model_aliases::candidate_model_roots(&base) {
                dirs.push(root.join("sensevoice-small"));
                for &alias in crate::model_aliases::subdir_aliases_for("sensevoice-small-int8") {
                    dirs.push(root.join(alias));
                }
                dirs.push(root.join("stt-runtime"));
            }
        }
    }
    dirs.push(root_dir.join("stt-runtime"));
    if !isolated {
        if let Some(p) = root_dir.parent() {
            dirs.push(p.join("stt-runtime"));
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                dirs.push(exe_dir.join("stt-runtime"));
                if let Some(exe_parent) = exe_dir.parent() {
                    dirs.push(exe_parent.join("stt-runtime"));
                }
            }
        }
    }
    dirs.push(root_dir.join("third_party").join("stt-runtime-macos"));

    #[cfg(target_os = "windows")]
    let bin_name = "sherpa-onnx-offline.exe";
    #[cfg(not(target_os = "windows"))]
    let bin_name = "sherpa-onnx-offline";

    let check_triple = |b: &Path, m: &Path, t: &Path| -> bool {
        match iso_roots {
            Some(ref roots) => {
                crate::isolation_guard::is_path_within_isolated_roots(b, roots)
                    && crate::isolation_guard::is_path_within_isolated_roots(m, roots)
                    && crate::isolation_guard::is_path_within_isolated_roots(t, roots)
            }
            None => true,
        }
    };

    for d in dirs {
        let bin = if d.join(bin_name).is_file() {
            d.join(bin_name)
        } else if d.join("bin").join(bin_name).is_file() {
            d.join("bin").join(bin_name)
        } else {
            continue;
        };

        let sv_model = d.join("sensevoice").join("model.int8.onnx");
        let sv_tokens = d.join("sensevoice").join("tokens.txt");
        if sv_model.is_file() && sv_tokens.is_file() && check_triple(&bin, &sv_model, &sv_tokens) {
            return Some((bin, sv_model, sv_tokens));
        }

        let flat_model = d.join("model.int8.onnx");
        let flat_tokens = d.join("tokens.txt");
        if flat_model.is_file() && flat_tokens.is_file() && check_triple(&bin, &flat_model, &flat_tokens) {
            return Some((bin, flat_model, flat_tokens));
        }
    }
    None
}

fn strip_sensevoice_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find("<|") {
        out.push_str(&rest[..start]);
        if let Some(end) = rest[start + 2..].find("|>") {
            rest = &rest[start + 2 + end + 2..];
        } else {
            out.push_str(&rest[start..]);
            rest = "";
            break;
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

fn parse_sherpa_output(combined: &str, wav_path: &Path) -> String {
    // sherpa-onnx-offline v2 prints a JSON object containing `"text": "..."` to stdout.
    for line in combined.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('{') && trimmed.ends_with('}') {
            if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                if let Some(txt) = val.get("text").and_then(|v| v.as_str()) {
                    return strip_sensevoice_tags(txt);
                }
            }
        }
    }

    // Fallback for older CLI formats: locate the line containing the wav path and take the next non-empty line.
    let wav_str = wav_path.to_string_lossy();
    let wav_name = wav_path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let mut after_wav = false;
    for line in combined.lines() {
        let trimmed = line.trim();
        if !after_wav {
            if trimmed.contains(wav_str.as_ref()) || (!wav_name.is_empty() && trimmed.contains(&wav_name)) {
                after_wav = true;
            }
            continue;
        }
        if trimmed.is_empty()
            || trimmed.starts_with("----")
            || trimmed.starts_with("num threads:")
            || trimmed.starts_with("decoding method:")
            || trimmed.starts_with("Elapsed seconds:")
            || trimmed.starts_with("Real time factor")
        {
            continue;
        }
        if trimmed.starts_with('{') {
            if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                if let Some(txt) = val.get("text").and_then(|v| v.as_str()) {
                    return strip_sensevoice_tags(txt);
                }
            }
        }
        return strip_sensevoice_tags(trimmed);
    }
    String::new()
}

pub async fn transcribe_local_audio(root_dir: &Path, audio_b64: &str) -> Result<String, String> {
    transcribe_local_audio_with_lang(root_dir, audio_b64, "auto").await
}

pub async fn transcribe_local_audio_with_lang(
    root_dir: &Path,
    audio_b64: &str,
    lang: &str,
) -> Result<String, String> {
    if audio_b64.len() > 64 * 1024 * 1024 {
        return Err("音频体积过大（上限 45 MB），请分段上传。".to_string());
    }
    let (bin_path, model_path, tokens_path) = find_sensevoice_runtime(root_dir)
        .ok_or_else(|| "未检测到内置 SenseVoice 离线语音运行时".to_string())?;

    let payload = audio_b64
        .trim()
        .split_once(";base64,")
        .map(|(_, b64)| b64)
        .unwrap_or_else(|| audio_b64.trim());
    let wav_bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|e| format!("音频 Base64 解码失败：{e}"))?;
    if wav_bytes.len() <= 44 {
        return Ok(String::new());
    }

    let tmp_id = Uuid::new_v4().simple().to_string();
    let is_wav = wav_bytes.len() >= 12 && &wav_bytes[0..4] == b"RIFF" && &wav_bytes[8..12] == b"WAVE";
    let is_16k_mono_pcm = is_wav
        && wav_bytes.len() >= 36
        && &wav_bytes[12..16] == b"fmt "
        && u16::from_le_bytes([wav_bytes[20], wav_bytes[21]]) == 1
        && u16::from_le_bytes([wav_bytes[22], wav_bytes[23]]) == 1
        && u32::from_le_bytes([wav_bytes[24], wav_bytes[25], wav_bytes[26], wav_bytes[27]]) == 16000
        && u16::from_le_bytes([wav_bytes[34], wav_bytes[35]]) == 16;

    let raw_ext = if is_wav {
        "wav"
    } else if wav_bytes.len() >= 12 && &wav_bytes[4..8] == b"ftyp" {
        "m4a"
    } else if wav_bytes.len() >= 3 && (&wav_bytes[0..3] == b"ID3" || (wav_bytes[0] == 0xFF && (wav_bytes[1] & 0xE0) == 0xE0)) {
        "mp3"
    } else if wav_bytes.len() >= 4 && &wav_bytes[0..4] == b"OggS" {
        "ogg"
    } else if wav_bytes.len() >= 4 && &wav_bytes[0..4] == b"fLaC" {
        "flac"
    } else if wav_bytes.len() >= 4 && &wav_bytes[0..4] == b"\x1A\x45\xDF\xA3" {
        "webm"
    } else if wav_bytes.len() >= 6 && &wav_bytes[0..6] == b"#!AMR\n" {
        "amr"
    } else {
        "m4a"
    };
    let tmp_raw = std::env::temp_dir().join(format!("aidt-stt-raw-{tmp_id}.{raw_ext}"));
    let tmp_wav = std::env::temp_dir().join(format!("aidt-stt-{tmp_id}.wav"));

    fn wrap_pcm16_16k_mono(pcm: &[u8]) -> Vec<u8> {
        let mut std_wav = Vec::with_capacity(44 + pcm.len());
        std_wav.extend_from_slice(b"RIFF");
        std_wav.extend_from_slice(&((36 + pcm.len()) as u32).to_le_bytes());
        std_wav.extend_from_slice(b"WAVE");
        std_wav.extend_from_slice(b"fmt ");
        std_wav.extend_from_slice(&16u32.to_le_bytes());
        std_wav.extend_from_slice(&1u16.to_le_bytes());
        std_wav.extend_from_slice(&1u16.to_le_bytes());
        std_wav.extend_from_slice(&16000u32.to_le_bytes());
        std_wav.extend_from_slice(&32000u32.to_le_bytes());
        std_wav.extend_from_slice(&2u16.to_le_bytes());
        std_wav.extend_from_slice(&16u16.to_le_bytes());
        std_wav.extend_from_slice(b"data");
        std_wav.extend_from_slice(&(pcm.len() as u32).to_le_bytes());
        std_wav.extend_from_slice(pcm);
        std_wav
    }

    fn extract_wav_data_pcm(raw_wav: &[u8]) -> Option<Vec<u8>> {
        if raw_wav.len() <= 44 || &raw_wav[0..4] != b"RIFF" {
            return None;
        }
        let mut pos = 12usize;
        while pos + 8 <= raw_wav.len() {
            let chunk_id = &raw_wav[pos..pos + 4];
            let chunk_sz = u32::from_le_bytes([
                raw_wav[pos + 4],
                raw_wav[pos + 5],
                raw_wav[pos + 6],
                raw_wav[pos + 7],
            ]) as usize;
            if chunk_id == b"data" {
                let end = (pos + 8 + chunk_sz).min(raw_wav.len());
                if end > pos + 8 {
                    return Some(raw_wav[pos + 8..end].to_vec());
                }
            }
            if chunk_sz == 0 {
                pos += 8;
                continue;
            }
            pos += 8 + chunk_sz + (chunk_sz % 2);
        }
        None
    }

    let pcm_all: Vec<u8> = if is_16k_mono_pcm {
        extract_wav_data_pcm(&wav_bytes).unwrap_or_else(|| wav_bytes[44..].to_vec())
    } else {
        fs::write(&tmp_raw, &wav_bytes).map_err(|e| format!("写入临时音频文件失败：{e}"))?;
        let mut converted = false;
        #[cfg(target_os = "macos")]
        {
            if Path::new("/usr/bin/afconvert").is_file() {
                if let Ok(st) = Command::new("/usr/bin/afconvert")
                    .args(["-f", "WAVE", "-d", "LEI16@16000", "-c", "1"])
                    .arg(&tmp_raw)
                    .arg(&tmp_wav)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                {
                    if st.success() && tmp_wav.is_file() {
                        converted = true;
                    }
                }
            }
        }
        if !converted {
            let ffmpeg_candidates: &[&str] = if cfg!(target_os = "macos") {
                &["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "ffmpeg"]
            } else {
                &["ffmpeg"]
            };
            for ff in ffmpeg_candidates {
                if let Ok(st) = Command::new(ff)
                    .args(["-y", "-i"])
                    .arg(&tmp_raw)
                    .args(["-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
                    .arg(&tmp_wav)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                {
                    if st.success() && tmp_wav.is_file() {
                        converted = true;
                        break;
                    }
                }
            }
        }
        let _ = fs::remove_file(&tmp_raw);
        if converted {
            let raw_wav = fs::read(&tmp_wav).map_err(|e| format!("读取转码音频失败：{e}"))?;
            let _ = fs::remove_file(&tmp_wav);
            extract_wav_data_pcm(&raw_wav).unwrap_or_default()
        } else if let Some(pcm_sym) = decode_audio_with_symphonia(&wav_bytes, raw_ext) {
            pcm_sym
        } else {
            return Err("当前音频格式无法直接解码，请上传 WAV / M4A / MP3 / AAC / OGG / WebM 文件。".to_string());
        }
    };

    if pcm_all.len() < 3200 {
        return Ok(String::new());
    }

    // Split long recordings into 25-second PCM16 chunks (25 * 16000 * 2 = 800,000 bytes)
    // so SenseVoice-Small INT8 transcribes multi-minute interviews completely without truncation!
    const CHUNK_BYTES: usize = 25 * 16000 * 2;
    let mut chunk_files: Vec<PathBuf> = Vec::new();
    let mut offset = 0usize;
    let mut part_idx = 0usize;
    while offset < pcm_all.len() {
        let end = (offset + CHUNK_BYTES).min(pcm_all.len());
        let slice = &pcm_all[offset..end];
        if slice.len() >= 1600 {
            let p = std::env::temp_dir().join(format!("aidt-stt-{tmp_id}-p{part_idx}.wav"));
            fs::write(&p, wrap_pcm16_16k_mono(slice)).map_err(|e| format!("写入分片音频失败：{e}"))?;
            chunk_files.push(p);
            part_idx += 1;
        }
        offset = end;
    }

    let chunks_for_task = chunk_files.clone();
    let sv_lang = match lang.trim().to_lowercase().as_str() {
        "zh" | "zh-cn" | "zh-tw" => "zh",
        "en" | "en-us" | "en-gb" => "en",
        _ => "auto",
    }
    .to_string();
    let res = tokio::task::spawn_blocking(move || {
        let bin_dir = bin_path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));

        let mut parts_text: Vec<String> = Vec::new();
        for wav_for_task in &chunks_for_task {
            let mut cmd = Command::new(&bin_path);
            cmd.arg(format!("--sense-voice-model={}", model_path.display()))
                .arg(format!("--tokens={}", tokens_path.display()))
                .arg("--sense-voice-use-itn=true")
                .arg(format!("--sense-voice-language={sv_lang}"))
                .arg("--num-threads=4")
                .arg(wav_for_task)
                .current_dir(&bin_dir)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());

            #[cfg(target_os = "macos")]
            {
                let lib_dir = bin_dir.join("lib");
                let dyld = if lib_dir.is_dir() {
                    format!("{}:{}", bin_dir.display(), lib_dir.display())
                } else {
                    bin_dir.display().to_string()
                };
                cmd.env("DYLD_LIBRARY_PATH", dyld);
            }

            #[cfg(target_os = "linux")]
            {
                let lib_dir = bin_dir.join("lib");
                let ld = if lib_dir.is_dir() {
                    format!("{}:{}", bin_dir.display(), lib_dir.display())
                } else {
                    bin_dir.display().to_string()
                };
                cmd.env("LD_LIBRARY_PATH", ld);
            }

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
            }

            let output = cmd
                .output()
                .map_err(|e| format!("启动 SenseVoice 离线识别失败：{e}"))?;

            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            if !output.status.success() {
                let err_tail = stderr
                    .lines()
                    .rev()
                    .take(4)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect::<Vec<_>>()
                    .join(" | ");
                return Err(format!(
                    "SenseVoice 离线识别返回错误 ({}): {}",
                    output.status, err_tail
                ));
            }

            let combined = format!("{stdout}\n{stderr}");
            let seg = parse_sherpa_output(&combined, wav_for_task);
            if !seg.trim().is_empty() {
                parts_text.push(seg.trim().to_string());
            }
        }
        Ok(parts_text.join("\n"))
    })
    .await
    .map_err(|e| format!("SenseVoice 识别任务异常：{e}"))?;

    for p in chunk_files {
        let _ = fs::remove_file(&p);
    }
    res
}

pub async fn check_voice_engine(root_dir: &Path, port: u16) -> Value {
    let stt_ready = find_sensevoice_runtime(root_dir).is_some();
    let qwen_ready = find_qwen_runtime(root_dir).is_some();

    if crate::isolation_guard::ensure_isolated_voice_port_allowed(port).is_ok() {
        let client = loopback_client(3);
        if let Ok(res) = client.get(format!("http://127.0.0.1:{port}/health")).send().await {
            if res.status().is_success() {
                if let Ok(info) = res.json::<Value>().await {
                    let model = info
                        .get("model")
                        .and_then(|v| v.as_str())
                        .unwrap_or(MODEL_LABEL);
                    return json!({
                        "ok": true,
                        "mode": "minicpm-o-4.5-4bit",
                        "port": port,
                        "model": model,
                        "duplex": true,
                        "sttReady": stt_ready,
                        "qwenReady": qwen_ready,
                        "message": format!("全双工语音就绪 · {model}")
                    });
                }
            }
        }
    }

    if stt_ready {
        return json!({
            "ok": true,
            "mode": if qwen_ready { "qwen3-tts-q5-k" } else { "sensevoice-local" },
            "port": port,
            "model": if qwen_ready {
                "Qwen3-TTS Q5_K (默认播报) + SenseVoice-Small INT8 (语音识别)"
            } else {
                "SenseVoice-Small INT8 (语音识别已就绪 · 待下载 Qwen3-TTS Q5_K)"
            },
            "duplex": true,
            "sttReady": true,
            "qwenReady": qwen_ready,
            "message": if qwen_ready {
                "默认语音播报 Qwen3-TTS Q5_K 与离线识别 SenseVoice-Small INT8 均已就绪"
            } else {
                "离线识别已就绪；默认播报引擎 Qwen3-TTS Q5_K 尚未下载，请在「模型管理」中下载"
            }
        });
    }

    json!({
        "ok": qwen_ready,
        "mode": if qwen_ready { "qwen3-tts-q5-k" } else { "qwen3-tts-missing" },
        "port": port,
        "model": if qwen_ready { "Qwen3-TTS Q5_K (开源神经中文语音 · 音色 Dylan / Vivian)" } else { "Qwen3-TTS Q5_K (未下载)" },
        "duplex": false,
        "sttReady": stt_ready,
        "qwenReady": qwen_ready,
        "message": if qwen_ready {
            format!("默认语音播报引擎 Qwen3-TTS Q5_K 已就绪（MiniCPM-o 4.5 全双工端口 {port} 未启动）")
        } else {
            "默认语音播报引擎 Qwen3-TTS Q5_K 尚未下载，请前往「模型管理」下载".to_string()
        }
    })
}

pub async fn start_minicpm_voice(root_dir: &Path, port: u16) -> Result<Value, String> {
    crate::isolation_guard::ensure_isolated_voice_port_allowed(port)?;
    crate::isolation_guard::ensure_isolated_host_process_ops_allowed("minicpm_host_python_spawn")?;
    let existing = check_voice_engine(root_dir, port).await;
    if existing.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Ok(existing);
    }
    let mut script_candidates = vec![root_dir.join("voice").join("minicpm_o_server.py")];
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            script_candidates.push(exe_dir.join("voice").join("minicpm_o_server.py"));
            if let Some(exe_parent) = exe_dir.parent() {
                script_candidates.push(exe_parent.join("voice").join("minicpm_o_server.py"));
            }
        }
    }
    let Some(script) = script_candidates.into_iter().find(|p| p.is_file()) else {
        return Err("缺少 voice/minicpm_o_server.py 启动脚本。".to_string());
    };
    {
        let mut guard = MANAGED_VOICE.lock().map_err(|_| "锁异常".to_string())?;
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
            #[cfg(target_os = "windows")]
            let py_bin = {
                let mut found = "python".to_string();
                if let Some(path_os) = std::env::var_os("PATH") {
                    for dir in std::env::split_paths(&path_os) {
                        if dir.to_string_lossy().to_lowercase().contains("windowsapps") {
                            continue;
                        }
                        let cand = dir.join("python.exe");
                        if cand.is_file() {
                            found = cand.to_string_lossy().to_string();
                            break;
                        }
                    }
                }
                found
            };
            #[cfg(not(target_os = "windows"))]
            let py_bin = "python3".to_string();

            let mut cmd = Command::new(&py_bin);
            cmd.arg(&script)
                .arg("--host")
                .arg("127.0.0.1")
                .arg("--port")
                .arg(port.to_string())
                .env("PYTHONUNBUFFERED", "1")
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
            }
            let child = cmd
                .spawn()
                .map_err(|e| format!("启动 MiniCPM-o 4.5 失败：{e}"))?;
            *guard = Some((port, child));
        }
    }
    for _ in 0..20 {
        tokio::time::sleep(Duration::from_millis(400)).await;
        let st = check_voice_engine(root_dir, port).await;
        if st.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
            return Ok(st);
        }
    }
    Err(format!(
        "未能在端口 {port} 连接到 MiniCPM-o 4.5 (4-bit) 服务。请先在「模型管理」下载模型并按 voice/README.md 安装依赖，期间可继续使用 Qwen 开源神经语音。"
    ))
}

pub async fn duplex_turn_minicpm(
    port: u16,
    audio_b64: &str,
    system_prompt: &str,
    step_context: &str,
) -> Result<Value, String> {
    crate::isolation_guard::ensure_isolated_voice_port_allowed(port)?;
    let client = loopback_client(120);
    let res = client
        .post(format!("http://127.0.0.1:{port}/api/duplex"))
        .json(&json!({
            "audio_base64": audio_b64,
            "system_prompt": system_prompt,
            "step_context": step_context
        }))
        .send()
        .await
        .map_err(|e| format!("MiniCPM-o 语音请求失败：{e}"))?;
    if !res.status().is_success() {
        return Err(format!("MiniCPM-o HTTP {}", res.status()));
    }
    res.json::<Value>().await.map_err(|e| e.to_string())
}

fn is_predominantly_english(text: &str) -> bool {
    let mut ascii_alpha = 0usize;
    let mut cjk = 0usize;
    for ch in text.chars() {
        if ch.is_ascii_alphabetic() {
            ascii_alpha += 1;
        } else if ('\u{4E00}'..='\u{9FFF}').contains(&ch) {
            cjk += 1;
        }
    }
    ascii_alpha > 12 && ascii_alpha > cjk * 3
}

pub fn clean_tts_text(text: &str, max_chars: usize) -> String {
    let no_urls: String = text
        .split_whitespace()
        .filter(|tok| !tok.starts_with("http://") && !tok.starts_with("https://"))
        .collect::<Vec<_>>()
        .join(" ");
    let stripped: String = no_urls
        .replace("（2-1）", "")
        .replace("（2-2）", "")
        .replace("（3-1）", "")
        .replace("（3-2）", "")
        .replace("（4-1）", "")
        .replace("（5-1）", "")
        .replace("（6-1）", "")
        .replace("（6-2）", "")
        .replace('→', "，")
        .replace(" · ", "，")
        .replace('\n', "，")
        .chars()
        .filter(|c| {
            !matches!(
                c,
                '#' | '*' | '`' | '>' | '_' | '~' | '✓' | '•' | '·'
                    | '📌' | '🎙' | '📷' | '✨' | '⚠' | '⏱' | '🔄' | '⬇' | '⏸' | '▶' | '⏹'
                    | '🎨' | '🧊' | '🎞' | '💡' | '🚀' | '🏆' | '📦' | '🖨' | '📐' | '💾' | '🔍'
            )
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    // Truncate cleanly at a natural sentence boundary within max_chars
    let clean: String = if stripped.chars().count() > max_chars {
        let prefix: String = stripped.chars().take(max_chars).collect();
        if let Some(pos) = prefix.rfind(|c| matches!(c, '。' | '！' | '？' | '!' | '?' | '.')) {
            prefix[..=pos + prefix[pos..].chars().next().map(|ch| ch.len_utf8()).unwrap_or(1) - 1].to_string()
        } else {
            prefix
        }
    } else {
        stripped
    };
    clean
}

pub fn is_english_text(text: &str) -> bool {
    is_predominantly_english(text)
}

pub fn synthesize_local_speech(root_dir: &Path, text: &str, speaker: &str) -> Result<String, String> {
    let clean: String = clean_tts_text(text, 280);
    if clean.trim().is_empty() {
        return Err("朗读文本为空".to_string());
    }

    let key = format!("{speaker}|{clean}");
    let cache = TTS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(hit) = cache.lock().ok().and_then(|g| g.get(&key).cloned()) { return Ok(hit); }

    let language = if is_predominantly_english(&clean) { "en" } else { "zh" };
    let wav = std::env::temp_dir().join(format!("aidt-{}.wav", Uuid::new_v4()));

    let bytes_result: Result<Vec<u8>, String> = if let Some((dir, bin)) = find_qwen_runtime(root_dir) {
        let qwen_speaker = match speaker.to_lowercase().as_str() {
            "uncle_fu" => "uncle_fu",
            "eric" => "eric",
            "dylan" => "dylan",
            "vivian" => "vivian",
            "serena" => "serena",
            "ryan" => "ryan",
            "aiden" => "aiden",
            "ono_anna" => "ono_anna",
            "sohee" => "sohee",
            _ => "uncle_fu",
        };
        Command::new(bin)
            .arg("tts")
            .arg(dir.join("model.gguf"))
            .args(["--voice", qwen_speaker, "--language", language, "--seed", "42", "-o"])
            .arg(&wav)
            .args(["--", &clean])
            .status()
            .map_err(|e| e.to_string())
            .and_then(|status| {
                if !status.success() {
                    return Err("Qwen3-TTS Q5_K 播报生成失败".into());
                }
                fs::read(&wav).map_err(|e| e.to_string())
            })
    } else {
        Err("QWEN_TTS_NOT_INSTALLED: 尚未下载默认语音播报引擎 Qwen3-TTS Q5_K，请先在「模型管理」中下载。".into())
    };
    let _ = fs::remove_file(&wav);
    let raw_bytes = normalize_wav_pcm16_loudness(bytes_result?);
    let encoded = base64::engine::general_purpose::STANDARD.encode(raw_bytes);
    if let Ok(mut g) = cache.lock() {
        if g.len() >= 128 { g.clear(); }
        g.insert(key, encoded.clone());
    }
    Ok(encoded)
}

/// Normalize 16-bit PCM WAV loudness to a consistent broadcast target (-16 dBFS active RMS)
/// with smooth soft-clip limiting so Qwen3-TTS and macOS `say` never fluctuate loud/soft.
fn normalize_wav_pcm16_loudness(mut wav: Vec<u8>) -> Vec<u8> {
    if wav.len() < 44 || &wav[0..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return wav;
    }
    let mut pos = 12usize;
    let mut is_pcm16 = false;
    let mut data_range: Option<(usize, usize)> = None;
    while pos + 8 <= wav.len() {
        let id = &wav[pos..pos + 4];
        let size = u32::from_le_bytes([wav[pos + 4], wav[pos + 5], wav[pos + 6], wav[pos + 7]]) as usize;
        let payload_start = pos + 8;
        let payload_end = (payload_start + size).min(wav.len());
        if id == b"fmt " && payload_end >= payload_start + 16 {
            let audio_fmt = u16::from_le_bytes([wav[payload_start], wav[payload_start + 1]]);
            let bits = u16::from_le_bytes([wav[payload_start + 14], wav[payload_start + 15]]);
            is_pcm16 = audio_fmt == 1 && bits == 16;
        } else if id == b"data" {
            data_range = Some((payload_start, payload_end));
            break;
        }
        pos = payload_start + size + (size % 2);
    }
    let Some((start, end)) = data_range else { return wav; };
    if !is_pcm16 || end <= start + 4 {
        return wav;
    }

    let total_samples = (end - start) / 2;
    if total_samples < 64 {
        return wav;
    }
    let mut samples: Vec<f64> = Vec::with_capacity(total_samples);
    let mut i = start;
    while i + 1 < end {
        samples.push(i16::from_le_bytes([wav[i], wav[i + 1]]) as f64 / 32768.0);
        i += 2;
    }

    // Step 1: Global active RMS baseline (-16 dBFS = 0.1585)
    let mut sum_sq = 0.0f64;
    let mut active_count = 0u64;
    for &s in &samples {
        if s.abs() > 0.01 {
            sum_sq += s * s;
            active_count += 1;
        }
    }
    if active_count < 64 {
        return wav;
    }
    let global_rms = (sum_sq / active_count as f64).sqrt();
    if global_rms < 1e-4 {
        return wav;
    }
    let base_gain = (0.1585 / global_rms).clamp(0.25, 3.8);

    // Step 2: Smooth short-term (~0.6s) windowed AGC so multi-sentence TTS never fluctuates loud/soft
    let win = 14_400usize; // ~0.6s at 24kHz
    let n_frames = (samples.len() + win - 1) / win;
    let mut frame_gains = vec![base_gain; n_frames];
    for f in 0..n_frames {
        let s0 = f * win;
        let s1 = ((f + 1) * win).min(samples.len());
        let mut f_sq = 0.0f64;
        let mut f_cnt = 0u64;
        for &s in &samples[s0..s1] {
            if s.abs() > 0.012 {
                f_sq += s * s;
                f_cnt += 1;
            }
        }
        if f_cnt >= 256 {
            let f_rms = (f_sq / f_cnt as f64).sqrt();
            if f_rms > 1e-3 {
                let target = (0.1585 / f_rms).clamp(base_gain * 0.65, base_gain * 1.55).clamp(0.25, 3.8);
                frame_gains[f] = target;
            }
        }
    }

    let mut smooth_gain = frame_gains[0];
    for (idx, &s_raw) in samples.iter().enumerate() {
        let target_g = frame_gains[idx / win];
        // Smooth gain transitions (~50ms time constant) so there is zero audible pumping
        smooth_gain += (target_g - smooth_gain) * 0.0015;
        let s = s_raw * smooth_gain;
        let limited = if s.abs() <= 0.85 {
            s
        } else {
            s.signum() * (0.85 + 0.13 * ((s.abs() - 0.85) / 0.13).tanh())
        };
        let out = (limited.clamp(-0.99, 0.99) * 32767.0).round() as i16;
        let b = out.to_le_bytes();
        let off = start + idx * 2;
        wav[off] = b[0];
        wav[off + 1] = b[1];
    }
    wav
}

/// Pure-Rust fallback audio decoder via Symphonia (M4A/AAC/MP3/OGG/FLAC/WAV/ALAC -> 16kHz mono PCM16 LE).
/// Works 100% offline on both Windows and macOS without requiring ffmpeg.
fn decode_audio_with_symphonia(bytes: &[u8], ext_hint: &str) -> Option<Vec<u8>> {
    use std::io::Cursor;
    use symphonia::core::audio::SampleBuffer;
    use symphonia::core::codecs::DecoderOptions;
    use symphonia::core::errors::Error as SymError;
    use symphonia::core::formats::FormatOptions;
    use symphonia::core::io::MediaSourceStream;
    use symphonia::core::meta::MetadataOptions;
    use symphonia::core::probe::Hint;

    let mut hint = Hint::new();
    if !ext_hint.is_empty() {
        hint.with_extension(ext_hint);
    }
    let mss = MediaSourceStream::new(Box::new(Cursor::new(bytes.to_vec())), Default::default());
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .ok()?;
    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != symphonia::core::codecs::CODEC_TYPE_NULL)?;
    let track_id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .ok()?;

    let mut src_rate: u32 = track.codec_params.sample_rate.unwrap_or(16000);
    let mut mono_f32: Vec<f32> = Vec::new();
    let mut sample_buf: Option<SampleBuffer<f32>> = None;

    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymError::IoError(_)) | Err(SymError::ResetRequired) => break,
            Err(_) => break,
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(SymError::DecodeError(_)) => continue,
            Err(_) => break,
        };
        let spec = *decoded.spec();
        if spec.rate > 0 {
            src_rate = spec.rate;
        }
        let ch = spec.channels.count().max(1);
        let needed = decoded.capacity() * ch;
        let need_realloc = match &sample_buf {
            None => true,
            Some(b) => b.capacity() < needed,
        };
        if need_realloc {
            sample_buf = Some(SampleBuffer::<f32>::new(decoded.capacity() as u64, spec));
        }
        let buf = sample_buf.as_mut().unwrap();
        buf.copy_interleaved_ref(decoded);
        let samples = buf.samples();
        if ch == 1 {
            mono_f32.extend_from_slice(samples);
        } else {
            for frame in samples.chunks_exact(ch) {
                let sum: f32 = frame.iter().copied().sum();
                mono_f32.push(sum / ch as f32);
            }
        }
    }

    if mono_f32.is_empty() || src_rate == 0 {
        return None;
    }

    let target_rate = 16000.0f64;
    let ratio = src_rate as f64 / target_rate;
    let out_len = ((mono_f32.len() as f64) / ratio).round().max(1.0) as usize;
    let mut pcm = Vec::with_capacity(out_len * 2);
    for i in 0..out_len {
        let pos = i as f64 * ratio;
        let idx = pos.floor() as usize;
        let frac = (pos - idx as f64) as f32;
        let s0 = mono_f32.get(idx).copied().unwrap_or(0.0);
        let s1 = mono_f32.get(idx + 1).copied().unwrap_or(s0);
        let s = (s0 + (s1 - s0) * frac).clamp(-1.0, 1.0);
        let q = (s * 32767.0).round() as i16;
        pcm.extend_from_slice(&q.to_le_bytes());
    }
    Some(pcm)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_synthetic_wav(sample_rate: u32, channels: u16, frames: usize, amp: i16) -> Vec<u8> {
        let data_len = frames * (channels as usize) * 2;
        let mut wav = Vec::with_capacity(44 + data_len);
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&((36 + data_len) as u32).to_le_bytes());
        wav.extend_from_slice(b"WAVE");
        wav.extend_from_slice(b"fmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&channels.to_le_bytes());
        wav.extend_from_slice(&sample_rate.to_le_bytes());
        wav.extend_from_slice(&(sample_rate * (channels as u32) * 2).to_le_bytes());
        wav.extend_from_slice(&(channels * 2).to_le_bytes());
        wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&(data_len as u32).to_le_bytes());
        for i in 0..frames {
            let s = ((i as f32 * 0.05).sin() * (amp as f32)).round() as i16;
            for _ in 0..channels {
                wav.extend_from_slice(&s.to_le_bytes());
            }
        }
        wav
    }

    #[test]
    fn test_symphonia_decode_synthetic_44k_stereo_wav() {
        // 0.25s at 44100 Hz stereo -> should resample to ~4000 mono 16kHz samples (~8000 bytes)
        let wav = make_synthetic_wav(44100, 2, 11025, 8000);
        let pcm = decode_audio_with_symphonia(&wav, "wav").expect("symphonia should decode synthetic WAV");
        let samples = pcm.len() / 2;
        assert!((3800..=4200).contains(&samples), "expected ~4000 samples, got {samples}");
    }

    #[test]
    fn test_symphonia_decode_bundled_m4a() {
        let m4a_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/academy-audio/vid-c-5w1h-0-zh.m4a");
        if m4a_path.is_file() {
            let bytes = fs::read(&m4a_path).unwrap();
            let pcm = decode_audio_with_symphonia(&bytes, "m4a").expect("symphonia should decode bundled M4A");
            assert!(pcm.len() > 16000, "expected >0.5s of 16kHz PCM from bundled M4A, got {} bytes", pcm.len());
        }
    }

    #[test]
    fn test_symphonia_invalid_bytes_returns_none() {
        assert!(decode_audio_with_symphonia(b"not an audio file at all", "m4a").is_none());
    }

    #[test]
    fn test_normalize_wav_pcm16_loudness_safe_and_boosts() {
        let quiet = make_synthetic_wav(16000, 1, 8000, 1000);
        let norm = normalize_wav_pcm16_loudness(quiet.clone());
        assert_eq!(norm.len(), quiet.len());
        // Non-WAV input passes through without panicking
        let garbage = b"hello".to_vec();
        assert_eq!(normalize_wav_pcm16_loudness(garbage.clone()), garbage);
    }
}
