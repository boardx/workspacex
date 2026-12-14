//! Real Offline Voice STT (SenseVoice-Small INT8 via sherpa-onnx-offline)
//! and TTS (Qwen3-TTS Q5_K via speech.cpp) ported from `crates/aidt-engine/src/voice.rs`.
//!
//! Hard R3 constraint: WorkSpaceX NEVER writes to or mutates `~/.aidt/` or AIDT bundles;
//! any AIDT paths in search order are strictly READ-ONLY fallbacks.

use base64::Engine;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use uuid::Uuid;

static TTS_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

pub const STT_ENGINE_ID: &str = "sensevoice-small-int8";
pub const TTS_ENGINE_ID: &str = "qwen3-tts-q5-k";
pub const CHUNK_DURATION_SECS: usize = 25;
pub const CHUNK_PCM16_16K_BYTES: usize = CHUNK_DURATION_SECS * 16_000 * 2; // 800,000 bytes

#[derive(Debug, Clone)]
pub struct VoiceError {
    pub code: &'static str,
    pub message: String,
    pub is_unavailable: bool,
}

impl VoiceError {
    pub fn unavailable(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            is_unavailable: true,
        }
    }

    pub fn bad_input(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            is_unavailable: false,
        }
    }

    pub fn execution(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            is_unavailable: false,
        }
    }
}

fn non_empty_env_path(var: &str) -> Option<PathBuf> {
    std::env::var(var)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

fn home_dir() -> Option<PathBuf> {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

pub fn find_qwen_runtime(root_dir: &Path, models_dir: &Path) -> Option<(PathBuf, PathBuf)> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(env_dir) = non_empty_env_path("WORKSPACEX_SPEECH_RUNTIME") {
        dirs.push(env_dir);
    }
    dirs.push(models_dir.join(TTS_ENGINE_ID));
    dirs.push(root_dir.join("models").join(TTS_ENGINE_ID));
    dirs.push(root_dir.join("data").join("models").join(TTS_ENGINE_ID));

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            dirs.push(exe_dir.join(TTS_ENGINE_ID));
            if let Some(parent) = exe_dir.parent() {
                dirs.push(parent.join("Resources").join(TTS_ENGINE_ID));
                dirs.push(parent.join("Resources").join("models").join(TTS_ENGINE_ID));
            }
        }
    }

    // Read-only fallback to AIDT paths if installed on user's machine (never mutated)
    if let Some(env_dir) = non_empty_env_path("AIDT_SPEECH_RUNTIME") {
        dirs.push(env_dir);
    }
    if let Some(aidt_models) = non_empty_env_path("AIDT_MODELS_DIR") {
        dirs.push(aidt_models.join(TTS_ENGINE_ID));
    }
    if let Some(home) = home_dir() {
        dirs.push(home.join(".aidt").join("models").join(TTS_ENGINE_ID));
    }

    let bin_name = if cfg!(windows) { "speech.exe" } else { "speech" };
    for d in dirs {
        let bin = d.join(bin_name);
        let model = d.join("model.gguf");
        let model_ok = model.is_file()
            && fs::metadata(&model).map(|m| m.len()).unwrap_or(0) >= 100 * 1024 * 1024;
        if bin.is_file() && model_ok {
            return Some((d, bin));
        }
    }
    None
}

pub fn sherpa_binary_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "sherpa-onnx-offline.exe"
    } else {
        "sherpa-onnx-offline"
    }
}

pub fn find_sensevoice_binary_in_dir(dir: &Path) -> Option<PathBuf> {
    let bin_name = sherpa_binary_name();
    if dir.join(bin_name).is_file() {
        Some(dir.join(bin_name))
    } else if dir.join("bin").join(bin_name).is_file() {
        Some(dir.join("bin").join(bin_name))
    } else {
        None
    }
}

pub fn find_sensevoice_runtime(
    root_dir: &Path,
    models_dir: &Path,
) -> Option<(PathBuf, PathBuf, PathBuf)> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(env_dir) = non_empty_env_path("WORKSPACEX_STT_RUNTIME") {
        dirs.push(env_dir);
    }
    dirs.push(models_dir.join(STT_ENGINE_ID));
    dirs.push(root_dir.join("stt-runtime"));
    dirs.push(root_dir.join("models").join(STT_ENGINE_ID));

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            dirs.push(exe_dir.join("stt-runtime"));
            if let Some(parent) = exe_dir.parent() {
                dirs.push(parent.join("Resources").join("stt-runtime"));
                dirs.push(parent.join("stt-runtime"));
            }
        }
    }

    // Read-only fallback to AIDT paths if installed on user's machine (never mutated)
    if let Some(env_dir) = non_empty_env_path("AIDT_STT_RUNTIME") {
        dirs.push(env_dir);
    }
    if let Some(home) = home_dir() {
        dirs.push(home.join(".aidt").join("models").join(STT_ENGINE_ID));
        dirs.push(home.join(".aidt").join("stt-runtime"));
    }
    #[cfg(target_os = "macos")]
    {
        dirs.push(PathBuf::from("/Applications/AIDT.app/Contents/Resources/stt-runtime"));
    }

    let mut first_bin: Option<PathBuf> = None;
    let mut first_model: Option<(PathBuf, PathBuf)> = None;

    for d in &dirs {
        let bin_opt = find_sensevoice_binary_in_dir(d);

        let model_opt = {
            let sv_model = d.join("sensevoice").join("model.int8.onnx");
            let sv_tokens = d.join("sensevoice").join("tokens.txt");
            if sv_model.is_file() && sv_tokens.is_file() {
                Some((sv_model, sv_tokens))
            } else {
                let flat_model = d.join("model.int8.onnx");
                let flat_tokens = d.join("tokens.txt");
                if flat_model.is_file() && flat_tokens.is_file() {
                    Some((flat_model, flat_tokens))
                } else {
                    None
                }
            }
        };

        if let (Some(bin), Some((m, t))) = (&bin_opt, &model_opt) {
            return Some((bin.clone(), m.clone(), t.clone()));
        }
        if first_bin.is_none() {
            first_bin = bin_opt;
        }
        if first_model.is_none() {
            first_model = model_opt;
        }
    }

    // Also allow pairing a bundled `sherpa-onnx-offline` binary with a separately downloaded
    // `sensevoice-small-int8` model pack under `~/.workspacex/models/sensevoice-small-int8/`.
    if let (Some(bin), Some((m, t))) = (first_bin, first_model) {
        return Some((bin, m, t));
    }

    None
}

pub fn strip_sensevoice_tags(input: &str) -> String {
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

pub fn parse_sherpa_output(combined: &str, wav_path: &Path) -> String {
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
            if trimmed.contains(wav_str.as_ref())
                || (!wav_name.is_empty() && trimmed.contains(&wav_name))
            {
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

pub fn wrap_pcm16_16k_mono(pcm: &[u8]) -> Vec<u8> {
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

pub fn extract_wav_data_pcm(raw_wav: &[u8]) -> Option<Vec<u8>> {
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
            break;
        }
        pos += 8 + chunk_sz + (chunk_sz % 2);
    }
    None
}

pub fn split_pcm16_into_wav_chunks(pcm_all: &[u8], chunk_bytes: usize) -> Vec<Vec<u8>> {
    let mut chunks = Vec::new();
    let mut offset = 0usize;
    while offset < pcm_all.len() {
        let end = (offset + chunk_bytes).min(pcm_all.len());
        let slice = &pcm_all[offset..end];
        if slice.len() >= 1600 {
            chunks.push(wrap_pcm16_16k_mono(slice));
        }
        offset = end;
    }
    chunks
}

pub async fn transcribe_local_audio_with_lang(
    root_dir: &Path,
    models_dir: &Path,
    audio_b64: &str,
    lang: &str,
) -> Result<String, VoiceError> {
    if audio_b64.len() > 64 * 1024 * 1024 {
        return Err(VoiceError::bad_input(
            "AUDIO_TOO_LARGE",
            "音频体积过大（上限 45 MB），请分段上传。",
        ));
    }
    let (bin_path, model_path, tokens_path) =
        find_sensevoice_runtime(root_dir, models_dir).ok_or_else(|| {
            VoiceError::unavailable(
                "SENSEVOICE_NOT_INSTALLED",
                "未检测到 SenseVoice-Small INT8 离线语音运行时，请在「模型管理」下载 sensevoice-small-int8 或配置 WORKSPACEX_STT_RUNTIME。",
            )
        })?;

    let payload = audio_b64
        .trim()
        .split_once(";base64,")
        .map(|(_, b64)| b64)
        .unwrap_or_else(|| audio_b64.trim());
    let wav_bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|e| VoiceError::bad_input("INVALID_AUDIO_BASE64", format!("音频 Base64 解码失败：{e}")))?;
    if wav_bytes.len() <= 44 {
        return Ok(String::new());
    }

    let tmp_id = Uuid::new_v4().simple().to_string();
    let is_wav =
        wav_bytes.len() >= 12 && &wav_bytes[0..4] == b"RIFF" && &wav_bytes[8..12] == b"WAVE";
    let is_16k_mono_pcm = is_wav
        && wav_bytes.len() >= 36
        && u16::from_le_bytes([wav_bytes[20], wav_bytes[21]]) == 1
        && u16::from_le_bytes([wav_bytes[22], wav_bytes[23]]) == 1
        && u32::from_le_bytes([wav_bytes[24], wav_bytes[25], wav_bytes[26], wav_bytes[27]])
            == 16000;

    let raw_ext = if is_wav {
        "wav"
    } else if wav_bytes.len() >= 12 && &wav_bytes[4..8] == b"ftyp" {
        "m4a"
    } else if wav_bytes.len() >= 3
        && (&wav_bytes[0..3] == b"ID3" || (wav_bytes[0] == 0xFF && (wav_bytes[1] & 0xE0) == 0xE0))
    {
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
    let tmp_raw = std::env::temp_dir().join(format!("wsx-stt-raw-{tmp_id}.{raw_ext}"));
    let tmp_wav = std::env::temp_dir().join(format!("wsx-stt-{tmp_id}.wav"));

    let pcm_all: Vec<u8> = if is_16k_mono_pcm {
        extract_wav_data_pcm(&wav_bytes).unwrap_or_else(|| wav_bytes[44..].to_vec())
    } else {
        fs::write(&tmp_raw, &wav_bytes).map_err(|e| {
            VoiceError::execution("TEMP_WRITE_FAILED", format!("写入临时音频文件失败：{e}"))
        })?;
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
            if let Ok(st) = Command::new("ffmpeg")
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
                }
            }
        }
        let _ = fs::remove_file(&tmp_raw);
        if converted {
            let raw_wav = fs::read(&tmp_wav).map_err(|e| {
                VoiceError::execution("AUDIO_READ_FAILED", format!("读取转码音频失败：{e}"))
            })?;
            let _ = fs::remove_file(&tmp_wav);
            extract_wav_data_pcm(&raw_wav).unwrap_or_default()
        } else if is_wav {
            extract_wav_data_pcm(&wav_bytes).unwrap_or_else(|| wav_bytes[44..].to_vec())
        } else {
            return Err(VoiceError::bad_input(
                "AUDIO_FORMAT_UNSUPPORTED",
                "当前音频格式无法直接解码，请上传 WAV / M4A / MP3 / AAC / OGG / WebM 文件。",
            ));
        }
    };

    if pcm_all.len() < 3200 {
        return Ok(String::new());
    }

    let wav_chunks = split_pcm16_into_wav_chunks(&pcm_all, CHUNK_PCM16_16K_BYTES);
    let mut chunk_files: Vec<PathBuf> = Vec::with_capacity(wav_chunks.len());
    for (part_idx, chunk_bytes) in wav_chunks.into_iter().enumerate() {
        let p = std::env::temp_dir().join(format!("wsx-stt-{tmp_id}-p{part_idx}.wav"));
        fs::write(&p, chunk_bytes).map_err(|e| {
            VoiceError::execution("CHUNK_WRITE_FAILED", format!("写入分片音频失败：{e}"))
        })?;
        chunk_files.push(p);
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
                let mut paths = vec![bin_dir.display().to_string()];
                if bin_dir.join("lib").is_dir() {
                    paths.push(bin_dir.join("lib").display().to_string());
                }
                if let Some(parent_lib) = bin_dir.parent().map(|p| p.join("lib")) {
                    if parent_lib.is_dir() {
                        paths.push(parent_lib.display().to_string());
                    }
                }
                cmd.env("DYLD_LIBRARY_PATH", paths.join(":"));
            }

            #[cfg(target_os = "linux")]
            {
                let mut paths = vec![bin_dir.display().to_string()];
                if bin_dir.join("lib").is_dir() {
                    paths.push(bin_dir.join("lib").display().to_string());
                }
                if let Some(parent_lib) = bin_dir.parent().map(|p| p.join("lib")) {
                    if parent_lib.is_dir() {
                        paths.push(parent_lib.display().to_string());
                    }
                }
                cmd.env("LD_LIBRARY_PATH", paths.join(":"));
            }

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
            }

            let output = cmd.output().map_err(|e| {
                VoiceError::execution(
                    "SENSEVOICE_EXEC_FAILED",
                    format!("启动 SenseVoice 离线识别失败：{e}"),
                )
            })?;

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
                return Err(VoiceError::execution(
                    "SENSEVOICE_NONZERO_EXIT",
                    format!("SenseVoice 离线识别返回错误 ({}): {}", output.status, err_tail),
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
    .map_err(|e| {
        VoiceError::execution("SENSEVOICE_JOIN_ERROR", format!("SenseVoice 识别任务异常：{e}"))
    })?;

    for p in chunk_files {
        let _ = fs::remove_file(&p);
    }
    res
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
        .replace('→', "，")
        .replace(" · ", "，")
        .replace('\n', "，")
        .chars()
        .filter(|c| {
            !matches!(
                c,
                '#' | '*' | '`' | '>' | '_' | '~' | '✓' | '•' | '·'
            )
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    if stripped.chars().count() > max_chars {
        let prefix: String = stripped.chars().take(max_chars).collect();
        if let Some(pos) = prefix.rfind(|c| matches!(c, '。' | '！' | '？' | '!' | '?' | '.')) {
            let ch_len = prefix[pos..].chars().next().map(|ch| ch.len_utf8()).unwrap_or(1);
            prefix[..pos + ch_len].to_string()
        } else {
            prefix
        }
    } else {
        stripped
    }
}

pub fn synthesize_local_speech(
    root_dir: &Path,
    models_dir: &Path,
    text: &str,
    speaker: &str,
) -> Result<String, VoiceError> {
    let clean: String = clean_tts_text(text, 280);
    if clean.trim().is_empty() {
        return Err(VoiceError::bad_input("EMPTY_TEXT", "朗读文本为空"));
    }

    let key = format!("{speaker}|{clean}");
    let cache = TTS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(hit) = cache.lock().ok().and_then(|g| g.get(&key).cloned()) {
        return Ok(hit);
    }

    let language = if is_predominantly_english(&clean) { "en" } else { "zh" };
    let wav = std::env::temp_dir().join(format!("wsx-tts-{}.wav", Uuid::new_v4()));

    let (dir, bin) = find_qwen_runtime(root_dir, models_dir).ok_or_else(|| {
        VoiceError::unavailable(
            "QWEN_TTS_NOT_INSTALLED",
            "尚未下载默认语音播报引擎 Qwen3-TTS Q5_K，请先在「模型管理」中下载。",
        )
    })?;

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
        _ => "vivian",
    };

    let bytes_result: Result<Vec<u8>, VoiceError> = Command::new(bin)
        .arg("tts")
        .arg(dir.join("model.gguf"))
        .args(["--voice", qwen_speaker, "--language", language, "--seed", "42", "-o"])
        .arg(&wav)
        .args(["--", &clean])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| VoiceError::execution("QWEN_TTS_EXEC_FAILED", e.to_string()))
        .and_then(|out| {
            if !out.status.success() {
                return Err(VoiceError::execution(
                    "QWEN_TTS_FAILED",
                    "Qwen3-TTS Q5_K 播报生成失败",
                ));
            }
            fs::read(&wav).map_err(|e| VoiceError::execution("QWEN_TTS_READ_FAILED", e.to_string()))
        });
    let _ = fs::remove_file(&wav);

    let raw_bytes = normalize_wav_pcm16_loudness(bytes_result?);
    let encoded = base64::engine::general_purpose::STANDARD.encode(raw_bytes);
    if let Ok(mut g) = cache.lock() {
        if g.len() >= 128 {
            g.clear();
        }
        g.insert(key, encoded.clone());
    }
    Ok(encoded)
}

pub fn voice_status(root_dir: &Path, models_dir: &Path) -> Value {
    let stt_ready = find_sensevoice_runtime(root_dir, models_dir).is_some();
    let tts_ready = find_qwen_runtime(root_dir, models_dir).is_some();
    json!({
        "ok": true,
        "sttReady": stt_ready,
        "ttsReady": tts_ready,
        "sttEngine": if stt_ready { Value::String(STT_ENGINE_ID.to_string()) } else { Value::Null },
        "ttsEngine": if tts_ready { Value::String(TTS_ENGINE_ID.to_string()) } else { Value::Null },
    })
}

fn normalize_wav_pcm16_loudness(mut wav: Vec<u8>) -> Vec<u8> {
    if wav.len() < 44 || &wav[0..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return wav;
    }
    let mut pos = 12usize;
    let mut is_pcm16 = false;
    let mut data_range: Option<(usize, usize)> = None;
    while pos + 8 <= wav.len() {
        let id = &wav[pos..pos + 4];
        let size =
            u32::from_le_bytes([wav[pos + 4], wav[pos + 5], wav[pos + 6], wav[pos + 7]]) as usize;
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
    let Some((start, end)) = data_range else {
        return wav;
    };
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

    let win = 14_400usize;
    let n_frames = samples.len().div_ceil(win);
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
                let target = (0.1585 / f_rms)
                    .clamp(base_gain * 0.65, base_gain * 1.55)
                    .clamp(0.25, 3.8);
                frame_gains[f] = target;
            }
        }
    }

    let mut smooth_gain = frame_gains[0];
    for (idx, &s_raw) in samples.iter().enumerate() {
        let target_g = frame_gains[idx / win];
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_sensevoice_tags_removes_emotion_and_language_tokens() {
        let raw = "<|zh|><|NEUTRAL|><|Speech|> <|withitn|>今天会议讨论了三个重点。";
        assert_eq!(strip_sensevoice_tags(raw), "今天会议讨论了三个重点。");

        let unclosed = "<|en|>hello <|broken";
        assert_eq!(strip_sensevoice_tags(unclosed), "hello <|broken");
    }

    #[test]
    fn parse_sherpa_output_parses_v2_json_and_legacy_stdout() {
        let wav = Path::new("/tmp/wsx-stt-1-p0.wav");
        let v2 = "Creating recognizer...\n{\"text\":\"<|zh|><|EMO_UNKNOWN|>离线语音识别成功\",\"timestamps\":[]}\n";
        assert_eq!(parse_sherpa_output(v2, wav), "离线语音识别成功");

        let legacy = "Started\n/tmp/wsx-stt-1-p0.wav\n----\n<|en|>Hello world\nElapsed seconds: 0.2\n";
        assert_eq!(parse_sherpa_output(legacy, wav), "Hello world");
    }

    #[test]
    fn wav_pcm16_16k_chunking_splits_into_25s_chunks_with_valid_headers() {
        // 55 seconds of 16kHz mono PCM16 = 55 * 32000 = 1,760,000 bytes
        let pcm = vec![0x11u8; 55 * 16_000 * 2];
        let full_wav = wrap_pcm16_16k_mono(&pcm);
        let extracted = extract_wav_data_pcm(&full_wav).expect("extract pcm");
        assert_eq!(extracted.len(), pcm.len());

        let chunks = split_pcm16_into_wav_chunks(&extracted, CHUNK_PCM16_16K_BYTES);
        assert_eq!(chunks.len(), 3); // 25s + 25s + 5s
        assert_eq!(chunks[0].len(), 44 + CHUNK_PCM16_16K_BYTES);
        assert_eq!(chunks[1].len(), 44 + CHUNK_PCM16_16K_BYTES);
        assert_eq!(chunks[2].len(), 44 + 5 * 16_000 * 2);
        assert_eq!(&chunks[0][0..4], b"RIFF");
        assert_eq!(&chunks[0][8..12], b"WAVE");
    }
}
