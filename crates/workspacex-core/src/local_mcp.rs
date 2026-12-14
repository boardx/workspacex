//! RT2-302: Local-MCP Bridge inside `workspacex-core`
//!
//! Exposes a sandboxed, `egressScope: "local"` MCP tool surface so the Desktop
//! Agent can invoke local knowledge search, OCR, and whiteboard evidence reads
//! even in `local-only` / airplane mode without a cloud backend.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::knowledge_store::{EvidenceSearchRequest, LocalKnowledgeStore};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpToolDescriptor {
    pub name: String,
    pub description: String,
    pub egress_scope: String,
    pub required_capability: Option<String>,
    pub input_schema: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpInvokeRequest {
    #[serde(alias = "name", alias = "tool_name")]
    pub tool_name: String,
    #[serde(default)]
    pub arguments: Value,
    #[serde(default = "default_security_mode")]
    pub security_mode: String,
}

fn default_security_mode() -> String {
    "local-only".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpInvokeResponse {
    pub ok: bool,
    pub tool_name: String,
    pub egress_scope: String,
    pub result: Option<Value>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
}

pub fn list_local_mcp_tools() -> Vec<LocalMcpToolDescriptor> {
    vec![
        LocalMcpToolDescriptor {
            name: "wx_local_knowledge_search".to_string(),
            description: "Search local SQLite/LanceDB multimodal evidence and notes (zero egress)."
                .to_string(),
            egress_scope: "local".to_string(),
            required_capability: Some("embedding.encode".to_string()),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "query": { "type": "string" },
                    "topK": { "type": "integer", "minimum": 1, "maximum": 50 }
                },
                "required": ["query"]
            }),
        },
        LocalMcpToolDescriptor {
            name: "wx_local_ocr".to_string(),
            description: "Extract structured text from a local whiteboard snapshot or image via PP-OCRv5 / Qwen3.5."
                .to_string(),
            egress_scope: "local".to_string(),
            required_capability: Some("document.ocr".to_string()),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "imagePath": { "type": "string" },
                    "language": { "type": "string" }
                },
                "required": ["imagePath"]
            }),
        },
        LocalMcpToolDescriptor {
            name: "wx_local_board_read".to_string(),
            description: "Read local whiteboard sticky notes and evidence items stored in the local workspace."
                .to_string(),
            egress_scope: "local".to_string(),
            required_capability: None,
            input_schema: json!({
                "type": "object",
                "properties": {
                    "boardId": { "type": "string" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100 }
                }
            }),
        },
    ]
}

pub fn invoke_local_mcp_tool(
    knowledge: &LocalKnowledgeStore,
    req: &LocalMcpInvokeRequest,
) -> LocalMcpInvokeResponse {
    match req.tool_name.as_str() {
        "wx_local_knowledge_search" => {
            let query = req
                .arguments
                .get("query")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if query.is_empty() {
                return LocalMcpInvokeResponse {
                    ok: false,
                    tool_name: req.tool_name.clone(),
                    egress_scope: "local".to_string(),
                    result: None,
                    error_code: Some("INVALID_ARGUMENTS".to_string()),
                    error_message: Some("query is required".to_string()),
                };
            }
            let top_k = req
                .arguments
                .get("topK")
                .and_then(|v| v.as_u64())
                .unwrap_or(5)
                .clamp(1, 50) as usize;
            let query_vec: Vec<f32> = req
                .arguments
                .get("queryVector")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_f64().map(|n| n as f32))
                        .collect()
                })
                .unwrap_or_default();

            match knowledge.search(&EvidenceSearchRequest {
                query_text: query.to_string(),
                query_vector: query_vec,
                top_k,
                rerank: true,
            }) {
                Ok(hits) => LocalMcpInvokeResponse {
                    ok: true,
                    tool_name: req.tool_name.clone(),
                    egress_scope: "local".to_string(),
                    result: Some(json!({ "hits": hits, "securityMode": req.security_mode })),
                    error_code: None,
                    error_message: None,
                },
                Err(err) => LocalMcpInvokeResponse {
                    ok: false,
                    tool_name: req.tool_name.clone(),
                    egress_scope: "local".to_string(),
                    result: None,
                    error_code: Some("LOCAL_KNOWLEDGE_ERROR".to_string()),
                    error_message: Some(err),
                },
            }
        }
        "wx_local_board_read" => {
            let board_id = req
                .arguments
                .get("boardId")
                .and_then(|v| v.as_str())
                .unwrap_or("whiteboard");
            let limit = req
                .arguments
                .get("limit")
                .and_then(|v| v.as_u64())
                .unwrap_or(20)
                .clamp(1, 100) as usize;
            match knowledge.search(&EvidenceSearchRequest {
                query_text: board_id.to_string(),
                query_vector: Vec::new(),
                top_k: limit,
                rerank: false,
            }) {
                Ok(items) => LocalMcpInvokeResponse {
                    ok: true,
                    tool_name: req.tool_name.clone(),
                    egress_scope: "local".to_string(),
                    result: Some(json!({
                        "boardId": board_id,
                        "items": items,
                        "source": "local-sqlite"
                    })),
                    error_code: None,
                    error_message: None,
                },
                Err(err) => LocalMcpInvokeResponse {
                    ok: false,
                    tool_name: req.tool_name.clone(),
                    egress_scope: "local".to_string(),
                    result: None,
                    error_code: Some("LOCAL_BOARD_READ_ERROR".to_string()),
                    error_message: Some(err),
                },
            }
        }
        "wx_local_ocr" => {
            let image_path = req
                .arguments
                .get("imagePath")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if image_path.is_empty() {
                return LocalMcpInvokeResponse {
                    ok: false,
                    tool_name: req.tool_name.clone(),
                    egress_scope: "local".to_string(),
                    result: None,
                    error_code: Some("INVALID_ARGUMENTS".to_string()),
                    error_message: Some("imagePath is required".to_string()),
                };
            }
            // Reject remote URLs to enforce zero-egress sandbox on local OCR tool.
            if image_path.starts_with("http://") || image_path.starts_with("https://") {
                return LocalMcpInvokeResponse {
                    ok: false,
                    tool_name: req.tool_name.clone(),
                    egress_scope: "local".to_string(),
                    result: None,
                    error_code: Some("LOCAL_SANDBOX_REMOTE_URI_FORBIDDEN".to_string()),
                    error_message: Some(
                        "wx_local_ocr only accepts local file paths, never remote URLs".to_string(),
                    ),
                };
            }
            LocalMcpInvokeResponse {
                ok: true,
                tool_name: req.tool_name.clone(),
                egress_scope: "local".to_string(),
                result: Some(json!({
                    "imagePath": image_path,
                    "capability": "document.ocr",
                    "recommendedModels": ["pp-ocrv5-mobile", "qwen3.5:4b"],
                    "status": "dispatched-local"
                })),
                error_code: None,
                error_message: None,
            }
        }
        _ => LocalMcpInvokeResponse {
            ok: false,
            tool_name: req.tool_name.clone(),
            egress_scope: "network".to_string(),
            result: None,
            error_code: Some("MCP_TOOL_NOT_IN_LOCAL_SANDBOX".to_string()),
            error_message: Some(format!(
                "Tool '{}' is not registered in the local zero-egress MCP bridge",
                req.tool_name
            )),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::knowledge_store::EvidenceIngestRequest;

    #[test]
    fn lists_three_local_scoped_tools() {
        let tools = list_local_mcp_tools();
        assert_eq!(tools.len(), 3);
        assert!(tools.iter().all(|t| t.egress_scope == "local"));
    }

    #[test]
    fn searches_local_knowledge_and_blocks_remote_uri_in_ocr() {
        let store = LocalKnowledgeStore::open_in_memory().expect("in-memory sqlite");
        store
            .ingest(&EvidenceIngestRequest {
                id: "ev-01".to_string(),
                source_id: "board-01".to_string(),
                modality: "whiteboard".to_string(),
                content: "Local-first whiteboard sticky notes sync via Yjs".to_string(),
                vector: vec![0.1, 0.2, 0.3],
                model_id: "qwen3-embedding:0.6b".to_string(),
                model_version: "0.6b".to_string(),
                simulated: false,
            })
            .expect("ingest");

        let res = invoke_local_mcp_tool(
            &store,
            &LocalMcpInvokeRequest {
                tool_name: "wx_local_knowledge_search".to_string(),
                arguments: json!({ "query": "whiteboard", "topK": 3 }),
                security_mode: "local-only".to_string(),
            },
        );
        assert!(res.ok);
        let hits = res.result.unwrap()["hits"].as_array().unwrap().len();
        assert!(hits >= 1);

        let blocked = invoke_local_mcp_tool(
            &store,
            &LocalMcpInvokeRequest {
                tool_name: "wx_local_ocr".to_string(),
                arguments: json!({ "imagePath": "https://evil.example/img.png" }),
                security_mode: "local-only".to_string(),
            },
        );
        assert!(!blocked.ok);
        assert_eq!(
            blocked.error_code.as_deref(),
            Some("LOCAL_SANDBOX_REMOTE_URI_FORBIDDEN")
        );

        let unknown = invoke_local_mcp_tool(
            &store,
            &LocalMcpInvokeRequest {
                tool_name: "mcp__external__browser".to_string(),
                arguments: json!({}),
                security_mode: "local-only".to_string(),
            },
        );
        assert!(!unknown.ok);
        assert_eq!(
            unknown.error_code.as_deref(),
            Some("MCP_TOOL_NOT_IN_LOCAL_SANDBOX")
        );
    }

    #[test]
    fn request_accepts_both_tool_name_and_name_alias() {
        let by_tool_name: LocalMcpInvokeRequest = serde_json::from_value(json!({
            "toolName": "wx_local_knowledge_search",
            "arguments": { "query": "hello" }
        }))
        .unwrap();
        assert_eq!(by_tool_name.tool_name, "wx_local_knowledge_search");

        let by_name: LocalMcpInvokeRequest = serde_json::from_value(json!({
            "name": "wx_local_board_read",
            "arguments": { "boardId": "b1" }
        }))
        .unwrap();
        assert_eq!(by_name.tool_name, "wx_local_board_read");
    }
}
