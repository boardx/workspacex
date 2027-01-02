//! Session-scoped, one-shot confirmation of a pending AIDT cloud plan.
//! No thread identifiers, credentials, or plan contents are persisted.
use crate::gateway::{has_real_cloud_bearer_token, GatewayState};
use axum::{
    extract::State,
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Clone, Serialize)]
struct Proposal {
    id: String,
    steps: Vec<String>,
    constraints: Vec<String>,
}
struct Pending {
    owner: String,
    plan: Proposal,
    send: oneshot::Sender<bool>,
}
static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

struct Guard(String);
impl Drop for Guard {
    fn drop(&mut self) {
        if let Ok(mut slot) = PENDING.lock() {
            if slot.as_ref().is_some_and(|p| p.plan.id == self.0) {
                slot.take();
            }
        }
    }
}

pub(super) async fn ask(
    auth: &str,
    steps: Vec<String>,
    constraints: Vec<String>,
) -> Result<bool, &'static str> {
    if steps.is_empty() || steps.iter().any(|s| s.trim().is_empty()) {
        return Err("CLOUD_PLAN_INVALID");
    }
    let id = Uuid::new_v4().to_string();
    let (send, receive) = oneshot::channel();
    {
        let mut slot = PENDING.lock().map_err(|_| "CLOUD_PLAN_UNAVAILABLE")?;
        if slot.is_some() {
            return Err("CLOUD_PLAN_BUSY");
        }
        *slot = Some(Pending {
            owner: crate::updater::sha256_hex(auth.as_bytes()),
            plan: Proposal {
                id: id.clone(),
                steps,
                constraints,
            },
            send,
        });
    }
    let _guard = Guard(id);
    tokio::time::timeout(Duration::from_secs(100), receive)
        .await
        .map_err(|_| "CLOUD_PLAN_TIMEOUT")?
        .map_err(|_| "CLOUD_PLAN_CANCELLED")
}

async fn owner(state: &GatewayState, headers: &HeaderMap) -> Result<String, StatusCode> {
    let account = state.runtime_mode.read().await;
    if state.is_strict_offline()
        || !account.is_official_cloud_origin()
        || !has_real_cloud_bearer_token(headers)
        || !account.permits_session(headers)
    {
        return Err(StatusCode::UNAUTHORIZED);
    }
    Ok(crate::updater::sha256_hex(
        headers[header::AUTHORIZATION].as_bytes(),
    ))
}
fn visible(owner: &str) -> Option<Proposal> {
    PENDING
        .lock()
        .ok()?
        .as_ref()
        .filter(|p| p.owner == owner)
        .map(|p| p.plan.clone())
}
pub(crate) async fn current(
    State(state): State<Arc<GatewayState>>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    let key = owner(&state, &headers).await?;
    Ok(match visible(&key) {
        Some(plan) => ([(header::CACHE_CONTROL, "no-store")], Json(plan)).into_response(),
        None => StatusCode::NO_CONTENT.into_response(),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Choice {
    Once,
    Deny,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Answer {
    id: String,
    decision: Choice,
}
fn resolve(owner: &str, answer: Answer) -> StatusCode {
    let Ok(mut slot) = PENDING.lock() else {
        return StatusCode::SERVICE_UNAVAILABLE;
    };
    if !slot
        .as_ref()
        .is_some_and(|p| p.owner == owner && p.plan.id == answer.id)
    {
        return StatusCode::CONFLICT;
    }
    match slot.take() {
        Some(p) => {
            if p.send.send(matches!(answer.decision, Choice::Once)).is_ok() {
                StatusCode::NO_CONTENT
            } else {
                StatusCode::CONFLICT
            }
        }
        None => StatusCode::CONFLICT,
    }
}
pub(crate) async fn respond(
    State(state): State<Arc<GatewayState>>,
    headers: HeaderMap,
    Json(answer): Json<Answer>,
) -> Result<StatusCode, StatusCode> {
    Ok(resolve(&owner(&state, &headers).await?, answer))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn requires_same_session_explicit_matching_decision_and_cleans_up() {
        let key = crate::updater::sha256_hex(b"synthetic");
        let task = || tokio::spawn(ask("synthetic", vec!["review".into()], vec![]));
        for allow in [false, true] {
            let result = task();
            tokio::task::yield_now().await;
            let p = visible(&key).unwrap();
            assert!(visible("other").is_none());
            let yes = || Answer {
                id: p.id.clone(),
                decision: Choice::Once,
            };
            assert_eq!(resolve("other", yes()), StatusCode::CONFLICT);
            assert_eq!(
                resolve(
                    &key,
                    Answer {
                        id: "old".into(),
                        decision: Choice::Once
                    }
                ),
                StatusCode::CONFLICT
            );
            assert!(!result.is_finished());
            assert_eq!(
                resolve(
                    &key,
                    Answer {
                        id: p.id.clone(),
                        decision: if allow { Choice::Once } else { Choice::Deny }
                    }
                ),
                StatusCode::NO_CONTENT
            );
            assert_eq!(result.await.unwrap(), Ok(allow));
            assert_eq!(resolve(&key, yes()), StatusCode::CONFLICT);
        }
        let t = task();
        tokio::task::yield_now().await;
        t.abort();
        let _ = t.await;
        assert!(visible(&key).is_none());
        assert!(serde_json::from_str::<Answer>(r#"{"id":"1","decision":"forever"}"#).is_err());
    }
}
