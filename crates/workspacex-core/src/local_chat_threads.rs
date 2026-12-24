//! Local personal threads share one owner namespace across the REST and SSE routes.
use crate::local_api::json_err;
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

pub(super) const CAPABILITIES: [&str; 2] = ["thread.mutate", "composer.send"];

pub(crate) enum AccessError {
    Hidden,
    Archived,
    Unavailable,
}

impl IntoResponse for AccessError {
    fn into_response(self) -> Response {
        match self {
            Self::Hidden => StatusCode::NOT_FOUND.into_response(),
            Self::Archived => json_err(
                StatusCode::CONFLICT,
                "THREAD_ARCHIVED_READONLY",
                "thread is archived",
            ),
            Self::Unavailable => json_err(
                StatusCode::SERVICE_UNAVAILABLE,
                "AUTHZ_UNAVAILABLE",
                "local chat unavailable",
            ),
        }
    }
}

impl From<rusqlite::Error> for AccessError {
    fn from(_: rusqlite::Error) -> Self {
        Self::Unavailable
    }
}

pub(crate) struct Thread {
    pub(super) project: Option<String>,
    visibility: String,
    archived: bool,
    pub(super) version: i64,
    updated_at: String,
}

impl Thread {
    pub(crate) fn writable(&self) -> Result<(), AccessError> {
        if self.archived {
            Err(AccessError::Archived)
        } else {
            Ok(())
        }
    }
}

// A missing id can be claimed on first send. A different owner's id cannot.
pub(crate) fn lookup(
    conn: &Connection,
    id: &str,
    owner: &str,
) -> Result<Option<Thread>, AccessError> {
    let row = conn
        .query_row(
            "SELECT owner_id, project_id, visibility_scope, archived, version, updated_at
         FROM local_chat_threads WHERE thread_id = ?1",
            [id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    Thread {
                        project: r.get(1)?,
                        visibility: r.get(2)?,
                        archived: r.get(3)?,
                        version: r.get(4)?,
                        updated_at: r.get(5)?,
                    },
                ))
            },
        )
        .optional()?;
    match row {
        Some((stored, _)) if stored != owner => Err(AccessError::Hidden),
        Some((_, thread)) => Ok(Some(thread)),
        None => Ok(None),
    }
}

// Call with the workspace lock held. The row is available as soon as the
// first chat_thread_id event reaches the client, even during a slow inference.
pub(crate) fn open_for_send(
    conn: &Connection,
    id: &str,
    owner: &str,
    title: &str,
    now: &str,
) -> Result<(), AccessError> {
    if let Some(thread) = lookup(conn, id, owner)? {
        return thread.writable();
    }
    conn.execute(
        "INSERT INTO local_chat_threads (thread_id, project_id, title, pinned, version, visibility_scope, archived, created_at, updated_at, owner_id)
         VALUES (?1, NULL, ?2, 0, 1, 'private', 0, ?3, ?3, ?4)",
        params![id, title, now, owner],
    )?;
    Ok(())
}

/// Reuse the human message on retries. Local requests have no restorable
/// server run, even when inference ends without a reply.
pub(crate) fn save_question(
    conn: &Connection,
    thread_id: &str,
    owner: &str,
    client_id: uuid::Uuid,
    text: &str,
    now: &str,
) -> Result<String, AccessError> {
    let key = client_id.to_string();
    let existing: Option<String> = conn
        .query_row(
            "SELECT message_id FROM local_chat_messages WHERE thread_id = ?1
         AND json_extract(record_json, '$.authorKind') = 'human'
         AND json_extract(record_json, '$.clientMessageId') = ?2",
            params![thread_id, key],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(id) = existing {
        return Ok(id);
    }
    let id = format!("msg-{}", uuid::Uuid::new_v4().simple());
    let record = json!({
        "id": id, "authorKind": "human", "authorId": creator(owner),
        "agentId": null, "text": text, "clientMessageId": key,
        "agentRunId": null, "replyToMessageId": null, "createdAt": now,
    });
    conn.execute(
        "INSERT INTO local_chat_messages VALUES (?1,?2,?3,?4)",
        params![id, thread_id, record.to_string(), now],
    )?;
    Ok(id)
}

pub(super) fn messages(conn: &Connection, id: &str) -> Result<Vec<Value>, AccessError> {
    let mut stmt = conn.prepare(
        "SELECT record_json FROM local_chat_messages WHERE thread_id = ?1 ORDER BY created_at, rowid",
    )?;
    let rows = stmt.query_map([id], |row| row.get::<_, String>(0))?;
    rows.map(|row| serde_json::from_str(&row?).map_err(|_| AccessError::Unavailable))
        .collect()
}

pub(crate) fn creator(owner: &str) -> &str {
    if owner == "guest-local" {
        "guest-local-user"
    } else {
        owner.strip_prefix("user:").unwrap_or(owner)
    }
}

pub(super) fn detail(
    conn: &Connection,
    id: &str,
    owner: &str,
    project: Option<&str>,
) -> Result<Response, AccessError> {
    let thread = lookup(conn, id, owner)?.ok_or(AccessError::Hidden)?;
    // A real project needs its own role check. Never offer personal write
    // capabilities for it, including through a request that omits projectId.
    if project.is_some() || thread.project.is_some() {
        return Err(AccessError::Hidden);
    }
    let messages: Vec<_> = messages(conn, id)?
        .into_iter()
        .map(|m| {
            json!({
                "id": m["id"], "authorKind": m["authorKind"], "agentId": m["agentId"],
                "skill": null, "thinkingSummary": null, "badges": [], "citations": [],
                "toolCallSummary": null, "card": m["text"],
            })
        })
        .collect();
    let materials: usize = conn.query_row(
        "SELECT min(count(*), 50) FROM local_chat_attachments WHERE thread_id = ?1",
        [id],
        |r| r.get(0),
    )?;
    let right_tabs = ["transcript","execution","insight","artifact","material"].map(|tab| {
        json!({ "tab": tab, "count": if tab == "material" { materials } else { 0 }, "failed": false })
    });
    let capabilities: &[&str] = if thread.archived { &[] } else { &CAPABILITIES };
    Ok(([(header::CACHE_CONTROL, "private, no-store")], Json(json!({
        "thread": {
            "id": id, "projectId": null, "groupId": null, "phase": "research",
            "visibilityScope": thread.visibility, "archived": thread.archived,
            "version": thread.version, "lastActivityAt": thread.updated_at, "createdBy": creator(owner),
        },
        "messages": messages, "capabilities": capabilities, "rightTabs": right_tabs,
    }))).into_response())
}
