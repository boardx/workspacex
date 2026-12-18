//! Local Desktop Chat Attachments + On-Device PDF/Office/Image OCR + Auto-KG Ingestion (`R02-02/11`).
//!
//! Implements the full `/chat/threads/:threadId/attachments*` contract against SQLite so both
//! the bottom Chat Composer (`TC-S1-05`) and the Right-Panel `+` Direct Upload (`TC-S1-30` / `UB-47`)
//! work 100% offline with immediate text/OCR extraction and Local Knowledge Graph ingestion.

use std::sync::Arc;

use axum::body::Body;
use axum::extract::{FromRequest, Multipart, Request};
use axum::http::{header, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::copilot_stream::attachment_extract::extract_document_text_from_bytes;
use crate::gateway::GatewayState;
use crate::local_api::{json_err, now_iso8601};
use crate::local_kg_engine::apply_extracted_knowledge;
use crate::local_kg_governor::extract_deterministic_rules;

const MAX_UPLOAD_BYTES: usize = 25 * 1024 * 1024;

pub(crate) fn init_attachment_table(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS local_chat_attachments (
            attachment_id TEXT PRIMARY KEY,
            thread_id TEXT NOT NULL,
            filename TEXT NOT NULL,
            mime TEXT NOT NULL,
            bytes INTEGER NOT NULL,
            sha256 TEXT NOT NULL,
            raw_blob BLOB,
            extraction_status TEXT NOT NULL DEFAULT 'pending',
            extraction_error TEXT,
            extracted_text TEXT NOT NULL DEFAULT '',
            kg_claims_ingested INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_local_chat_attachments_thread
            ON local_chat_attachments(thread_id, created_at DESC);",
    )
    .map_err(|e| format!("init local_chat_attachments failed: {e}"))
}

fn infer_mime(filename: &str, declared: &str) -> String {
    let trimmed = declared.trim().to_ascii_lowercase();
    if !trimmed.is_empty() && trimmed != "application/octet-stream" {
        return trimmed;
    }
    let lower = filename.to_ascii_lowercase();
    if lower.ends_with(".pdf") {
        "application/pdf"
    } else if lower.ends_with(".md") || lower.ends_with(".markdown") {
        "text/markdown"
    } else if lower.ends_with(".csv") {
        "text/csv"
    } else if lower.ends_with(".json") {
        "application/json"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".docx") {
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    } else if lower.ends_with(".xlsx") {
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    } else if lower.ends_with(".pptx") {
        "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    } else {
        "text/plain"
    }
    .to_string()
}

fn is_corrupt_pdf(mime: &str, filename: &str, bytes: &[u8]) -> bool {
    let is_pdf = mime == "application/pdf" || filename.to_ascii_lowercase().ends_with(".pdf");
    if !is_pdf {
        return false;
    }
    if bytes.len() < 32 || !bytes.starts_with(b"%PDF-") {
        return true;
    }
    let tail_start = bytes.len().saturating_sub(1024);
    let tail = String::from_utf8_lossy(&bytes[tail_start..]);
    !tail.contains("%%EOF") && !String::from_utf8_lossy(bytes).contains("endobj")
}

async fn try_ollama_vision_ocr(state: &GatewayState, mime: &str, bytes: &[u8]) -> Option<String> {
    if state.is_isolated() || !mime.starts_with("image/") || bytes.len() > 8 * 1024 * 1024 {
        return None;
    }
    let ollama_base = state.resolve_ollama_base_url().ok()?;
    let b64 = BASE64_STANDARD.encode(bytes);
    let resp = state
        .client
        .post(format!("{ollama_base}/api/chat"))
        .timeout(std::time::Duration::from_secs(15))
        .json(&json!({
            "model": crate::models::RECOMMENDED_LOCAL_MODEL,
            "stream": false,
            "think": false,
            "messages": [{
                "role": "user",
                "content": "请精准转录提取图片中的全部文字与关键信息，只输出提取出的原文，不要多余解释。",
                "images": [b64]
            }]
        }))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let val: Value = resp.json().await.ok()?;
    val.get("message")
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn format_attachment_json(
    id: &str,
    filename: &str,
    mime: &str,
    bytes: i64,
    status: &str,
    err: Option<&str>,
    extracted_text: &str,
    kg_claims: i64,
    created_at: &str,
) -> Value {
    let excerpt: Option<String> = if !extracted_text.trim().is_empty() {
        Some(extracted_text.trim().chars().take(1200).collect())
    } else {
        None
    };
    json!({
        "id": id,
        "filename": filename,
        "mime": mime,
        "bytes": bytes,
        "createdAt": created_at,
        "extractionStatus": status,
        "extractionError": err,
        "extractedExcerpt": excerpt,
        "kgClaimsIngested": kg_claims
    })
}

/// Fetches extracted texts for specified `attachment_ids` OR recent attachments on `thread_id`
/// so `copilot_stream` automatically grounds local/cloud answers in uploaded files!
pub(crate) fn load_thread_attachment_grounding(
    conn: &Connection,
    thread_id: &str,
    attachment_ids: &[String],
) -> Vec<(String, String)> {
    if !thread_id.trim().is_empty() && thread_id != "draft-current-chat" {
        let _ = conn.execute(
            "UPDATE local_chat_attachments SET thread_id = ?1 WHERE thread_id = 'draft-current-chat'",
            params![thread_id],
        );
        let _ = conn.execute(
            "UPDATE local_kg_claims SET scope_id = ?1 WHERE scope_kind = 'chat_session' AND scope_id = 'draft-current-chat'",
            params![thread_id],
        );
        let _ = conn.execute(
            "UPDATE local_kg_objects SET scope_id = ?1 WHERE scope_kind = 'chat_session' AND scope_id = 'draft-current-chat'",
            params![thread_id],
        );
        let _ = conn.execute(
            "UPDATE local_kg_edges SET scope_id = ?1 WHERE scope_kind = 'chat_session' AND scope_id = 'draft-current-chat'",
            params![thread_id],
        );
    }
    let mut out = Vec::new();
    if !attachment_ids.is_empty() {
        for aid in attachment_ids {
            if let Ok(Some((fname, txt))) = conn
                .query_row(
                    "SELECT filename, extracted_text FROM local_chat_attachments WHERE attachment_id = ?1",
                    params![aid],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
                )
                .optional()
            {
                if !txt.trim().is_empty() {
                    out.push((fname, txt));
                }
            }
        }
    }
    if out.is_empty() && !thread_id.trim().is_empty() {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT filename, extracted_text FROM local_chat_attachments
             WHERE thread_id = ?1 AND extraction_status = 'extracted'
             ORDER BY created_at DESC LIMIT 5",
        ) {
            if let Ok(rows) = stmt.query_map(params![thread_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            }) {
                for (fname, txt) in rows.flatten() {
                    if !txt.trim().is_empty() {
                        out.push((fname, txt));
                    }
                }
            }
        }
    }
    out
}

pub(crate) async fn handle_attachment_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    segs: &[&str],
    req: Request,
) -> Option<Response> {
    // `/chat/threads/:threadId/attachments[/:attachmentId[/extraction|content]]`
    if segs.len() < 4 || segs[0] != "chat" || segs[1] != "threads" || segs[3] != "attachments" {
        return None;
    }
    let thread_id = segs[2];

    // GET /chat/threads/:threadId/attachments
    if *method == Method::GET && segs.len() == 4 {
        let mut items = Vec::new();
        if let Ok(conn) = state.local_workspace.conn.lock() {
            if let Ok(mut stmt) = conn.prepare(
                "SELECT attachment_id, filename, mime, bytes, extraction_status, extraction_error,
                        extracted_text, kg_claims_ingested, created_at
                 FROM local_chat_attachments WHERE thread_id = ?1 ORDER BY created_at DESC LIMIT 50",
            ) {
                if let Ok(rows) = stmt.query_map(params![thread_id], |r| {
                    Ok(format_attachment_json(
                        &r.get::<_, String>(0)?,
                        &r.get::<_, String>(1)?,
                        &r.get::<_, String>(2)?,
                        r.get::<_, i64>(3)?,
                        &r.get::<_, String>(4)?,
                        r.get::<_, Option<String>>(5)?.as_deref(),
                        &r.get::<_, String>(6)?,
                        r.get::<_, i64>(7)?,
                        &r.get::<_, String>(8)?,
                    ))
                }) {
                    items = rows.flatten().collect();
                }
            }
        }
        return Some(Json(json!({ "items": items })).into_response());
    }

    // POST /chat/threads/:threadId/attachments (multipart/form-data)
    if *method == Method::POST && segs.len() == 4 {
        let mut multipart = match Multipart::from_request(req, state).await {
            Ok(m) => m,
            Err(e) => {
                return Some(json_err(
                    StatusCode::BAD_REQUEST,
                    "INVALID_MULTIPART",
                    &format!("invalid multipart upload: {e}"),
                ))
            }
        };

        let mut file_name = "upload.bin".to_string();
        let mut content_type = "application/octet-stream".to_string();
        let mut raw_bytes: Option<Vec<u8>> = None;

        while let Ok(Some(field)) = multipart.next_field().await {
            if let Some(fname) = field.file_name() {
                if !fname.trim().is_empty() {
                    file_name = fname.trim().to_string();
                }
            }
            if let Some(ct) = field.content_type() {
                if !ct.trim().is_empty() {
                    content_type = ct.trim().to_string();
                }
            }
            match field.bytes().await {
                Ok(b) => {
                    if b.len() > MAX_UPLOAD_BYTES {
                        return Some(json_err(
                            StatusCode::PAYLOAD_TOO_LARGE,
                            "FILE_TOO_LARGE",
                            "File exceeds 25 MB limit",
                        ));
                    }
                    if raw_bytes.is_none() || !b.is_empty() {
                        raw_bytes = Some(b.to_vec());
                    }
                }
                Err(_) => {
                    return Some(json_err(
                        StatusCode::BAD_REQUEST,
                        "UPLOAD_READ_FAILED",
                        "Failed to read uploaded file stream",
                    ));
                }
            }
        }

        let Some(bytes) = raw_bytes else {
            return Some(json_err(
                StatusCode::BAD_REQUEST,
                "EMPTY_UPLOAD",
                "No file field present in multipart payload",
            ));
        };

        let mime = infer_mime(&file_name, &content_type);
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let sha256 = format!("{:x}", hasher.finalize());

        let (ext_status, ext_error, extracted_text) = if is_corrupt_pdf(&mime, &file_name, &bytes) {
            (
                "failed",
                Some("PDF 文件已损坏或结构不完整，无法提取文本".to_string()),
                String::new(),
            )
        } else {
            let doc = extract_document_text_from_bytes(&file_name, &mime, &bytes);
            if !doc.extracted_text.trim().is_empty() {
                ("extracted", None, doc.extracted_text)
            } else if mime.starts_with("image/") {
                if let Some(ocr_txt) = try_ollama_vision_ocr(state, &mime, &bytes).await {
                    ("extracted", None, ocr_txt)
                } else {
                    (
                        "extracted",
                        None,
                        format!("图片文件「{file_name}」（{} 字节）已就绪，可结合视觉模型分析。", bytes.len()),
                    )
                }
            } else if mime.starts_with("text/") || mime == "application/json" {
                let txt = String::from_utf8_lossy(&bytes).trim().to_string();
                if txt.is_empty() {
                    ("unsupported", None, String::new())
                } else {
                    ("extracted", None, txt)
                }
            } else if doc.is_scanned_pdf {
                (
                    "failed",
                    Some("扫描版 PDF 不含内嵌文字层，建议使用图片版面 OCR 解析".to_string()),
                    String::new(),
                )
            } else {
                ("unsupported", None, String::new())
            }
        };

        let att_id = format!("att-{}", Uuid::new_v4().simple());
        let now = now_iso8601();
        let mut kg_claims_written = 0i64;

        if let Ok(conn) = state.local_workspace.conn.lock() {
            if ext_status == "extracted" && !extracted_text.trim().is_empty() {
                let (ents, clms) = extract_deterministic_rules(&extracted_text);
                if !ents.is_empty() || !clms.is_empty() {
                    if let Ok(out) = apply_extracted_knowledge(
                        &conn,
                        "chat_session",
                        thread_id,
                        "attachment",
                        &att_id,
                        &file_name,
                        &extracted_text,
                        Some(&sha256),
                        true,
                        "model",
                        &ents,
                        &clms,
                        None,
                    ) {
                        kg_claims_written = out.claims_written as i64;
                    }
                }
            }
            let _ = conn.execute(
                "INSERT INTO local_chat_attachments (
                    attachment_id, thread_id, filename, mime, bytes, sha256, raw_blob,
                    extraction_status, extraction_error, extracted_text, kg_claims_ingested, created_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    att_id,
                    thread_id,
                    file_name,
                    mime,
                    bytes.len() as i64,
                    sha256,
                    bytes,
                    ext_status,
                    ext_error,
                    extracted_text,
                    kg_claims_written,
                    now
                ],
            );
        }

        let resp_json = format_attachment_json(
            &att_id,
            &file_name,
            &mime,
            bytes.len() as i64,
            ext_status,
            ext_error.as_deref(),
            &extracted_text,
            kg_claims_written,
            &now,
        );
        return Some((StatusCode::CREATED, Json(resp_json)).into_response());
    }

    // DELETE /chat/threads/:threadId/attachments/:attachmentId
    if *method == Method::DELETE && segs.len() == 5 {
        let att_id = segs[4];
        if let Ok(conn) = state.local_workspace.conn.lock() {
            let _ = conn.execute(
                "DELETE FROM local_chat_attachments WHERE attachment_id = ?1 AND thread_id = ?2",
                params![att_id, thread_id],
            );
        }
        return Some(StatusCode::NO_CONTENT.into_response());
    }

    // GET /chat/threads/:threadId/attachments/:attachmentId/extraction
    if *method == Method::GET && segs.len() == 6 && segs[5] == "extraction" {
        let att_id = segs[4];
        let found = state.local_workspace.conn.lock().ok().and_then(|conn| {
            conn.query_row(
                "SELECT extraction_status, extraction_error, extracted_text, kg_claims_ingested
                 FROM local_chat_attachments WHERE attachment_id = ?1",
                params![att_id],
                |r| {
                    let st: String = r.get(0)?;
                    let err: Option<String> = r.get(1)?;
                    let txt: String = r.get(2)?;
                    let kg: i64 = r.get(3)?;
                    let excerpt = (!txt.trim().is_empty())
                        .then(|| txt.trim().chars().take(1200).collect::<String>());
                    Ok(json!({
                        "id": att_id,
                        "extractionStatus": st,
                        "extractionError": err,
                        "extractedExcerpt": excerpt,
                        "kgClaimsIngested": kg
                    }))
                },
            )
            .optional()
            .ok()
            .flatten()
        });
        return match found {
            Some(v) => Some(Json(v).into_response()),
            None => Some(json_err(StatusCode::NOT_FOUND, "NOT_VISIBLE", "attachment not found")),
        };
    }

    // GET /chat/threads/:threadId/attachments/:attachmentId/content
    if *method == Method::GET && segs.len() == 6 && segs[5] == "content" {
        let att_id = segs[4];
        let found = state.local_workspace.conn.lock().ok().and_then(|conn| {
            conn.query_row(
                "SELECT mime, raw_blob FROM local_chat_attachments WHERE attachment_id = ?1",
                params![att_id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<Vec<u8>>>(1)?)),
            )
            .optional()
            .ok()
            .flatten()
        });
        return match found {
            Some((mime, Some(blob))) => Some(
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, mime)
                    .body(Body::from(blob))
                    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
            ),
            _ => Some(json_err(StatusCode::NOT_FOUND, "NOT_VISIBLE", "attachment content not found")),
        };
    }

    None
}
