use super::GatewayState;
use crate::voice;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;
use std::sync::Arc;

#[derive(serde::Deserialize)]
pub(super) struct LocalTtsRequest {
    text: String,
    #[serde(default, alias = "voice")]
    speaker: Option<String>,
    #[serde(default)]
    trial: bool,
}

pub(super) async fn synthesize(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<LocalTtsRequest>,
) -> Response {
    let text = body.text;
    let speaker = body.speaker.unwrap_or_else(|| "vivian".to_string());
    let root_dir = state.data_root_dir.clone();
    let models_dir = state.models_dir.clone();
    let isolated = state.is_isolated();
    let trial = body.trial;

    let res = tokio::task::spawn_blocking(move || {
        if trial {
            voice::trial_local_speech(&root_dir, &models_dir, &text, &speaker, isolated)
        } else {
            voice::synthesize_local_speech(&root_dir, &models_dir, &text, &speaker)
                .map(|audio| (voice::TTS_ENGINE_ID, audio))
        }
    })
    .await;

    match res {
        Ok(Ok((engine, audio_b64))) => {
            let mut reply = json!({
                "ok": true,
                "engine": engine,
                "audioBase64": audio_b64,
                "mimeType": "audio/wav",
            });
            if trial {
                reply["trial"] = true.into();
            }
            Json(reply).into_response()
        }
        Ok(Err(err)) => {
            let status = if err.is_unavailable {
                StatusCode::SERVICE_UNAVAILABLE
            } else if err.code == "EMPTY_TEXT" {
                StatusCode::BAD_REQUEST
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            let mut reply = json!({
                "ok": false,
                "code": err.code,
                "error": err.message,
            });
            if !trial {
                reply["engine"] = voice::TTS_ENGINE_ID.into();
            }
            (status, Json(reply)).into_response()
        }
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "ok": false,
                "code": "TTS_JOIN_ERROR",
                "error": format!("TTS 任务执行异常: {e}"),
            })),
        )
            .into_response(),
    }
}
