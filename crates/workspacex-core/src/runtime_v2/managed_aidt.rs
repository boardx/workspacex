//! Explicit, account-scoped AIDT text generation through the managed Cloud agent.
//! No account credentials are looked up, cached or persisted by this adapter.
use super::CapabilityInvokePayload;
use crate::gateway::{has_real_cloud_bearer_token, GatewayState};
use axum::http::{header, HeaderMap};
use serde_json::{json, Value};
use uuid::Uuid;

pub(super) const MODEL: &str = "workspacex-cloud";

fn request_body(input: &Value) -> Result<Value, &'static str> {
    let prompt = input["prompt"].as_str().unwrap_or("").trim();
    if prompt.is_empty() || input.get("images").is_some() || input.get("attachments").is_some() {
        return Err("MANAGED_TEXT_INPUT_REQUIRED");
    }
    let instruction = input["system"].as_str().unwrap_or("").trim();
    // The hosted agent reads the last user turn. Include the engine's JSON schema
    // instructions there instead of assuming a chat-completions system role.
    let content = format!("AIDT 工作坊。只回答本次任务，不调用工具，不创建文件，不要求追问。按要求直接输出内容。\n{instruction}\n\n{prompt}");
    let id = Uuid::new_v4().to_string();
    Ok(json!({
        "threadId": Uuid::new_v4().to_string(), "runId": Uuid::new_v4().to_string(),
        "state": {}, "tools": [], "context": [],
        "messages": [{"role":"user", "id":id, "content":content}],
        "forwardedProps": {"clientMessageId":id}
    }))
}

fn completed_answer(stream: &str) -> Result<String, &'static str> {
    let mut chunks = Vec::new();
    let mut committed = Vec::new();
    let mut finished = false;
    for line in stream.lines() {
        let Some(data) = line.trim().strip_prefix("data:") else {
            continue;
        };
        if data.trim() == "[DONE]" {
            break;
        }
        let event: Value = serde_json::from_str(data).map_err(|_| "CLOUD_STREAM_INVALID")?;
        match event["type"].as_str() {
            Some("RUN_ERROR") => return Err("CLOUD_RUN_ERROR"),
            // Cancelled and approval-pending runs also emit RUN_FINISHED.
            // Only a committed turn identifies the final assistant message(s).
            Some("CUSTOM") if event["name"] == "chat_message_id" => {
                let value = &event["value"];
                if value["chatMessageId"]
                    .as_str()
                    .unwrap_or("")
                    .trim()
                    .is_empty()
                {
                    return Err("CLOUD_OUTPUT_INCOMPLETE");
                }
                if let Some(ids) = value["streamingMessageIds"].as_array() {
                    committed.extend(ids.iter().filter_map(Value::as_str).map(str::to_owned));
                }
                if committed.is_empty() {
                    if let Some(id) = value["streamingMessageId"].as_str() {
                        committed.push(id.to_owned());
                    }
                }
            }
            Some("RUN_FINISHED") => {
                finished = true;
                break;
            }
            Some("TEXT_MESSAGE_CONTENT") => {
                let id = event["messageId"].as_str().ok_or("CLOUD_STREAM_INVALID")?;
                let delta = event["delta"].as_str().ok_or("CLOUD_STREAM_INVALID")?;
                chunks.push((id.to_owned(), delta.to_owned()));
            }
            _ => {}
        }
    }
    let answer: String = chunks
        .into_iter()
        .filter(|(id, _)| !id.is_empty() && committed.contains(id))
        .map(|(_, text)| text)
        .collect();
    let answer = super::strip_think_blocks(&answer);
    if !finished || answer.trim().is_empty() {
        return Err("CLOUD_OUTPUT_INCOMPLETE");
    }
    Ok(answer.trim().to_string())
}

pub(super) async fn invoke(
    state: &GatewayState,
    headers: &HeaderMap,
    payload: &CapabilityInvokePayload,
) -> Result<String, &'static str> {
    if payload.capability != "text.generate" {
        return Err("MANAGED_TEXT_ONLY");
    }
    let account = state.runtime_mode.read().await;
    if state.is_isolated()
        || !account.is_official_cloud_origin()
        || !has_real_cloud_bearer_token(headers)
        || !account.permits_session(headers)
    {
        return Err("SIGN_IN_REQUIRED");
    }
    let url = format!("{}/api/copilotkit/agent/default/run", account.cloud_origin);
    drop(account);
    let auth = headers[header::AUTHORIZATION]
        .to_str()
        .map_err(|_| "SIGN_IN_REQUIRED")?;
    let body = request_body(&payload.input)?;
    let response = crate::copilot_stream::post_cloud_agui(&state.client, &url, Some(auth), &body)
        .await
        .map_err(|err| {
            if err.contains("HTTP 401") || err.contains("HTTP 403") {
                "CLOUD_SESSION_REJECTED"
            } else {
                "CLOUD_AGENT_UNAVAILABLE"
            }
        })?;
    let data = response.text().await.map_err(|_| "CLOUD_STREAM_INVALID")?;
    completed_answer(&data)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn managed_aidt_requires_real_session_consent_and_unlocked_policy() {
        let client = reqwest::Client::new();
        let memory = crate::memory_manager::MemoryManager::for_tier("standard-16gb");
        let config = crate::config::CoreConfig::default();
        let payload = json!({
            "capability": "text.generate", "executionMode": "cloud-only", "cloudModel": MODEL,
            "selectionMode": "explicit-user", "explicitUserCloudConsent": true,
            "cloudAuthorized": true, "cloudProvider": "WorkspaceX", "input": {"prompt": "test"},
        });
        for (field, value, expected) in [
            ("cloudAuthorized", json!(true), "SIGN_IN_REQUIRED"),
            (
                "explicitUserCloudConsent",
                json!(false),
                "CLOUD_AUTHORIZATION_REQUIRED",
            ),
            (
                "selectionMode",
                json!("silent-fallback"),
                "SILENT_FALLBACK_FORBIDDEN",
            ),
            ("sensitive", json!(true), "PRIVACY_LOCK_CLOUD_BLOCKED"),
            (
                "cloudEndpoint",
                json!("https://invalid.example"),
                "CLOUD_AUTHORIZATION_REQUIRED",
            ),
        ] {
            let mut body = payload.clone();
            body[field] = value;
            let response = crate::runtime_v2::invoke_capability_with_policy(
                &client,
                "http://127.0.0.1:1",
                &memory,
                &config,
                None,
                serde_json::from_value(body).unwrap(),
            )
            .await;
            assert_eq!(response["ok"], false);
            assert_eq!(response["errorCode"], expected);
        }
    }

    #[test]
    fn requires_completed_agent_turn_and_rejects_partial_output() {
        let partial = "data: {\"type\":\"TEXT_MESSAGE_CONTENT\",\"messageId\":\"msg\",\"delta\":\"访谈\"}\n\n";
        assert_eq!(completed_answer(partial), Err("CLOUD_OUTPUT_INCOMPLETE"));
        assert_eq!(
            completed_answer(&format!("{partial}data: {{\"type\":\"RUN_ERROR\"}}\n")),
            Err("CLOUD_RUN_ERROR")
        );
        let finish = "data: {\"type\":\"RUN_FINISHED\"}\n";
        assert_eq!(
            completed_answer(&format!("{partial}{finish}")),
            Err("CLOUD_OUTPUT_INCOMPLETE")
        );
        let echo = r#"data: {"type":"CUSTOM","name":"chat_message_id","value":{"chatMessageId":"saved","streamingMessageId":"msg"}}"#;
        let draft =
            r#"data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"replaced","delta":"draft"}"#;
        let stream = format!("{draft}\n{partial}data: {{\"type\":\"TEXT_MESSAGE_CONTENT\",\"messageId\":\"msg\",\"delta\":\"摘要\"}}\n\n{echo}\n{finish}");
        assert_eq!(completed_answer(&stream).unwrap(), "访谈摘要");
    }

    #[test]
    fn sends_only_the_task_and_schema_with_no_local_attachments() {
        let body =
            request_body(&json!({"prompt":"任务","system":"格式","apiKey":"not-sent"})).unwrap();
        assert!(body["messages"][0]["content"]
            .as_str()
            .unwrap()
            .ends_with("格式\n\n任务"));
        assert!(!body.to_string().contains("not-sent"));
        assert!(request_body(&json!({"prompt":"任务","images":["private"]})).is_err());
    }
}
