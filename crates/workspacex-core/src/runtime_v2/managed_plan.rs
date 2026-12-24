//! One explicit decision for a suspended AIDT plan. The client correlation
//! thread is not the server's chat thread, and a finished SSE stream alone
//! never establishes that any particular permission is pending.
use reqwest::{header, Client};
use serde_json::{json, Value};
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

#[derive(Debug, PartialEq)]
struct PendingPlan {
    thread: String,
    call: String,
}

fn nonempty(value: &Value) -> Option<&str> {
    value.as_str().filter(|s| !s.trim().is_empty())
}

fn pending_plan(body: &Value, stream: &str) -> Result<Option<PendingPlan>, &'static str> {
    let mut thread = None;
    let mut calls = HashMap::new();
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
            Some("RUN_ERROR") => return Ok(None),
            Some("CUSTOM") if event["name"] == "chat_message_id" => return Ok(None),
            Some("CUSTOM") if event["name"] == "chat_thread_id" => {
                let id = nonempty(&event["value"])
                    .filter(|id| {
                        id.len() <= 200
                            && id
                                .bytes()
                                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
                    })
                    .ok_or("CLOUD_STREAM_INVALID")?;
                if thread.as_deref().is_some_and(|prev| prev != id) {
                    return Err("CLOUD_STREAM_INVALID");
                }
                thread = Some(id.to_owned());
            }
            Some("TOOL_CALL_START") => {
                let id = nonempty(&event["toolCallId"]).ok_or("CLOUD_STREAM_INVALID")?;
                let is_plan = event["toolCallName"] == "write_todos";
                if calls.insert(id.to_owned(), is_plan).is_some() {
                    return Err("CLOUD_STREAM_INVALID");
                }
            }
            Some("TOOL_CALL_RESULT") => {
                let id = nonempty(&event["toolCallId"]).ok_or("CLOUD_STREAM_INVALID")?;
                calls.remove(id);
            }
            Some("RUN_FINISHED") => {
                for key in ["threadId", "runId"] {
                    if event.get(key).is_some() && event[key] != body[key] {
                        return Err("CLOUD_STREAM_INVALID");
                    }
                }
                finished = true;
                break;
            }
            _ => {}
        }
    }
    if !finished || calls.len() != 1 {
        return Ok(None);
    }
    let Some((call, true)) = calls.into_iter().next() else {
        return Ok(None);
    };
    Ok(Some(PendingPlan {
        thread: thread.ok_or("CLOUD_STREAM_INVALID")?,
        call,
    }))
}

#[derive(Debug, PartialEq)]
struct Proposal {
    run: String,
    permission: String,
    revision: Value,
    steps: Value,
}

impl Proposal {
    fn read(thread: &str, ledger: &Value) -> Option<Self> {
        // The current ledger contract scopes the response by URL. Validate
        // any explicit thread field as well, if provided by a newer server.
        if ledger["stepsAreProposal"] != true
            || ledger.get("threadId").is_some_and(|t| t != thread)
            || ledger["steps"].as_array()?.is_empty()
        {
            return None;
        }
        Some(Self {
            run: nonempty(&ledger["activeRunId"])?.to_owned(),
            permission: nonempty(&ledger["pendingPermissionRequestId"])?.to_owned(),
            revision: ledger["revision"].clone(),
            steps: ledger["steps"].clone(),
        })
    }

    fn display(&self) -> Option<(Vec<String>, Vec<String>)> {
        let mut steps = vec![];
        let mut constraints = vec![];
        for step in self.steps.as_array()? {
            steps.push(nonempty(&step["content"])?.to_owned());
            for c in step["constraints"].as_array()? {
                constraints.push(format!("{}. {}", steps.len(), nonempty(&c["text"])?));
            }
        }
        Some((steps, constraints))
    }
}

async fn ledger(
    client: &Client,
    origin: &str,
    auth: &str,
    thread: &str,
) -> Result<Proposal, &'static str> {
    let url = format!("{origin}/api/plan-control/threads/{thread}/ledger");
    let response = client
        .get(url)
        .header(header::AUTHORIZATION, auth)
        .header(header::CACHE_CONTROL, "no-cache, no-store")
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|_| "CLOUD_PLAN_UNAVAILABLE")?;
    if !response.status().is_success() {
        return Err("CLOUD_PLAN_UNAVAILABLE");
    }
    let data = response
        .json::<Value>()
        .await
        .map_err(|_| "CLOUD_PLAN_UNAVAILABLE")?;
    Proposal::read(thread, &data).ok_or("CLOUD_PLAN_CHANGED")
}

fn decision(body: &Value, pending: &PendingPlan, plan: &Proposal, approved: bool) -> Value {
    json!({
        "threadId": body["threadId"], "runId": Uuid::new_v4().to_string(),
        "state": {}, "tools": [], "context": [],
        "messages": [{
            "role": "tool", "id": Uuid::new_v4().to_string(),
            "toolCallId": pending.call, "content": if approved { "once" } else { "deny" }
        }],
        "forwardedProps": {
            "chatThreadId": pending.thread, "permissionRequestId": plan.permission
        }
    })
}

/// Called with the same official origin, no-redirect client and request-scoped
/// bearer as the initial turn. No recursive resumes or cached approvals.
pub(super) async fn resume_if_needed(
    client: &Client,
    origin: &str,
    auth: &str,
    body: &Value,
    stream: &str,
) -> Result<Option<String>, &'static str> {
    let Some(pending) = pending_plan(body, stream)? else {
        return Ok(None);
    };
    let plan = ledger(client, origin, auth, &pending.thread).await?;
    let (steps, constraints) = plan.display().ok_or("CLOUD_PLAN_UNAVAILABLE")?;
    let approved = super::managed_prompt::ask(auth, steps, constraints).await?;
    if ledger(client, origin, auth, &pending.thread).await? != plan {
        return Err("CLOUD_PLAN_CHANGED");
    }
    let url = format!("{origin}/api/copilotkit/agent/default/run");
    let payload = decision(body, &pending, &plan, approved);
    let response = crate::copilot_stream::post_cloud_agui(client, &url, Some(auth), &payload)
        .await
        .map_err(|_| "CLOUD_PLAN_RESUME_FAILED")?;
    let stream = response.text().await.map_err(|_| "CLOUD_STREAM_INVALID")?;
    if !approved {
        return Err("CLOUD_PLAN_DENIED");
    }
    Ok(Some(stream))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request() -> Value {
        json!({"threadId":"client", "runId":"original"})
    }

    const START: &str = concat!(
        "data: {\"type\":\"CUSTOM\",\"name\":\"chat_thread_id\",\"value\":\"server-id\"}\n\n",
        "data: {\"type\":\"TOOL_CALL_START\",\"toolCallName\":\"write_todos\",\"toolCallId\":\"call\"}\n\n",
        "data: {\"type\":\"TOOL_CALL_END\",\"toolCallId\":\"call\"}\n\n"
    );
    const END: &str =
        "data: {\"type\":\"RUN_FINISHED\",\"threadId\":\"client\",\"runId\":\"original\"}\n";
    fn proposal() -> Value {
        json!({"stepsAreProposal":true, "activeRunId":"run", "pendingPermissionRequestId":"permission",
            "revision":1, "steps":[{"content":"提取访谈重点", "constraints":[{"text":"注明出处"}]}]})
    }

    #[test]
    fn only_a_single_outstanding_plan_can_be_presented() {
        let stream = format!("{START}{END}");
        assert_eq!(
            pending_plan(&request(), &stream).unwrap().unwrap().call,
            "call"
        );
        for other in [
            START.to_string(),
            stream.replace("write_todos", "call_skill"),
            format!("{START}data: {{\"type\":\"RUN_ERROR\"}}\n{END}"),
            format!("{START}data: {{\"type\":\"CUSTOM\",\"name\":\"chat_message_id\"}}\n{END}"),
            format!("{START}data: {{\"type\":\"TOOL_CALL_RESULT\",\"toolCallId\":\"call\"}}\n{END}"),
            format!("{START}data: {{\"type\":\"TOOL_CALL_START\",\"toolCallId\":\"other\",\"toolCallName\":\"call_skill\"}}\n{END}"),
        ] {
            assert_eq!(pending_plan(&request(), &other), Ok(None));
        }
        assert!(pending_plan(&request(), &stream.replace("server-id", "../wrong")).is_err());
        assert!(pending_plan(&request(), &stream.replace("original", "wrong")).is_err());
    }

    #[test]
    fn ledger_identity_and_all_displayed_content_must_still_match() {
        let read = |value: &Value| Proposal::read("server-id", value);
        let plan = read(&proposal()).unwrap();
        assert_eq!(
            plan.display().unwrap(),
            (vec!["提取访谈重点".into()], vec!["1. 注明出处".into()])
        );
        for (field, value) in [
            ("threadId", json!("another")),
            ("activeRunId", json!("")),
            ("pendingPermissionRequestId", Value::Null),
            ("stepsAreProposal", json!(false)),
            ("steps", json!([])),
        ] {
            let mut changed = proposal();
            changed[field] = value;
            assert!(read(&changed).is_none());
        }
        for field in [
            "/activeRunId",
            "/pendingPermissionRequestId",
            "/steps/0/content",
            "/steps/0/constraints/0/text",
        ] {
            let mut changed = proposal();
            *changed.pointer_mut(field).unwrap() = json!("changed");
            assert_ne!(read(&changed).unwrap(), plan);
        }
    }

    #[test]
    fn one_decision_targets_exactly_the_pending_permission() {
        let turn = request();
        let pending = pending_plan(&turn, &format!("{START}{END}"))
            .unwrap()
            .unwrap();
        let plan = Proposal::read(&pending.thread, &proposal()).unwrap();
        for (approved, expected) in [(true, "once"), (false, "deny")] {
            let body = decision(&turn, &pending, &plan, approved);
            assert_eq!(body["threadId"], "client");
            assert_ne!(body["runId"], turn["runId"]);
            assert_eq!(
                body["forwardedProps"],
                json!({"permissionRequestId":"permission","chatThreadId":"server-id"})
            );
            let tool = body["messages"].as_array().unwrap().last().unwrap();
            assert_eq!(tool["role"], "tool");
            assert_eq!(tool["toolCallId"], "call");
            assert_eq!(tool["content"], expected);
        }
    }
}
