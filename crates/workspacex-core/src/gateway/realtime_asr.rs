//! Local branch of desktop realtime ASR.
use std::sync::Arc;

use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Path, State, WebSocketUpgrade};
use axum::response::{IntoResponse, Response};
use axum::Json;
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::GatewayState;
use crate::{local_api, voice};

const UNAVAILABLE: &str = "ASR_PROVIDER_UNAVAILABLE";
const STORAGE_ERROR: &str = "FINISH_TIMEOUT";

pub(super) async fn issue_local_realtime_asr_ticket(Path(session_id): Path<String>) -> Json<Value> {
    // A reservation may be abandoned before the websocket opens. Only start
    // the recording after the local recognizer is available and the client starts.
    let capture_id = format!("cap-{}", Uuid::new_v4().simple());
    Json(json!({
        "captureId": capture_id,
        "ticket": format!("local-asr-{}", Uuid::new_v4().simple()),
        "expiresAt": local_api::iso8601_after_secs(600),
        "websocketPath": format!("/recording/realtime-asr/sessions/{session_id}/captures/{capture_id}/stream")
    }))
}

pub(super) struct ActiveRecording {
    capture_id: String,
    prior_duration_ms: u64,
}

enum Change<'a> {
    Start,
    Segment(&'a str),
    Finish { failed: bool },
}

// A reconnected client can already be recording when its previous socket
// closes or the old startup cancellation POST arrives. Scope writes to the
// active capture, keeping the private ID out of the strict detail response.
fn update_recording(
    state: &GatewayState,
    session_id: &str,
    capture_id: Option<&str>,
    elapsed_ms: u64,
    change: Change<'_>,
) -> Result<Option<Value>, &'static str> {
    let mut active = state.active_recordings.lock().map_err(|_| STORAGE_ERROR)?;
    let conn = state
        .local_workspace
        .conn
        .lock()
        .map_err(|_| STORAGE_ERROR)?;
    let raw: Option<String> = conn
        .query_row(
            "SELECT record_json FROM local_realtime_transcriptions WHERE session_id = ?1",
            [session_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| STORAGE_ERROR)?;
    let Some(raw) = raw else {
        // There is no local transcript row for a cloud-owned session.
        active.remove(session_id);
        return Ok(None);
    };
    let mut rec: Value = serde_json::from_str(&raw).map_err(|_| STORAGE_ERROR)?;
    let duration = rec["durationMs"].as_u64().unwrap_or(0);
    let current = active.get(session_id);
    if !matches!(change, Change::Start)
        && capture_id.is_some_and(|id| current.is_none_or(|owner| owner.capture_id != id))
    {
        return if matches!(change, Change::Finish { .. }) {
            Ok(Some(rec))
        } else {
            Err("TICKET_EXPIRED")
        };
    }
    match change {
        Change::Start => rec["status"] = json!("recording"),
        Change::Segment(text) => {
            let content = rec["content"].as_str().unwrap_or("");
            rec["content"] = if content.is_empty() {
                json!(text)
            } else {
                json!(format!("{content}\n{text}"))
            };
        }
        Change::Finish { failed } => {
            rec["status"] = if failed {
                json!("failed")
            } else {
                json!("idle")
            };
        }
    }
    if let Some(owner) = current {
        rec["durationMs"] = json!(duration.max(owner.prior_duration_ms.saturating_add(elapsed_ms)));
    }
    let now = local_api::now_iso8601();
    rec["updatedAt"] = json!(now);
    conn.execute(
        "UPDATE local_realtime_transcriptions SET record_json = ?1, updated_at = ?2 WHERE session_id = ?3",
        params![rec.to_string(), now, session_id],
    ).map_err(|_| STORAGE_ERROR)?;
    match change {
        Change::Start => {
            active.insert(
                session_id.to_owned(),
                ActiveRecording {
                    capture_id: capture_id.ok_or("PROTOCOL_ERROR")?.to_owned(),
                    prior_duration_ms: duration,
                },
            );
        }
        Change::Finish { .. } => {
            active.remove(session_id);
        }
        Change::Segment(_) => {}
    }
    Ok(Some(rec))
}

pub(crate) fn stop_local_recording(
    state: &GatewayState,
    session_id: &str,
    capture_id: Option<&str>,
) -> Result<Option<Value>, &'static str> {
    update_recording(
        state,
        session_id,
        capture_id,
        0,
        Change::Finish { failed: false },
    )
}

pub(super) async fn ws_local_realtime_asr(
    Path((session_id, capture_id)): Path<(String, String)>,
    State(state): State<Arc<GatewayState>>,
    ws: WebSocketUpgrade,
) -> Response {
    ws.on_upgrade(move |mut socket| async move {
        let mut capture = Capture {
            state: &state,
            session_id: &session_id,
            id: &capture_id,
            pcm_bytes: 0,
            started: false,
        };
        let mut result = capture.receive(&mut socket).await;
        if capture.started {
            if let Err(reason) = capture.persist(Change::Finish {
                failed: result.is_err(),
            }) {
                result = Err(reason);
            }
        }
        let event = match result {
            Ok(()) => json!({ "type":"completed", "captureId":capture_id }),
            Err(reason) => json!({ "type":"error", "captureId":capture_id, "reason":reason }),
        };
        let _ = send(&mut socket, event).await;
    })
    .into_response()
}

async fn send(socket: &mut WebSocket, event: Value) -> Result<(), &'static str> {
    socket
        .send(Message::Text(event.to_string().into()))
        .await
        .map_err(|_| UNAVAILABLE)
}

struct Capture<'a> {
    state: &'a Arc<GatewayState>,
    session_id: &'a str,
    id: &'a str,
    pcm_bytes: u64,
    started: bool,
}

// Offline recognizers can invent words on silence. Check short windows so
// pauses don't dilute quiet speech, and ignore constant microphone DC bias.
fn has_audio_signal(pcm: &[u8]) -> bool {
    const FRAME_BYTES: usize = 320 * 2; // 20 ms of 16 kHz mono PCM16
    const MIN_RMS: i64 = 16; // about -66 dBFS
    let mut active_frames = 0;
    for frame in pcm.chunks_exact(FRAME_BYTES) {
        let mut sum = 0i64;
        let mut squares = 0i64;
        for pair in frame.chunks_exact(2) {
            let sample = i64::from(i16::from_le_bytes([pair[0], pair[1]]));
            sum += sample;
            squares += sample * sample;
        }
        let n = (FRAME_BYTES / 2) as i64;
        if squares * n - sum * sum > (MIN_RMS * n).pow(2) {
            active_frames += 1;
            if active_frames >= 2 {
                return true;
            }
        }
    }
    false
}

impl Capture<'_> {
    fn persist(&self, change: Change<'_>) -> Result<(), &'static str> {
        update_recording(
            self.state,
            self.session_id,
            Some(self.id),
            self.pcm_bytes / 32,
            change,
        )?;
        Ok(())
    }

    fn runtime(&self) -> Result<voice::SttRuntime, &'static str> {
        voice::find_stt_runtime_inner(
            &self.state.data_root_dir,
            &self.state.models_dir,
            self.state.is_isolated(),
        )
        .ok_or("ASR_NOT_CONFIGURED")
    }

    async fn receive(&mut self, socket: &mut WebSocket) -> Result<(), &'static str> {
        const CHUNK_BYTES: usize = 96_000; // 3s of 16 kHz mono PCM16
        let mut pcm = Vec::with_capacity(CHUNK_BYTES + 8192);
        let mut start_ms = 0;
        let mut ordinal = 0u64;
        while let Some(Ok(msg)) = socket.recv().await {
            let stopping = match msg {
                Message::Text(txt) => {
                    let parsed: Value = serde_json::from_str(&txt).map_err(|_| "PROTOCOL_ERROR")?;
                    match parsed["type"].as_str() {
                        Some("start") if !self.started => {
                            self.runtime()?;
                            self.persist(Change::Start)?;
                            self.started = true;
                            send(socket, json!({"type":"ready","captureId":self.id})).await?;
                            continue;
                        }
                        Some("stop") if self.started => {
                            send(socket, json!({"type":"stopping","captureId":self.id})).await?;
                            true
                        }
                        _ => return Err("PROTOCOL_ERROR"),
                    }
                }
                Message::Binary(bytes) if self.started => {
                    pcm.extend_from_slice(&bytes);
                    self.pcm_bytes += bytes.len() as u64;
                    if pcm.len() < CHUNK_BYTES {
                        continue;
                    }
                    false
                }
                Message::Binary(_) => return Err("PROTOCOL_ERROR"),
                Message::Close(_) => break,
                _ => continue,
            };
            let end_ms = self.pcm_bytes / 32;
            if pcm.len() >= 3200 && has_audio_signal(&pcm) {
                // Isolated profiles can only run their own local CLI. Installed
                // clients reuse the bounded offline worker across audio windows.
                let text = if self.state.is_isolated() {
                    voice::transcribe_local_pcm(self.runtime()?, &pcm, "auto").await
                } else {
                    let wav = voice::wrap_pcm16_16k_mono(&pcm);
                    self.state
                        .chat_dictation
                        .submit(self.state, Some(wav.into()), "auto")
                        .await
                        .map(|(_, text)| text)
                }
                .map_err(|_| UNAVAILABLE)?;
                let text = text.trim();
                if !text.is_empty() {
                    self.persist(Change::Segment(text))?;
                    ordinal += 1;
                    send(
                        socket,
                        json!({
                            "type": "final", "captureId": self.id,
                            "segmentId": format!("seg-{}-{ordinal}", self.id),
                            "ordinal": ordinal, "text": text, "startMs": start_ms, "endMs": end_ms
                        }),
                    )
                    .await?;
                }
            }
            if stopping {
                return Ok(());
            }
            pcm.clear();
            start_ms = end_ms;
        }
        Err(UNAVAILABLE)
    }
}
