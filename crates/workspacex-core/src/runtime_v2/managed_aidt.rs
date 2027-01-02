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
    let content = format!("AIDT 工作坊。这是一次独立的文本问答，只需根据给出的材料直接返回最终文本，无需创建计划、调用工具或保存文件。\n{instruction}\n\n{prompt}");
    let id = Uuid::new_v4().to_string();
    Ok(json!({
        "threadId": Uuid::new_v4().to_string(), "runId": Uuid::new_v4().to_string(),
        "state": {}, "tools": [], "context": [],
        "messages": [{"role":"user", "id":id, "content":content}],
        "forwardedProps": {"clientMessageId":id}
    }))
}

// AG-UI normally emits only the terminal error code. Never expose the
// remote error text, payer identity or a recharge link to the embedded UI.
fn run_failure(event: &Value) -> &'static str {
    match event["code"].as_str() {
        Some("CREDIT_ACCOUNTING_UNAVAILABLE") => "CLOUD_CREDIT_ACCOUNTING_UNAVAILABLE",
        Some("CREDIT_REQUIRED") => {
            let scope = &event["creditFailure"];
            if scope["code"] != "credit_required" {
                return "CLOUD_CREDIT_REQUIRED";
            }
            if scope["reason"] == "member_monthly_limit" {
                return "CLOUD_MEMBER_CREDIT_REQUIRED";
            }
            match scope["ownerType"].as_str() {
                Some("user") => "CLOUD_PERSONAL_CREDIT_REQUIRED",
                Some("team") => "CLOUD_ORG_CREDIT_REQUIRED",
                _ => "CLOUD_CREDIT_REQUIRED",
            }
        }
        _ => "CLOUD_RUN_ERROR",
    }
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
            Some("CUSTOM")
                if event["name"] == "model_resolved"
                    && event["value"]["target"] == "cloud-unavailable" =>
            {
                return Err("CLOUD_AGENT_UNAVAILABLE")
            }
            Some("RUN_ERROR") => return Err(run_failure(&event)),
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

fn reported_tokens(data: &Value) -> Option<u64> {
    let current = &data["current"];
    let calls = current["callCount"].as_u64()?;
    if calls == 0
        || current["reportedCalls"].as_u64()? != calls
        || current["unknownCalls"].as_u64()? != 0
        || data["unsettledDispatchIntents"].as_u64()? != 0
    {
        return None;
    }
    current["totalTokens"]
        .as_str()?
        .parse::<u64>()
        .ok()
        .filter(|n| *n > 0)
}

// Each turn creates a new thread. Only the server's chat_thread_id identifies
// that turn in the signed-in user's usage ledger, never the client run id.
async fn thread_usage(
    client: &reqwest::Client,
    origin: &str,
    auth: &str,
    stream: &str,
    start: &str,
) -> Option<u64> {
    let id = stream.lines().find_map(|l| {
        let ev: Value = serde_json::from_str(l.trim().strip_prefix("data:")?).ok()?;
        if ev["type"] != "CUSTOM" || ev["name"] != "chat_thread_id" {
            return None;
        }
        ev["value"]
            .as_str()
            .filter(|s| !s.trim().is_empty() && s.len() <= 200)
            .map(str::to_owned)
    })?;
    let end = crate::local_api::iso8601_after_secs(60);
    let response = client
        .get(format!("{origin}/api/billing/usage"))
        .header(header::AUTHORIZATION, auth)
        .query(&[
            ("start", start),
            ("end", end.as_str()),
            ("timezone", "UTC"),
            ("threadId", id.as_str()),
        ])
        .timeout(std::time::Duration::from_secs(5))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    reported_tokens(&response.json::<Value>().await.ok()?)
}

fn check_budget(
    budget: &crate::policy::MonthlyTokenBudget,
    input_bytes: usize,
) -> Result<(), &'static str> {
    let prompt_tokens = super::extract_openai_usage_tokens(&Value::Null, input_bytes);
    if budget
        .limit_tokens
        .is_some_and(|limit| budget.used_tokens.saturating_add(prompt_tokens) >= limit)
    {
        return Err("MONTHLY_TOKEN_BUDGET_EXCEEDED");
    }
    Ok(())
}

pub(super) async fn invoke(
    state: &GatewayState,
    headers: &HeaderMap,
    payload: &CapabilityInvokePayload,
) -> Result<(String, u64, bool), &'static str> {
    if payload.capability != "text.generate" {
        return Err("MANAGED_TEXT_ONLY");
    }
    let body = request_body(&payload.input)?;
    let prompt_bytes = body["messages"][0]["content"]
        .as_str()
        .unwrap_or_default()
        .len();
    // Do not allow overlapping managed calls to spend the same remaining budget.
    static TURN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _turn = TURN.lock().await;
    check_budget(&state.policy.get_policy().await.budget, prompt_bytes)?;
    let account = state.runtime_mode.read().await;
    if state.is_strict_offline()
        || !account.is_official_cloud_origin()
        || !has_real_cloud_bearer_token(headers)
        || !account.permits_session(headers)
    {
        return Err("SIGN_IN_REQUIRED");
    }
    let origin = account.cloud_origin.clone();
    let url = format!("{origin}/api/copilotkit/agent/default/run");
    drop(account);
    let auth = headers[header::AUTHORIZATION]
        .to_str()
        .map_err(|_| "SIGN_IN_REQUIRED")?;
    let start = crate::local_api::now_iso8601();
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
    let resumed =
        super::managed_plan::resume_if_needed(&state.client, &origin, auth, &body, &data).await;
    let answer = match resumed {
        Ok(Some(ref stream)) => completed_answer(stream),
        Ok(None) => completed_answer(&data),
        Err(code) => Err(code),
    };
    let usage = thread_usage(&state.client, &origin, auth, &data, &start).await;
    // Follow the existing cloud runtime estimate when the ledger is delayed.
    // Include both input and output. Never treat missing usage as zero.
    let estimate = super::extract_openai_usage_tokens(
        &Value::Null,
        prompt_bytes.saturating_add(answer.as_ref().map(|s| s.len()).unwrap_or(0)),
    );
    let tokens = usage.unwrap_or(estimate);
    state
        .policy
        .record_token_usage(tokens)
        .await
        .map_err(|_| "MANAGED_TOKEN_BUDGET_UNAVAILABLE")?;
    Ok((answer?, tokens, usage.is_none()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn terminal_credit_errors_are_scoped_only_by_structured_failure_data() {
        for (scope, code) in [
            (json!(null), "CLOUD_CREDIT_REQUIRED"),
            (
                json!({"code":"credit_required","ownerType":"user"}),
                "CLOUD_PERSONAL_CREDIT_REQUIRED",
            ),
            (
                json!({"code":"credit_required","ownerType":"team"}),
                "CLOUD_ORG_CREDIT_REQUIRED",
            ),
            (
                json!({"code":"credit_required","ownerType":"team","reason":"member_monthly_limit"}),
                "CLOUD_MEMBER_CREDIT_REQUIRED",
            ),
        ] {
            let event = json!({"type":"RUN_ERROR","code":"CREDIT_REQUIRED","creditFailure":scope});
            assert_eq!(completed_answer(&format!("data: {event}\n")), Err(code));
        }
        let event = json!({"type":"RUN_ERROR","code":"CREDIT_ACCOUNTING_UNAVAILABLE","message":"CREDIT_REQUIRED"});
        assert_eq!(
            completed_answer(&format!("data: {event}\n")),
            Err("CLOUD_CREDIT_ACCOUNTING_UNAVAILABLE")
        );
        let event = json!({"type":"RUN_ERROR","code":"INTERNAL_ERROR","message":"CREDIT_REQUIRED"});
        assert_eq!(
            completed_answer(&format!("data: {event}\n")),
            Err("CLOUD_RUN_ERROR")
        );
    }

    #[test]
    fn budget_allows_metered_turns_and_rejects_insufficient_balance() {
        let mut budget = crate::policy::MonthlyTokenBudget {
            limit_tokens: Some(20),
            ..Default::default()
        };
        assert!(check_budget(&budget, 16).is_ok());
        budget.used_tokens = 16;
        assert_eq!(
            check_budget(&budget, 16),
            Err("MONTHLY_TOKEN_BUDGET_EXCEEDED")
        );
        let mut totals = json!({"unsettledDispatchIntents":0,"current":{"callCount":2,"reportedCalls":2,"unknownCalls":0,"totalTokens":"304"}});
        assert_eq!(reported_tokens(&totals), Some(304));
        totals["current"]["reportedCalls"] = json!(1);
        assert_eq!(reported_tokens(&totals), None);
        assert_eq!(reported_tokens(&Value::Null), None);
    }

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
