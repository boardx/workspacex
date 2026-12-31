//! Real Offline Voice STT (Qwen3-ASR 0.6B INT8 & legacy SenseVoice-Small INT8 via sherpa-onnx-offline)
//! and TTS (Qwen3-TTS 0.6B CustomVoice & legacy Qwen3-TTS Q5_K via speech.cpp).
//!
//! Hard R3 constraint: WorkSpaceX NEVER writes to or mutates `~/.aidt/` or AIDT bundles;
//! any AIDT paths in search order are strictly READ-ONLY fallbacks (and skipped in isolated mode).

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
pub const QWEN3_ASR_ENGINE_ID: &str = "qwen3-asr-0.6b-int8";
pub const QWEN3_TTS_CUSTOMVOICE_ID: &str = "qwen3-tts-0.6b-customvoice";
pub(crate) const QWEN3_TTS_MODEL_FILE: &str = "Qwen3-TTS-12Hz-0.6B-CustomVoice-Q5_K.gguf";
pub(crate) const QWEN3_TTS_MODEL_BYTES: u64 = 873_894_144;
pub const MIN_QWEN_TTS_GGUF_BYTES: u64 = 100 * 1024 * 1024;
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

fn parse_isolated_mode_flag(val: &str) -> bool {
    let s = val.trim().to_ascii_lowercase();
    !s.is_empty() && !matches!(s.as_str(), "0" | "false" | "no" | "off")
}

pub fn is_isolated_mode() -> bool {
    std::env::var("WORKSPACEX_ISOLATED_MODE")
        .ok()
        .map(|v| parse_isolated_mode_flag(&v))
        .unwrap_or(false)
}

const TTS_CANDIDATE_IDS: &[&str] = &[QWEN3_TTS_CUSTOMVOICE_ID, TTS_ENGINE_ID];
const STT_CANDIDATE_IDS: &[&str] = &[QWEN3_ASR_ENGINE_ID, STT_ENGINE_ID, "stt-runtime"];

// AIDT installed these same weights under qwen3-tts-q5-k. Recognize the
// published pack by size and GGUF metadata without renaming it or treating
// every older speech.cpp runtime as CustomVoice.
fn has_customvoice_weights(runtime_dir: &Path) -> bool {
    use std::io::Read;

    let Ok(mut file) = fs::File::open(runtime_dir.join("model.gguf")) else {
        return false;
    };
    let mut header = [0; 512];
    if !file
        .metadata()
        .is_ok_and(|m| m.len() == QWEN3_TTS_MODEL_BYTES)
        || file.read_exact(&mut header).is_err()
        || !header.starts_with(b"GGUF")
    {
        return false;
    }
    let Some(name) = QWEN3_TTS_MODEL_FILE.strip_suffix("-Q5_K.gguf") else {
        return false;
    };
    // GGUF stores a string field as its key, type (8), byte count and value.
    let field = [
        b"general.name".as_slice(),
        &8_u32.to_le_bytes(),
        &(name.len() as u64).to_le_bytes(),
        name.as_bytes(),
    ]
    .concat();
    header.windows(field.len()).any(|entry| entry == field)
}

fn infer_tts_engine_id(runtime_dir: &Path) -> &'static str {
    if runtime_dir
        .file_name()
        .is_some_and(|n| n == QWEN3_TTS_CUSTOMVOICE_ID)
        || has_customvoice_weights(runtime_dir)
    {
        QWEN3_TTS_CUSTOMVOICE_ID
    } else {
        TTS_ENGINE_ID
    }
}

pub(crate) fn find_qwen_runtime_with_legacy_dirs(
    root_dir: &Path,
    models_dir: &Path,
    isolated: bool,
    legacy_dirs: &[PathBuf],
) -> Option<(PathBuf, PathBuf)> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(env_dir) = non_empty_env_path("WORKSPACEX_SPEECH_RUNTIME") {
        dirs.push(env_dir);
    }
    for id in TTS_CANDIDATE_IDS {
        dirs.push(models_dir.join(id));
    }
    for id in TTS_CANDIDATE_IDS {
        dirs.push(root_dir.join("models").join(id));
    }
    for id in TTS_CANDIDATE_IDS {
        dirs.push(root_dir.join("data").join("models").join(id));
    }

    if !isolated {
        if !crate::config::is_temp_models_dir(models_dir) {
            if let Ok(exe) = std::env::current_exe() {
                if let Some(exe_dir) = exe.parent() {
                    for id in TTS_CANDIDATE_IDS {
                        dirs.push(exe_dir.join(id));
                    }
                    if let Some(parent) = exe_dir.parent() {
                        for id in TTS_CANDIDATE_IDS {
                            dirs.push(parent.join("Resources").join(id));
                            dirs.push(parent.join("Resources").join("models").join(id));
                        }
                    }
                }
            }

            // Read-only fallback to explicit AIDT env overrides when not running in a temp sandbox.
            if let Some(env_dir) = non_empty_env_path("AIDT_SPEECH_RUNTIME") {
                dirs.push(env_dir);
            }
            if let Some(aidt_models) = non_empty_env_path("AIDT_MODELS_DIR") {
                for id in TTS_CANDIDATE_IDS {
                    dirs.push(aidt_models.join(id));
                }
            }
        }

        // Read-only fallback to persistent shared/legacy user model directories (never mutated).
        for legacy_root in legacy_dirs {
            for id in TTS_CANDIDATE_IDS {
                dirs.push(legacy_root.join(id));
            }
        }
    }

    let bin_name = if cfg!(windows) { "speech.exe" } else { "speech" };
    for d in dirs {
        let bin = if d.join(bin_name).is_file() {
            d.join(bin_name)
        } else if d.join("bin").join(bin_name).is_file() {
            d.join("bin").join(bin_name)
        } else {
            continue;
        };
        let model = d.join("model.gguf");
        let model_ok = model.is_file()
            && fs::metadata(&model).map(|m| m.len()).unwrap_or(0) >= MIN_QWEN_TTS_GGUF_BYTES;
        if model_ok {
            return Some((d, bin));
        }
    }
    None
}

fn find_qwen_runtime_inner(
    root_dir: &Path,
    models_dir: &Path,
    isolated: bool,
) -> Option<(PathBuf, PathBuf)> {
    let legacy_dirs = if isolated {
        Vec::new()
    } else {
        crate::config::legacy_models_search_dirs(models_dir)
    };
    find_qwen_runtime_with_legacy_dirs(root_dir, models_dir, isolated, &legacy_dirs)
}

pub fn find_qwen_runtime(root_dir: &Path, models_dir: &Path) -> Option<(PathBuf, PathBuf)> {
    find_qwen_runtime_inner(root_dir, models_dir, is_isolated_mode())
}

pub fn sherpa_binary_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "sherpa-onnx-offline.exe"
    } else {
        "sherpa-onnx-offline"
    }
}

// Unpacking must find the archive entry before it has Unix execute bits.
pub(crate) fn sherpa_binary_files(dir: &Path) -> impl Iterator<Item = PathBuf> {
    let name = sherpa_binary_name();
    [dir.join(name), dir.join("bin").join(name)]
        .into_iter()
        .filter(|path| path.is_file())
}

pub fn find_sensevoice_binary_in_dir(dir: &Path) -> Option<PathBuf> {
    let mut files = sherpa_binary_files(dir);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        files.find(|path| path.metadata().is_ok_and(|m| m.permissions().mode() & 0o111 != 0))
    }
    #[cfg(not(unix))]
    files.next()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SttModelLayout {
    Qwen3Asr {
        conv_frontend: PathBuf,
        encoder: PathBuf,
        decoder: PathBuf,
        tokenizer_dir: PathBuf,
    },
    SenseVoice {
        model: PathBuf,
        tokens: PathBuf,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SttRuntime {
    pub bin_path: PathBuf,
    pub engine_id: &'static str,
    pub layout: SttModelLayout,
}

pub fn detect_stt_layout_in_dir(d: &Path) -> Option<(SttModelLayout, &'static str)> {
    // 1. Qwen3-ASR 0.6B INT8 layout:
    //    conv_frontend.onnx + encoder.int8.onnx + decoder.int8.onnx + tokenizer/vocab.json
    for base in [d.to_path_buf(), d.join("qwen3-asr")] {
        let conv_frontend = base.join("conv_frontend.onnx");
        let encoder = base.join("encoder.int8.onnx");
        let decoder = base.join("decoder.int8.onnx");
        let tokenizer_dir = base.join("tokenizer");
        let vocab = tokenizer_dir.join("vocab.json");
        if conv_frontend.is_file()
            && encoder.is_file()
            && decoder.is_file()
            && tokenizer_dir.is_dir()
            && vocab.is_file()
        {
            return Some((
                SttModelLayout::Qwen3Asr {
                    conv_frontend,
                    encoder,
                    decoder,
                    tokenizer_dir,
                },
                QWEN3_ASR_ENGINE_ID,
            ));
        }
    }

    // 2. Legacy SenseVoice layout:
    //    model.int8.onnx + tokens.txt (either in `sensevoice/` subdir or flat in `d`)
    let sv_model = d.join("sensevoice").join("model.int8.onnx");
    let sv_tokens = d.join("sensevoice").join("tokens.txt");
    if sv_model.is_file() && sv_tokens.is_file() {
        return Some((
            SttModelLayout::SenseVoice {
                model: sv_model,
                tokens: sv_tokens,
            },
            STT_ENGINE_ID,
        ));
    }

    let flat_model = d.join("model.int8.onnx");
    let flat_tokens = d.join("tokens.txt");
    if flat_model.is_file() && flat_tokens.is_file() {
        return Some((
            SttModelLayout::SenseVoice {
                model: flat_model,
                tokens: flat_tokens,
            },
            STT_ENGINE_ID,
        ));
    }

    None
}

pub(crate) fn find_stt_runtime_with_legacy_dirs(
    root_dir: &Path,
    models_dir: &Path,
    isolated: bool,
    legacy_dirs: &[PathBuf],
) -> Option<SttRuntime> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if !isolated {
        if let Some(env_dir) = non_empty_env_path("WORKSPACEX_STT_RUNTIME") {
            dirs.push(env_dir);
        }
    }
    for id in STT_CANDIDATE_IDS {
        dirs.push(models_dir.join(id));
    }
    dirs.push(root_dir.join("stt-runtime"));
    for id in STT_CANDIDATE_IDS {
        dirs.push(root_dir.join("models").join(id));
    }
    for id in STT_CANDIDATE_IDS {
        dirs.push(root_dir.join("data").join("models").join(id));
    }

    if !isolated {
        if !crate::config::is_temp_models_dir(models_dir) {
            if let Ok(exe) = std::env::current_exe() {
                if let Some(exe_dir) = exe.parent() {
                    for id in STT_CANDIDATE_IDS {
                        dirs.push(exe_dir.join(id));
                    }
                    if let Some(parent) = exe_dir.parent() {
                        for id in STT_CANDIDATE_IDS {
                            dirs.push(parent.join("Resources").join(id));
                            dirs.push(parent.join("Resources").join("models").join(id));
                        }
                        dirs.push(parent.join("stt-runtime"));
                    }
                }
            }

            // Read-only fallback to explicit AIDT env overrides when not running in a temp sandbox.
            if let Some(env_dir) = non_empty_env_path("AIDT_STT_RUNTIME") {
                dirs.push(env_dir);
            }
            if let Some(aidt_models) = non_empty_env_path("AIDT_MODELS_DIR") {
                for id in STT_CANDIDATE_IDS {
                    dirs.push(aidt_models.join(id));
                }
            }
        }

        // Read-only fallback to persistent shared/legacy user model directories (never mutated).
        for legacy_root in legacy_dirs {
            for id in STT_CANDIDATE_IDS {
                dirs.push(legacy_root.join(id));
            }
            if let Some(parent) = legacy_root.parent() {
                dirs.push(parent.join("stt-runtime"));
            }
        }
        #[cfg(target_os = "macos")]
        if !legacy_dirs.is_empty() {
            dirs.push(PathBuf::from(
                "/Applications/AIDT.app/Contents/Resources/stt-runtime",
            ));
        }
    }

    let mut first_bin: Option<PathBuf> = None;
    let mut first_layout: Option<(SttModelLayout, &'static str)> = None;

    for d in &dirs {
        let bin_opt = find_sensevoice_binary_in_dir(d);
        let layout_opt = detect_stt_layout_in_dir(d);
        // A broken pack must not lend its weights to a later, working legacy CLI.
        // A weights-only directory can still pair with a separately bundled CLI.
        if layout_opt.is_some() && bin_opt.is_none() && sherpa_binary_files(d).next().is_some() {
            continue;
        }

        // Prefer a self-contained directory's own binary when no higher-priority layout is waiting.
        if first_layout.is_none() {
            if let (Some(bin), Some((layout, engine_id))) = (&bin_opt, &layout_opt) {
                return Some(SttRuntime {
                    bin_path: bin.clone(),
                    engine_id: *engine_id,
                    layout: layout.clone(),
                });
            }
        }

        if first_bin.is_none() {
            first_bin = bin_opt;
        }
        if first_layout.is_none() {
            first_layout = layout_opt;
        }

        // Also allow pairing a bundled `sherpa-onnx-offline` binary with a separately downloaded
        // `qwen3-asr-0.6b-int8` or `sensevoice-small-int8` model pack.
        if let (Some(bin), Some((layout, engine_id))) = (&first_bin, &first_layout) {
            return Some(SttRuntime {
                bin_path: bin.clone(),
                engine_id: *engine_id,
                layout: layout.clone(),
            });
        }
    }

    None
}

pub(crate) fn find_stt_runtime_inner(
    root_dir: &Path,
    models_dir: &Path,
    isolated: bool,
) -> Option<SttRuntime> {
    let legacy_dirs = if isolated {
        Vec::new()
    } else {
        crate::config::legacy_models_search_dirs(models_dir)
    };
    find_stt_runtime_with_legacy_dirs(root_dir, models_dir, isolated, &legacy_dirs)
}

pub fn find_stt_runtime(root_dir: &Path, models_dir: &Path) -> Option<SttRuntime> {
    find_stt_runtime_inner(root_dir, models_dir, is_isolated_mode())
}

pub fn find_sensevoice_runtime(
    root_dir: &Path,
    models_dir: &Path,
) -> Option<(PathBuf, PathBuf, PathBuf)> {
    let rt = find_stt_runtime(root_dir, models_dir)?;
    match rt.layout {
        SttModelLayout::Qwen3Asr {
            encoder,
            tokenizer_dir,
            ..
        } => Some((rt.bin_path, encoder, tokenizer_dir)),
        SttModelLayout::SenseVoice { model, tokens } => Some((rt.bin_path, model, tokens)),
    }
}

pub fn normalize_stt_lang(lang: &str) -> &'static str {
    match lang.trim().to_ascii_lowercase().as_str() {
        "zh" | "zh-cn" | "zh-tw" => "zh",
        "en" | "en-us" | "en-gb" => "en",
        _ => "auto",
    }
}

pub fn build_sherpa_stt_args(layout: &SttModelLayout, lang: &str, wav_path: &Path) -> Vec<String> {
    match layout {
        SttModelLayout::Qwen3Asr {
            conv_frontend,
            encoder,
            decoder,
            tokenizer_dir,
        } => vec![
            format!("--qwen3-asr-conv-frontend={}", conv_frontend.display()),
            format!("--qwen3-asr-encoder={}", encoder.display()),
            format!("--qwen3-asr-decoder={}", decoder.display()),
            format!("--qwen3-asr-tokenizer={}", tokenizer_dir.display()),
            "--num-threads=4".to_string(),
            wav_path.to_string_lossy().to_string(),
        ],
        SttModelLayout::SenseVoice { model, tokens } => {
            let sv_lang = normalize_stt_lang(lang);
            vec![
                format!("--sense-voice-model={}", model.display()),
                format!("--tokens={}", tokens.display()),
                "--sense-voice-use-itn=true".to_string(),
                format!("--sense-voice-language={sv_lang}"),
                "--num-threads=4".to_string(),
                wav_path.to_string_lossy().to_string(),
            ]
        }
    }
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
    transcribe_local_audio_for_mode(root_dir, models_dir, audio_b64, lang, is_isolated_mode())
        .await
        .map(|(_, text)| text)
}

pub(crate) async fn transcribe_local_audio_for_mode(
    root_dir: &Path,
    models_dir: &Path,
    audio_b64: &str,
    lang: &str,
    isolated: bool,
) -> Result<(&'static str, String), VoiceError> {
    if audio_b64.len() > 64 * 1024 * 1024 {
        return Err(VoiceError::bad_input(
            "AUDIO_TOO_LARGE",
            "音频体积过大（上限 45 MB），请分段上传。",
        ));
    }
    let stt_rt = find_stt_runtime_inner(root_dir, models_dir, isolated).ok_or_else(|| {
        VoiceError::unavailable(
            "SENSEVOICE_NOT_INSTALLED",
            "未检测到离线语音识别运行时（Qwen3-ASR 0.6B INT8 / SenseVoice），请在「模型管理」下载 qwen3-asr-0.6b-int8 或配置 WORKSPACEX_STT_RUNTIME。",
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
        return Ok((stt_rt.engine_id, String::new()));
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

    let engine = stt_rt.engine_id;
    transcribe_local_pcm(stt_rt, &pcm_all, lang)
        .await
        .map(|text| (engine, text))
}

pub(crate) fn sherpa_command(
    bin_path: &Path,
    layout: &SttModelLayout,
    lang: &str,
    wav_path: &Path,
) -> Command {
    let bin_dir = bin_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    let cli_args = build_sherpa_stt_args(layout, lang, wav_path);
    let mut cmd = Command::new(bin_path);
    cmd.args(&cli_args)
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
    cmd
}

pub(crate) async fn transcribe_local_pcm(
    stt_rt: SttRuntime,
    pcm_all: &[u8],
    lang: &str,
) -> Result<String, VoiceError> {
    let bin_path = stt_rt.bin_path;
    let stt_layout = stt_rt.layout;
    if pcm_all.len() < 3200 {
        return Ok(String::new());
    }

    let tmp_id = Uuid::new_v4().simple();
    let wav_chunks = split_pcm16_into_wav_chunks(pcm_all, CHUNK_PCM16_16K_BYTES);
    let mut chunk_files: Vec<PathBuf> = Vec::with_capacity(wav_chunks.len());
    for (part_idx, chunk_bytes) in wav_chunks.into_iter().enumerate() {
        let p = std::env::temp_dir().join(format!("wsx-stt-{tmp_id}-p{part_idx}.wav"));
        fs::write(&p, chunk_bytes).map_err(|e| {
            VoiceError::execution("CHUNK_WRITE_FAILED", format!("写入分片音频失败：{e}"))
        })?;
        chunk_files.push(p);
    }

    let chunks_for_task = chunk_files.clone();
    let sv_lang = normalize_stt_lang(lang).to_string();

    let res = tokio::task::spawn_blocking(move || {
        let mut parts_text: Vec<String> = Vec::new();
        for wav_for_task in &chunks_for_task {
            let mut cmd = sherpa_command(&bin_path, &stt_layout, &sv_lang, wav_for_task);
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

fn normalize_tts_language<'a>(override_lang: Option<&'a str>, clean_text: &str) -> &'static str {
    if let Some(raw) = override_lang.map(str::trim).filter(|s| !s.is_empty()) {
        match raw.to_ascii_lowercase().as_str() {
            "zh" | "zh-cn" | "zh-tw" | "chinese" => return "zh",
            "en" | "en-us" | "en-gb" | "english" => return "en",
            "ja" | "ja-jp" | "japanese" => return "ja",
            "ko" | "ko-kr" | "korean" => return "ko",
            _ => {}
        }
    }
    if is_predominantly_english(clean_text) {
        "en"
    } else {
        "zh"
    }
}

fn build_qwen_tts_command(
    dir: &Path,
    bin: &Path,
    qwen_speaker: &str,
    language: &str,
    wav: &Path,
    clean: &str,
) -> Command {
    let mut cmd = Command::new(bin);
    cmd.arg("tts")
        .arg(dir.join("model.gguf"))
        .args(["--voice", qwen_speaker, "--language", language, "--seed", "42", "-o"])
        .arg(wav)
        .args(["--", clean])
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    #[cfg(target_os = "macos")]
    {
        let mut paths = vec![dir.display().to_string()];
        if let Some(bin_dir) = bin.parent() {
            let bd = bin_dir.display().to_string();
            if !paths.contains(&bd) {
                paths.push(bd);
            }
        }
        if dir.join("lib").is_dir() {
            let dl = dir.join("lib").display().to_string();
            if !paths.contains(&dl) {
                paths.push(dl);
            }
        }
        cmd.env("DYLD_LIBRARY_PATH", paths.join(":"));
    }

    #[cfg(target_os = "linux")]
    {
        let mut paths = vec![dir.display().to_string()];
        if let Some(bin_dir) = bin.parent() {
            let bd = bin_dir.display().to_string();
            if !paths.contains(&bd) {
                paths.push(bd);
            }
        }
        if dir.join("lib").is_dir() {
            let dl = dir.join("lib").display().to_string();
            if !paths.contains(&dl) {
                paths.push(dl);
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

    cmd
}

fn checked_tts_text(text: &str) -> Result<String, VoiceError> {
    let clean = clean_tts_text(text, 280);
    if clean.trim().is_empty() {
        return Err(VoiceError::bad_input("EMPTY_TEXT", "朗读文本为空"));
    }
    Ok(clean)
}

pub fn synthesize_local_speech_with_options(
    root_dir: &Path,
    models_dir: &Path,
    text: &str,
    speaker: &str,
    language_override: Option<&str>,
    isolated: bool,
) -> Result<String, VoiceError> {
    let clean = checked_tts_text(text)?;
    let language = normalize_tts_language(language_override, &clean);
    let key = format!("{speaker}|{language}|{clean}");
    let cache = TTS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(hit) = cache.lock().ok().and_then(|g| g.get(&key).cloned()) {
        return Ok(hit);
    }

    let (_, audio) = run_qwen_tts(root_dir, models_dir, &clean, speaker, language, isolated)?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(audio);
    if let Ok(mut g) = cache.lock() {
        if g.len() >= 128 {
            g.clear();
        }
        g.insert(key, encoded.clone());
    }
    Ok(encoded)
}

/// A trial must execute the current runtime without reading or populating the playback cache.
pub(crate) fn trial_local_speech(
    root_dir: &Path,
    models_dir: &Path,
    text: &str,
    speaker: &str,
    isolated: bool,
) -> Result<(&'static str, String), VoiceError> {
    let clean = checked_tts_text(text)?;
    let language = normalize_tts_language(None, &clean);
    let (engine, audio) = run_qwen_tts(root_dir, models_dir, &clean, speaker, language, isolated)?;
    if audio.get(8..12) != Some(b"WAVE") || extract_wav_data_pcm(&audio).is_none() {
        return Err(VoiceError::execution(
            "QWEN_TTS_INVALID_AUDIO",
            "未生成有效的 WAV 音频",
        ));
    }
    Ok((
        engine,
        base64::engine::general_purpose::STANDARD.encode(audio),
    ))
}

fn run_qwen_tts(
    root_dir: &Path,
    models_dir: &Path,
    clean: &str,
    speaker: &str,
    language: &str,
    isolated: bool,
) -> Result<(&'static str, Vec<u8>), VoiceError> {
    let wav = std::env::temp_dir().join(format!("wsx-tts-{}.wav", Uuid::new_v4()));

    let (dir, bin) = find_qwen_runtime_inner(root_dir, models_dir, isolated).ok_or_else(|| {
        VoiceError::unavailable(
            "QWEN_TTS_NOT_INSTALLED",
            "尚未下载离线语音播报引擎 Qwen3-TTS 0.6B CustomVoice，请先在「模型管理」中下载 qwen3-tts-0.6b-customvoice。",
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

    let mut cmd = build_qwen_tts_command(&dir, &bin, qwen_speaker, language, &wav, clean);

    let bytes_result: Result<Vec<u8>, VoiceError> = cmd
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

    Ok((
        infer_tts_engine_id(&dir),
        normalize_wav_pcm16_loudness(bytes_result?),
    ))
}

pub fn synthesize_local_speech(
    root_dir: &Path,
    models_dir: &Path,
    text: &str,
    speaker: &str,
) -> Result<String, VoiceError> {
    synthesize_local_speech_with_options(
        root_dir,
        models_dir,
        text,
        speaker,
        None,
        is_isolated_mode(),
    )
}

pub fn synthesize_qwen_tts(
    root_dir: &Path,
    models_dir: &Path,
    text: &str,
    speaker: &str,
) -> Result<String, VoiceError> {
    synthesize_local_speech(root_dir, models_dir, text, speaker)
}

pub fn voice_status(root_dir: &Path, models_dir: &Path) -> Value {
    let stt_rt = find_stt_runtime(root_dir, models_dir);
    let tts_rt = find_qwen_runtime(root_dir, models_dir);
    let stt_ready = stt_rt.is_some();
    let tts_ready = tts_rt.is_some();
    let stt_engine = stt_rt
        .map(|rt| Value::String(rt.engine_id.to_string()))
        .unwrap_or(Value::Null);
    let tts_engine = tts_rt
        .map(|(dir, _)| Value::String(infer_tts_engine_id(&dir).to_string()))
        .unwrap_or(Value::Null);
    json!({
        "ok": true,
        "sttReady": stt_ready,
        "ttsReady": tts_ready,
        "sttEngine": stt_engine,
        "ttsEngine": tts_engine,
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

    #[test]
    fn isolated_mode_flag_parses_truthy_and_falsy_values() {
        assert!(parse_isolated_mode_flag("1"));
        assert!(parse_isolated_mode_flag("true"));
        assert!(parse_isolated_mode_flag("TRUE"));
        assert!(parse_isolated_mode_flag("yes"));
        assert!(!parse_isolated_mode_flag(""));
        assert!(!parse_isolated_mode_flag("0"));
        assert!(!parse_isolated_mode_flag("false"));
        assert!(!parse_isolated_mode_flag("off"));
    }

    #[test]
    fn qwen3_tts_customvoice_is_discovered_before_legacy_q5_k_and_verifies_gguf_size() {
        let base = std::env::temp_dir().join(format!("wsx-tts-unit-{}", Uuid::new_v4().simple()));
        let root_dir = base.join("root");
        let models_dir = base.join("models");
        fs::create_dir_all(&root_dir).unwrap();
        fs::create_dir_all(&models_dir).unwrap();

        // Empty isolated directories must report None
        assert!(find_qwen_runtime_inner(&root_dir, &models_dir, true).is_none());

        let bin_name = if cfg!(windows) { "speech.exe" } else { "speech" };

        // 1. Legacy qwen3-tts-q5-k with valid >= 100 MiB model.gguf
        let legacy_dir = models_dir.join("qwen3-tts-q5-k");
        fs::create_dir_all(&legacy_dir).unwrap();
        fs::write(legacy_dir.join(bin_name), b"mock-speech").unwrap();
        let legacy_gguf = fs::File::create(legacy_dir.join("model.gguf")).unwrap();
        legacy_gguf.set_len(MIN_QWEN_TTS_GGUF_BYTES).unwrap();

        let (found_legacy_dir, _) =
            find_qwen_runtime_inner(&root_dir, &models_dir, true).expect("legacy tts runtime");
        assert_eq!(found_legacy_dir, legacy_dir);
        assert_eq!(infer_tts_engine_id(&found_legacy_dir), "qwen3-tts-q5-k");

        // 2. Incomplete qwen3-tts-0.6b-customvoice (< 100 MiB) must fall through to legacy
        let custom_dir = models_dir.join("qwen3-tts-0.6b-customvoice");
        fs::create_dir_all(&custom_dir).unwrap();
        fs::write(custom_dir.join(bin_name), b"mock-speech").unwrap();
        let tiny_gguf = fs::File::create(custom_dir.join("model.gguf")).unwrap();
        tiny_gguf.set_len(1024).unwrap();

        let (still_legacy_dir, _) =
            find_qwen_runtime_inner(&root_dir, &models_dir, true).expect("fallback to legacy");
        assert_eq!(still_legacy_dir, legacy_dir);

        // 3. Complete qwen3-tts-0.6b-customvoice (>= 100 MiB) takes priority over legacy q5-k!
        let valid_gguf = fs::File::create(custom_dir.join("model.gguf")).unwrap();
        valid_gguf.set_len(MIN_QWEN_TTS_GGUF_BYTES).unwrap();

        let (found_custom_dir, found_bin) =
            find_qwen_runtime_inner(&root_dir, &models_dir, true).expect("customvoice runtime");
        assert_eq!(found_custom_dir, custom_dir);
        assert_eq!(found_bin, custom_dir.join(bin_name));
        assert_eq!(
            infer_tts_engine_id(&found_custom_dir),
            "qwen3-tts-0.6b-customvoice"
        );

        let st = voice_status(&root_dir, &models_dir);
        assert_eq!(st["ttsReady"], true);
        assert_eq!(st["ttsEngine"], "qwen3-tts-0.6b-customvoice");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn legacy_q5_k_directory_only_identifies_complete_customvoice_weights() {
        let root = std::env::temp_dir().join(format!("wsx-tts-{}", Uuid::new_v4()));
        let models = root.join("models");
        let dir = models.join(TTS_ENGINE_ID);
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join(if cfg!(windows) {
                "speech.exe"
            } else {
                "speech"
            }),
            b"mock",
        )
        .unwrap();
        let model = dir.join("model.gguf");
        let install = |name: &str, bytes: u64| {
            let mut header = b"GGUF\x03\0\0\0".to_vec();
            header.extend_from_slice(&[0; 16]);
            header.extend_from_slice(&12_u64.to_le_bytes());
            header.extend_from_slice(b"general.name");
            header.extend_from_slice(&8_u32.to_le_bytes());
            header.extend_from_slice(&(name.len() as u64).to_le_bytes());
            header.extend_from_slice(name.as_bytes());
            fs::write(&model, header).unwrap();
            fs::OpenOptions::new()
                .write(true)
                .open(&model)
                .unwrap()
                .set_len(bytes)
                .unwrap();
        };
        let bytes = QWEN3_TTS_MODEL_BYTES;
        let name = "Qwen3-TTS-12Hz-0.6B-CustomVoice";
        install("Qwen3-TTS-12Hz-0.6B-Base", bytes);
        assert_eq!(voice_status(&root, &models)["ttsEngine"], TTS_ENGINE_ID);
        install(name, bytes - 1);
        assert_eq!(voice_status(&root, &models)["ttsEngine"], TTS_ENGINE_ID);
        install(name, bytes);
        assert_eq!(
            voice_status(&root, &models)["ttsEngine"],
            QWEN3_TTS_CUSTOMVOICE_ID
        );
        let _ = fs::remove_dir_all(&root);
    }

    fn mock_sherpa(path: PathBuf) {
        fs::write(&path, b"mock-sherpa").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    #[test]
    fn stt_discovery_and_cli_flags_support_qwen3_asr_and_legacy_sensevoice() {
        let base = std::env::temp_dir().join(format!("wsx-stt-unit-{}", Uuid::new_v4().simple()));
        let root_dir = base.join("root");
        let models_dir = base.join("models");
        fs::create_dir_all(&root_dir).unwrap();
        fs::create_dir_all(&models_dir).unwrap();

        assert!(find_stt_runtime_inner(&root_dir, &models_dir, true).is_none());

        let bin_name = sherpa_binary_name();
        let wav_path = Path::new("/tmp/wsx-chunk-0.wav");

        // 1. Legacy SenseVoice layout (in sensevoice/ subdir)
        let sv_dir = models_dir.join("sensevoice-small-int8");
        fs::create_dir_all(sv_dir.join("sensevoice")).unwrap();
        mock_sherpa(sv_dir.join(bin_name));
        fs::write(sv_dir.join("sensevoice").join("model.int8.onnx"), b"onnx").unwrap();
        fs::write(sv_dir.join("sensevoice").join("tokens.txt"), b"tok 0\n").unwrap();

        let sv_rt = find_stt_runtime_inner(&root_dir, &models_dir, true)
            .expect("discover legacy sensevoice");
        assert_eq!(sv_rt.engine_id, "sensevoice-small-int8");
        assert!(matches!(sv_rt.layout, SttModelLayout::SenseVoice { .. }));

        let sv_args = build_sherpa_stt_args(&sv_rt.layout, "zh-CN", wav_path);
        assert!(sv_args.iter().any(|a| a.starts_with("--sense-voice-model=")));
        assert!(sv_args.iter().any(|a| a.starts_with("--tokens=")));
        assert!(sv_args.contains(&"--sense-voice-language=zh".to_string()));
        assert!(!sv_args.iter().any(|a| a.starts_with("--qwen3-asr-")));

        // 2. Qwen3-ASR 0.6B INT8 layout takes priority over legacy SenseVoice!
        let qwen_dir = models_dir.join("qwen3-asr-0.6b-int8");
        fs::create_dir_all(qwen_dir.join("bin")).unwrap();
        fs::create_dir_all(qwen_dir.join("tokenizer")).unwrap();
        mock_sherpa(qwen_dir.join("bin").join(bin_name));
        fs::write(qwen_dir.join("conv_frontend.onnx"), b"conv").unwrap();
        fs::write(qwen_dir.join("encoder.int8.onnx"), b"enc").unwrap();
        fs::write(qwen_dir.join("decoder.int8.onnx"), b"dec").unwrap();
        fs::write(qwen_dir.join("tokenizer").join("vocab.json"), b"{}").unwrap();

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let bin = qwen_dir.join("bin").join(bin_name);
            fs::set_permissions(&bin, fs::Permissions::from_mode(0o644)).unwrap();
            assert_eq!(find_stt_runtime_inner(&root_dir, &models_dir, true), Some(sv_rt));
            fs::set_permissions(&bin, fs::Permissions::from_mode(0o755)).unwrap();
            // A non-executable file at the root cannot mask the executable under bin/.
            fs::write(qwen_dir.join(bin_name), b"unusable").unwrap();
        }
        let qwen_rt =
            find_stt_runtime_inner(&root_dir, &models_dir, true).expect("discover qwen3-asr");
        assert_eq!(qwen_rt.engine_id, "qwen3-asr-0.6b-int8");
        assert_eq!(qwen_rt.bin_path, qwen_dir.join("bin").join(bin_name));
        assert_eq!(
            qwen_rt.layout,
            SttModelLayout::Qwen3Asr {
                conv_frontend: qwen_dir.join("conv_frontend.onnx"),
                encoder: qwen_dir.join("encoder.int8.onnx"),
                decoder: qwen_dir.join("decoder.int8.onnx"),
                tokenizer_dir: qwen_dir.join("tokenizer"),
            }
        );

        // Backward-compatible tuple signature returns Some for Qwen3-ASR too
        let compat_tuple =
            find_sensevoice_runtime(&root_dir, &models_dir).expect("compat tuple present");
        assert_eq!(compat_tuple.0, qwen_dir.join("bin").join(bin_name));

        let qwen_args = build_sherpa_stt_args(&qwen_rt.layout, "zh", wav_path);
        assert!(qwen_args.contains(&format!(
            "--qwen3-asr-conv-frontend={}",
            qwen_dir.join("conv_frontend.onnx").display()
        )));
        assert!(qwen_args.contains(&format!(
            "--qwen3-asr-encoder={}",
            qwen_dir.join("encoder.int8.onnx").display()
        )));
        assert!(qwen_args.contains(&format!(
            "--qwen3-asr-decoder={}",
            qwen_dir.join("decoder.int8.onnx").display()
        )));
        assert!(qwen_args.contains(&format!(
            "--qwen3-asr-tokenizer={}",
            qwen_dir.join("tokenizer").display()
        )));
        assert!(
            !qwen_args
                .iter()
                .any(|a| a.starts_with("--sense-voice-model") || a.starts_with("--tokens")),
            "Qwen3-ASR must NOT pass --sense-voice-model or --tokens: {qwen_args:?}"
        );

        let st = voice_status(&root_dir, &models_dir);
        assert_eq!(st["sttReady"], true);
        assert_eq!(st["sttEngine"], "qwen3-asr-0.6b-int8");

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn transcribe_local_audio_invokes_qwen3_asr_cli_flags_end_to_end() {
        use std::os::unix::fs::PermissionsExt;

        let base = std::env::temp_dir().join(format!("wsx-qwen3-asr-e2e-{}", Uuid::new_v4().simple()));
        let root_dir = base.join("root");
        let models_dir = base.join("models");
        let qwen_dir = models_dir.join("qwen3-asr-0.6b-int8");
        fs::create_dir_all(qwen_dir.join("tokenizer")).unwrap();
        fs::create_dir_all(&root_dir).unwrap();

        fs::write(qwen_dir.join("conv_frontend.onnx"), b"conv").unwrap();
        fs::write(qwen_dir.join("encoder.int8.onnx"), b"enc").unwrap();
        fs::write(qwen_dir.join("decoder.int8.onnx"), b"dec").unwrap();
        fs::write(qwen_dir.join("tokenizer").join("vocab.json"), b"{}").unwrap();

        let captured_args_file = base.join("captured_args.txt");
        let bin_path = qwen_dir.join("sherpa-onnx-offline");
        fs::write(
            &bin_path,
            format!(
                "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"{}\"\necho '{{\"text\":\"Qwen3-ASR 离线转写成功\"}}'\n",
                captured_args_file.display()
            ),
        )
        .unwrap();
        let mut perms = fs::metadata(&bin_path).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&bin_path, perms).unwrap();

        let wav = wrap_pcm16_16k_mono(&vec![0x12u8; 6400]);
        let b64 = base64::engine::general_purpose::STANDARD.encode(&wav);

        let text = transcribe_local_audio_with_lang(&root_dir, &models_dir, &b64, "zh")
            .await
            .expect("Qwen3-ASR transcription succeeds");
        assert_eq!(text, "Qwen3-ASR 离线转写成功");

        let captured = fs::read_to_string(&captured_args_file).expect("captured args");
        assert!(captured.contains("--qwen3-asr-conv-frontend="));
        assert!(captured.contains("--qwen3-asr-encoder="));
        assert!(captured.contains("--qwen3-asr-decoder="));
        assert!(captured.contains("--qwen3-asr-tokenizer="));
        assert!(!captured.contains("--sense-voice-model"));
        assert!(!captured.contains("--tokens="));

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn synthesize_local_speech_exports_library_path_to_speech_runtime() {
        use std::os::unix::fs::PermissionsExt;

        let base = std::env::temp_dir().join(format!("wsx-tts-libpath-{}", Uuid::new_v4().simple()));
        let root_dir = base.join("root");
        let models_dir = base.join("models");
        let tts_dir = models_dir.join("qwen3-tts-0.6b-customvoice");
        fs::create_dir_all(&tts_dir).unwrap();
        fs::create_dir_all(&root_dir).unwrap();

        let gguf = fs::File::create(tts_dir.join("model.gguf")).unwrap();
        gguf.set_len(MIN_QWEN_TTS_GGUF_BYTES).unwrap();

        let sample_wav = wrap_pcm16_16k_mono(&vec![0x08u8; 3200]);
        let sample_path = tts_dir.join("sample.wav");
        fs::write(&sample_path, &sample_wav).unwrap();

        let captured_args = base.join("captured_args.txt");
        let speech_bin = tts_dir.join("speech");
        fs::write(
            &speech_bin,
            format!(
                "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"{}\"\nout=\"\"\nwhile [ $# -gt 0 ]; do\n  if [ \"$1\" = \"-o\" ]; then out=\"$2\"; shift 2; continue; fi\n  shift\ndone\ncp \"{}\" \"$out\"\n",
                captured_args.display(),
                sample_path.display()
            ),
        )
        .unwrap();
        let mut perms = fs::metadata(&speech_bin).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&speech_bin, perms).unwrap();

        // Verify Command env directly via std::process::Command::get_envs()
        // (Note: macOS SIP strips DYLD_* when execing /bin/sh scripts, while non-SIP Mach-O `speech` receives it)
        fs::create_dir_all(tts_dir.join("lib")).unwrap();
        let cmd = build_qwen_tts_command(
            &tts_dir,
            &speech_bin,
            "vivian",
            "zh",
            Path::new("/tmp/out.wav"),
            "测试",
        );
        let expected_var = if cfg!(target_os = "macos") {
            "DYLD_LIBRARY_PATH"
        } else {
            "LD_LIBRARY_PATH"
        };
        let lib_env = cmd
            .get_envs()
            .find(|(k, _)| k.to_str() == Some(expected_var))
            .and_then(|(_, v)| v)
            .and_then(|v| v.to_str())
            .expect("library path env var must be set on speech Command");
        assert!(
            lib_env.contains(&tts_dir.display().to_string()),
            "expected runtime_dir in {expected_var}, got: {lib_env}"
        );
        assert!(
            lib_env.contains(&tts_dir.join("lib").display().to_string()),
            "expected runtime_dir/lib in {expected_var}, got: {lib_env}"
        );

        let b64 = synthesize_local_speech_with_options(
            &root_dir,
            &models_dir,
            "Round 18 动态库路径自检文本",
            "vivian",
            Some("zh"),
            true,
        )
        .expect("TTS synthesis should succeed");
        assert!(!b64.is_empty());

        let args_dump = fs::read_to_string(&captured_args).expect("captured args");
        assert!(args_dump.contains("--voice\nvivian"));
        assert!(args_dump.contains("--language\nzh"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn tmp_models_dir_never_scans_home_while_home_models_dir_discovers_com_workspacex_local_runtimes() {
        static VOICE_ENV_LOCK: Mutex<()> = Mutex::new(());
        let _guard = VOICE_ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());

        let prev_home = std::env::var("HOME").ok();
        let prev_iso = std::env::var("WORKSPACEX_ISOLATED_MODE").ok();
        let prev_speech_rt = std::env::var("WORKSPACEX_SPEECH_RUNTIME").ok();
        let prev_stt_rt = std::env::var("WORKSPACEX_STT_RUNTIME").ok();

        let sandbox = std::env::temp_dir().join(format!(
            "wsx-voice-home-iso-{}",
            Uuid::new_v4().simple()
        ));
        let fake_home = sandbox.join("fake-home");
        let primary_home_models = fake_home.join(".workspacex").join("models");
        let primary_home_root = fake_home.join(".workspacex");
        let app_support_models = fake_home
            .join("Library")
            .join("Application Support")
            .join("com.workspacex.local")
            .join("models");
        let dot_aidt_models = fake_home.join(".aidt").join("models");
        let isolated_tmp_root = PathBuf::from(format!(
            "/tmp/wsx-voice-tmp-iso-{}",
            Uuid::new_v4().simple()
        ));
        let isolated_tmp_models = isolated_tmp_root.join("models");

        fs::create_dir_all(&primary_home_models).unwrap();
        fs::create_dir_all(&app_support_models).unwrap();
        fs::create_dir_all(&dot_aidt_models).unwrap();
        fs::create_dir_all(&isolated_tmp_models).unwrap();

        let speech_bin_name = if cfg!(windows) { "speech.exe" } else { "speech" };
        let sherpa_bin_name = sherpa_binary_name();

        // Seed ready TTS + ASR runtimes inside ~/Library/Application Support/com.workspacex.local/models
        // AND ~/.aidt/models while primary ~/.workspacex/models and /tmp/.../models are empty.
        for target_models in [&app_support_models, &dot_aidt_models] {
            let tts_dir = target_models.join("qwen3-tts-0.6b-customvoice");
            fs::create_dir_all(&tts_dir).unwrap();
            fs::write(tts_dir.join(speech_bin_name), b"mock-speech").unwrap();
            let gguf = fs::File::create(tts_dir.join("model.gguf")).unwrap();
            gguf.set_len(MIN_QWEN_TTS_GGUF_BYTES).unwrap();

            let asr_dir = target_models.join("qwen3-asr-0.6b-int8");
            fs::create_dir_all(asr_dir.join("tokenizer")).unwrap();
            mock_sherpa(asr_dir.join(sherpa_bin_name));
            fs::write(asr_dir.join("conv_frontend.onnx"), b"conv").unwrap();
            fs::write(asr_dir.join("encoder.int8.onnx"), b"enc").unwrap();
            fs::write(asr_dir.join("decoder.int8.onnx"), b"dec").unwrap();
            fs::write(asr_dir.join("tokenizer").join("vocab.json"), b"{}").unwrap();
            fs::write(asr_dir.join("tokenizer").join("merges.txt"), b"a b\n").unwrap();
            fs::write(
                asr_dir.join("tokenizer").join("tokenizer_config.json"),
                b"{}",
            )
            .unwrap();
        }

        std::env::set_var("HOME", &fake_home);
        std::env::remove_var("WORKSPACEX_ISOLATED_MODE");
        std::env::remove_var("WORKSPACEX_SPEECH_RUNTIME");
        std::env::remove_var("WORKSPACEX_STT_RUNTIME");

        // 1. Even with WORKSPACEX_ISOLATED_MODE unset (isolated = false), a /tmp or /var/folders
        //    models_dir MUST NEVER scan $HOME or /Applications!
        assert!(
            find_qwen_runtime_inner(&isolated_tmp_root, &isolated_tmp_models, false).is_none(),
            "/tmp models_dir must never discover TTS in $HOME"
        );
        assert!(
            find_stt_runtime_inner(&isolated_tmp_root, &isolated_tmp_models, false).is_none(),
            "/tmp models_dir must never discover STT in $HOME or /Applications"
        );
        let var_folders_models = sandbox.join("ephemeral-models");
        fs::create_dir_all(&var_folders_models).unwrap();
        assert!(
            find_qwen_runtime_inner(&sandbox, &var_folders_models, false).is_none(),
            "temp_dir (/var/folders) models_dir must never discover TTS in $HOME"
        );
        assert!(
            find_stt_runtime_inner(&sandbox, &var_folders_models, false).is_none(),
            "temp_dir (/var/folders) models_dir must never discover STT in $HOME"
        );

        // 2. When running under $HOME, legacy_models_search_dirs discovers Application Support
        //    com.workspacex.local/models BEFORE ~/.aidt/models, and BOTH models.rs and voice.rs find them!
        let legacy_dirs = crate::config::legacy_models_search_dirs_for_env(
            &primary_home_models,
            false,
            Some(&fake_home),
            None,
            None,
            false,
        );
        assert_eq!(legacy_dirs, vec![app_support_models.clone(), dot_aidt_models]);

        let (found_tts_dir, _) = find_qwen_runtime_with_legacy_dirs(
            &primary_home_root,
            &primary_home_models,
            false,
            &legacy_dirs,
        )
        .expect("voice.rs must find TTS in com.workspacex.local/models");
        assert_eq!(
            found_tts_dir,
            app_support_models.join("qwen3-tts-0.6b-customvoice")
        );

        let found_stt = find_stt_runtime_with_legacy_dirs(
            &primary_home_root,
            &primary_home_models,
            false,
            &legacy_dirs,
        )
        .expect("voice.rs must find ASR in com.workspacex.local/models");
        assert_eq!(found_stt.engine_id, "qwen3-asr-0.6b-int8");
        assert_eq!(
            found_stt.bin_path,
            app_support_models
                .join("qwen3-asr-0.6b-int8")
                .join(sherpa_bin_name)
        );

        let mut pulls = HashMap::new();
        crate::models::merge_disk_resumable_pulls_with_roots(
            &mut pulls,
            &primary_home_models,
            &legacy_dirs,
        );
        let catalog = crate::models::build_catalog_status_with_roots(
            &[],
            &pulls,
            &primary_home_root,
            &primary_home_models,
            &legacy_dirs,
            &json!({}),
        );
        for model_id in ["qwen3-tts-0.6b-customvoice", "qwen3-asr-0.6b-int8"] {
            let entry = catalog
                .iter()
                .find(|v| v["id"].as_str() == Some(model_id))
                .unwrap();
            assert_eq!(
                entry["installed"],
                json!(true),
                "{model_id} in com.workspacex.local/models must be marked installed by models.rs"
            );
        }

        match prev_home {
            Some(v) => std::env::set_var("HOME", v),
            None => std::env::remove_var("HOME"),
        }
        match prev_iso {
            Some(v) => std::env::set_var("WORKSPACEX_ISOLATED_MODE", v),
            None => std::env::remove_var("WORKSPACEX_ISOLATED_MODE"),
        }
        match prev_speech_rt {
            Some(v) => std::env::set_var("WORKSPACEX_SPEECH_RUNTIME", v),
            None => std::env::remove_var("WORKSPACEX_SPEECH_RUNTIME"),
        }
        match prev_stt_rt {
            Some(v) => std::env::set_var("WORKSPACEX_STT_RUNTIME", v),
            None => std::env::remove_var("WORKSPACEX_STT_RUNTIME"),
        }
        let _ = fs::remove_dir_all(&sandbox);
        let _ = fs::remove_dir_all(&isolated_tmp_root);
    }
}
