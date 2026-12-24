//! Local dictation and recording. Never consult an ASR URL, cloud credentials or an audio converter.
use super::GatewayState;
use crate::voice::{self, SttModelLayout, SttRuntime, VoiceError};
use base64::{engine::general_purpose::STANDARD, Engine};
use bytes::Bytes;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Weak};
use std::time::{Duration, SystemTime};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{mpsc, oneshot};
use tokio::time::timeout;

type Transcript = Result<(&'static str, String), VoiceError>;

pub(super) struct Dictation(mpsc::Sender<Job>);

struct Job {
    state: Weak<GatewayState>,
    // None is an explicit prepare command. Never synthesize silence or a temporary file.
    wav: Option<Bytes>,
    lang: &'static str,
    reply: oneshot::Sender<Transcript>,
}

fn isolated() -> VoiceError {
    VoiceError::unavailable("ISOLATED_MODE", "隔离模式不允许启动本地听写进程。")
}

// Only accept the canonical 44-byte PCM16 WAV header emitted by encodePcm16Wav16k.
// A dictation segment always fits one CLI invocation, including on fallback.
fn validate_wav(wav: &[u8]) -> Result<(), VoiceError> {
    if wav.len() > 44 + voice::CHUNK_PCM16_16K_BYTES {
        return Err(VoiceError::bad_input(
            "AUDIO_TOO_LARGE",
            "请缩短单段听写音频。",
        ));
    }
    let header = voice::wrap_pcm16_16k_mono(&[]);
    if wav.len() <= 44
        || wav.len() % 2 != 0
        || wav[..4] != header[..4]
        || wav[4..8] != ((wav.len() - 8) as u32).to_le_bytes()
        || wav[8..40] != header[8..40]
        || wav[40..44] != ((wav.len() - 44) as u32).to_le_bytes()
    {
        return Err(VoiceError::bad_input(
            "AUDIO_FORMAT_UNSUPPORTED",
            "听写仅支持 16 kHz 单声道 PCM16 WAV。",
        ));
    }
    Ok(())
}

impl Dictation {
    pub(super) fn new() -> Self {
        // A single worker owns both the recognizer and any fallback CLI. No
        // gateway reference is retained between requests, so shutdown closes rx.
        let (tx, mut rx) = mpsc::channel::<Job>(2);
        tokio::spawn(async move {
            let mut resident = None;
            loop {
                let job = match timeout(Duration::from_secs(60), rx.recv()).await {
                    Ok(Some(job)) => job,
                    Ok(None) => break,
                    Err(_) => {
                        resident = None;
                        continue;
                    }
                };
                let Job {
                    state,
                    wav,
                    lang,
                    mut reply,
                } = job;
                let Some(state) = state.upgrade() else { break };
                // Cancelling a partial pipe exchange must discard the process, or
                // its unread transcript could be delivered to the next caller.
                tokio::select! {
                    biased;
                    _ = reply.closed() => {}
                    result = recognize(&state, &mut resident, wav.as_deref(), lang) => {
                        let _ = reply.send(result);
                    }
                }
            }
        });
        Self(tx)
    }

    pub(super) async fn submit(
        &self,
        state: &Arc<GatewayState>,
        wav: Option<Bytes>,
        lang: &str,
    ) -> Transcript {
        if state.is_isolated() {
            return Err(isolated());
        }
        if let Some(audio) = &wav {
            validate_wav(audio)?;
        }
        let (reply, result) = oneshot::channel();
        self.0
            .try_send(Job {
                state: Arc::downgrade(state),
                wav,
                lang: voice::normalize_stt_lang(lang),
                reply,
            })
            .map_err(|_| VoiceError::unavailable("DICTATION_BUSY", "本地听写繁忙，请稍后重试。"))?;
        result
            .await
            .map_err(|_| VoiceError::unavailable("DICTATION_STOPPED", "本地听写已停止。"))?
    }
}

async fn recognize(
    state: &GatewayState,
    resident: &mut Option<Resident>,
    wav: Option<&[u8]>,
    lang: &'static str,
) -> Transcript {
    // Re-check after queueing and again before any fallback. Mode can change at runtime.
    if state.is_isolated() {
        return Err(isolated());
    }
    let runtime = voice::find_stt_runtime_inner(&state.data_root_dir, &state.models_dir, false)
        .ok_or_else(|| {
            VoiceError::unavailable(
                "SENSEVOICE_NOT_INSTALLED",
                "请在「模型管理」安装离线语音识别模型。",
            )
        })?;
    let key = WorkerKey::new(&runtime.layout, lang);
    if state.is_isolated() {
        return Err(isolated());
    }
    let cached = resident.take();
    if let Some(key) = key {
        if let Some((worker, text)) = run_worker(cached, key, wav.map(|audio| &audio[44..])).await {
            *resident = Some(worker);
            return Ok((runtime.engine_id, text));
        }
        if wav.is_none() {
            return Err(VoiceError::unavailable(
                "DICTATION_PREPARE_FAILED",
                "本地听写模型预热失败。",
            ));
        }
    } else {
        drop(cached);
    }
    if state.is_isolated() {
        return Err(isolated());
    }
    // Unbundled CLI runtimes only need discovery. No decoding.
    let Some(wav) = wav else {
        return Ok((runtime.engine_id, String::new()));
    };
    cli(&runtime, lang, wav)
        .await
        .map(|text| (runtime.engine_id, text))
}

// Models may be replaced by a new download at the same path.
#[derive(PartialEq)]
struct WorkerKey {
    bundle: PathBuf,
    layout: SttModelLayout,
    modified: Vec<SystemTime>,
    lang: &'static str,
}

const NODE: &str = if cfg!(windows) { "node.exe" } else { "node" };
const SCRIPT: &str = "chat-dictation.cjs";

fn bundle_dir(exe_dir: &Path) -> Option<PathBuf> {
    // No dev-server paths, user-selected web directories, PATH or Node overrides.
    let roots = [
        exe_dir.join("../Resources"),
        exe_dir.to_owned(),
        exe_dir.join("resources"),
    ];
    roots.into_iter().find_map(|root| {
        let dir = root.join("web-standalone");
        if root.is_symlink() || dir.is_symlink() {
            return None;
        }
        for name in [NODE, SCRIPT] {
            let path = dir.join(name);
            if !path.is_file() || path.is_symlink() {
                return None;
            }
        }
        Some(dir)
    })
}

impl WorkerKey {
    fn new(layout: &SttModelLayout, lang: &'static str) -> Option<Self> {
        let exe = std::env::current_exe().ok()?;
        let bundle = bundle_dir(exe.parent()?)?;
        let (files, lang) = match layout {
            SttModelLayout::SenseVoice { model, tokens } => (vec![model, tokens], lang),
            // Qwen auto-detects language. A change from chat to recording
            // must not reload the same 1 GB model.
            SttModelLayout::Qwen3Asr {
                conv_frontend,
                encoder,
                decoder,
                tokenizer_dir,
            } => (vec![conv_frontend, encoder, decoder, tokenizer_dir], "auto"),
        };
        Some(Self {
            bundle,
            layout: layout.clone(),
            modified: files
                .into_iter()
                .map(|file| file.metadata()?.modified())
                .collect::<std::io::Result<_>>()
                .ok()?,
            lang,
        })
    }

    fn spawn(self) -> Option<Resident> {
        let mut cmd = Command::new(self.bundle.join(NODE));
        cmd.current_dir(&self.bundle).arg(self.bundle.join(SCRIPT));
        match &self.layout {
            SttModelLayout::SenseVoice { model, tokens } => {
                cmd.arg(model).arg(tokens).arg(self.lang);
            }
            SttModelLayout::Qwen3Asr {
                conv_frontend,
                encoder,
                decoder,
                tokenizer_dir,
            } => {
                cmd.arg("qwen3-asr")
                    .arg(conv_frontend)
                    .arg(encoder)
                    .arg(decoder)
                    .arg(tokenizer_dir);
            }
        }
        cmd.env_remove("NODE_OPTIONS")
            .env_remove("NODE_PATH")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        Some(Resident {
            child: cmd.spawn().ok()?,
            key: self,
        })
    }
}

struct Resident {
    child: Child,
    key: WorkerKey,
}

impl Resident {
    async fn exchange(&mut self, pcm: Option<&[u8]>) -> Option<String> {
        let line = match pcm {
            Some(audio) => format!("{{\"audio\":\"{}\"}}\n", STANDARD.encode(audio)),
            None => "{\"prepare\":true}\n".to_string(),
        };
        self.child
            .stdin
            .as_mut()?
            .write_all(line.as_bytes())
            .await
            .ok()?;
        let mut response = Vec::new();
        BufReader::new(self.child.stdout.as_mut()?.take(64 * 1024))
            .read_until(b'\n', &mut response)
            .await
            .ok()?;
        if response.last() != Some(&b'\n') {
            return None;
        }
        let reply: serde_json::Value = serde_json::from_slice(&response).ok()?;
        if reply.get("error").is_some() {
            return None;
        }
        let text = reply.get("text")?.as_str()?;
        if pcm.is_none() && !text.is_empty() {
            return None;
        }
        Some(voice::strip_sensevoice_tags(text))
    }
}

async fn run_worker(
    cached: Option<Resident>,
    key: WorkerKey,
    pcm: Option<&[u8]>,
) -> Option<(Resident, String)> {
    let qwen = matches!(key.layout, SttModelLayout::Qwen3Asr { .. });
    let (mut worker, seconds) = match cached {
        Some(worker) if worker.key == key => (worker, if qwen { 24 } else { 8 }),
        other => {
            drop(other);
            (key.spawn()?, if qwen { 60 } else { 25 })
        }
    };
    let text = timeout(Duration::from_secs(seconds), worker.exchange(pcm))
        .await
        .ok()??;
    Some((worker, text))
}

// The sherpa CLI requires a file name. Remove the private file on every exit,
// including timeout, cancellation or a failed write. The resident path never writes audio.
struct TempWav(PathBuf);
impl Drop for TempWav {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

async fn cli(runtime: &SttRuntime, lang: &str, wav: &[u8]) -> Result<String, VoiceError> {
    let failed =
        || VoiceError::execution("DICTATION_FAILED", "本地听写失败，请检查离线语音识别模型。");
    let path = std::env::temp_dir().join(format!("wsx-dictation-{}.wav", uuid::Uuid::new_v4()));
    let mut options = fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&path).map_err(|_| failed())?;
    let temp = TempWav(path);
    let write = file.write_all(wav);
    drop(file);
    write.map_err(|_| failed())?;
    let mut command = Command::from(voice::sherpa_command(
        &runtime.bin_path,
        &runtime.layout,
        lang,
        &temp.0,
    ));
    let output = timeout(Duration::from_secs(12), command.kill_on_drop(true).output())
        .await
        .map_err(|_| VoiceError::unavailable("DICTATION_TIMEOUT", "本地听写超时，请重试。"))?
        .map_err(|_| failed())?;
    if !output.status.success() {
        return Err(failed());
    }
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    Ok(voice::parse_sherpa_output(&combined, &temp.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_canonical_bounded_mono_pcm16_is_admitted() {
        let wav = voice::wrap_pcm16_16k_mono(&[1, 2, 3, 4]);
        validate_wav(&wav).unwrap();
        for index in [0, 4, 8, 16, 20, 22, 24, 32, 34, 36, 40] {
            let mut broken = wav.clone();
            broken[index] ^= 1;
            assert!(validate_wav(&broken).is_err());
        }
        assert!(validate_wav(&[]).is_err());
        assert!(validate_wav(&voice::wrap_pcm16_16k_mono(&[1])).is_err());
        assert_eq!(
            validate_wav(&vec![0; voice::CHUNK_PCM16_16K_BYTES + 46])
                .unwrap_err()
                .code,
            "AUDIO_TOO_LARGE"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn resident_exchanges_pcm_reuses_only_matching_models_and_drops_bad_replies() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let root = std::env::temp_dir().join(format!("wsx-worker-{}", uuid::Uuid::new_v4()));
        let bundle = root.join("web-standalone");
        fs::create_dir_all(&bundle).unwrap();
        let node = bundle.join(NODE);
        let script = bundle.join(SCRIPT);
        fs::write(&script, b"").unwrap();
        symlink(&script, &node).unwrap();
        assert!(bundle_dir(&root).is_none());
        fs::remove_file(&node).unwrap();
        fs::write(
            &node,
            r#"#!/bin/sh
n=0
while IFS= read -r line; do
    n=$((n + 1))
    if [ "$line" = '{"prepare":true}' ]; then
        echo '{"text":""}'
    elif [ "$line" = '{"audio":"AQI="}' ]; then
        printf '{"text":"<|test|>%s/%s/%s"}\n' "$2" "$4" "$n"
    else
        echo '{"error":"invalid"}'
    fi
done
"#,
        )
        .unwrap();
        fs::set_permissions(&node, fs::Permissions::from_mode(0o700)).unwrap();
        let key = |model: &str, lang| WorkerKey {
            bundle: bundle_dir(&root).unwrap(),
            layout: SttModelLayout::SenseVoice {
                model: model.into(),
                tokens: "tokens".into(),
            },
            modified: vec![SystemTime::UNIX_EPOCH; 2],
            lang,
        };
        let (warm, receipt) = run_worker(None, key("first", "zh"), None).await.unwrap();
        assert!(receipt.is_empty());
        let mut cached = Some(warm);
        for (model, lang, expected) in [
            ("first", "zh", "first/zh/2"),
            ("first", "zh", "first/zh/3"),
            ("first", "en", "first/en/1"),
            ("second", "en", "second/en/1"),
        ] {
            let (worker, text) = run_worker(cached, key(model, lang), Some(&[1, 2]))
                .await
                .unwrap();
            assert_eq!(text, expected);
            cached = Some(worker);
        }
        assert!(run_worker(cached, key("second", "en"), Some(&[0, 0]))
            .await
            .is_none());
        fs::remove_dir_all(root).unwrap();
    }
}
