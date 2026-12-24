use crate::workflow;
use serde_json::{json, Value};

// A successful JSON response can be an exact copy of the original persona.
// Compare the fields the workshop actually displays, not the response or metadata.
pub(super) async fn apply_persona_iteration(
    ws: &mut Value,
    index: usize,
    feedback: &str,
    revision: Option<&Value>,
    is_en: bool,
    port: u16,
) {
    let step = &ws["steps"][2];
    let original = &step["personaCandidates"][index];
    let mut next = original.clone();
    let mut visible = false;
    let mut details_only = false;
    if let Some(changes) = revision.filter(|_| step["confirmed"] != true) {
        let field = |key: &str| {
            changes[key]
                .as_str()
                .map(str::trim)
                .filter(|v| !v.is_empty())
        };
        let (name, tag) = workflow::split_persona_name(original["name"].as_str().unwrap_or(""));
        let tag = original["tagline"]
            .as_str()
            .filter(|t| !t.is_empty())
            .unwrap_or(&tag);
        let (new_name, new_tag) = workflow::split_persona_name(field("name").unwrap_or(&name));
        let new_tag = field("tagline").unwrap_or(if new_tag.is_empty() { tag } else { &new_tag });
        if !new_name.is_empty() && (new_name != name || new_tag != tag) {
            next["personName"] = json!(new_name);
            next["tagline"] = json!(new_tag);
            next["name"] = json!(if new_tag.is_empty() {
                new_name
            } else {
                format!("{new_name} · {new_tag}")
            });
            visible = true;
        }
        let mut detail_changed = false;
        for key in [
            "role", "summary", "coreNeed", "scene", "barrier", "age", "gender", "outcome",
        ] {
            if let Some(value) = field(key) {
                if original[key]
                    .as_str()
                    .unwrap_or("")
                    .split_whitespace()
                    .eq(value.split_whitespace())
                {
                    continue;
                }
                next[key] = json!(value);
                if matches!(key, "age" | "gender" | "outcome") {
                    detail_changed = true;
                } else {
                    visible = true;
                }
            }
        }
        if visible || detail_changed {
            // The empty model selects deterministic layout only. Keep unrelated custom details.
            let (before, _) =
                workflow::generate_persona_details_for(ws, "", Some(original), "", port).await;
            let (after, _) =
                workflow::generate_persona_details_for(ws, "", Some(&next), "", port).await;
            details_only = !visible && (before != after || original["outcome"] != next["outcome"]);
            if let (Some(details), Some(updated)) =
                (next["details"].as_object_mut(), after.as_object())
            {
                for (key, value) in updated {
                    if before[key] != *value || !details.contains_key(key) {
                        details.insert(key.clone(), value.clone());
                    }
                }
            } else {
                next["details"] = after;
            }
        }
    }
    let changed = visible || details_only;
    let version = original["version"]
        .as_u64()
        .unwrap_or(1)
        .saturating_add(u64::from(changed));
    let step = &mut ws["steps"][2];
    if changed {
        next["version"] = json!(version);
        if step["activePersonaId"] == next["id"] {
            step["personaChosen"] = next["name"].clone();
            step["personaDetails"] = next["details"].clone();
            for (field, key) in [
                ("画像名称", "personName"),
                ("目标用户", "role"),
                ("核心需求", "coreNeed"),
                ("具体场景", "scene"),
                ("核心阻碍", "barrier"),
                ("期望结果", "outcome"),
            ] {
                if next[key] != step["personaCandidates"][index][key] {
                    step["fields"][field] = next[key].clone();
                }
            }
        }
        step["personaCandidates"][index] = next;
    }
    let persona = &mut step["personaCandidates"][index];
    persona["discussionNotes"] = json!(feedback);
    let name = persona["name"].as_str().unwrap_or("");
    let label = if is_en {
        format!("Team feedback for {name}: {feedback}")
    } else {
        format!("画像「{name}」讨论意见：{feedback}")
    };
    let reply = match (is_en, visible, details_only) {
        (true, true, _) => {
            format!("Persona card updated to V{version}. Please review the changes.")
        }
        (false, true, _) => format!("画像卡已更新至 V{version}，请核对修改后的内容。"),
        (true, _, true) => {
            format!("Only persona details changed in V{version}. The list summary is unchanged.")
        }
        (false, _, true) => format!("V{version} 仅更新了画像详情，列表摘要未变化。"),
        (true, _, _) => "Discussion saved. The persona was not changed.".to_string(),
        (false, _, _) => "已记录讨论意见，画像未更新。".to_string(),
    };
    if let Some(notes) = step["notes"].as_array_mut() {
        notes.push(json!({
            "value": label, "reply": reply, "aiPowered": changed,
            "timestamp": chrono::Utc::now().to_rfc3339()
        }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn persona_iteration_fixture(is_en: bool) -> Value {
        json!({"engine": {"lang": if is_en { "en" } else { "zh" }}, "steps": [{}, {}, {
            "activePersonaId": "example", "notes": [], "fields": {"核心需求": "Clear signs"},
            "personaCandidates": [{
                "id": "example", "version": 1, "name": "Lee · Visitor", "personName": "Lee",
                "tagline": "Visitor", "role": "Visitor", "summary": "Visits on weekends",
                "coreNeed": "Clear signs", "scene": "Station", "barrier": "Crowds",
                "age": "31", "gender": "Female", "outcome": "Find the platform",
                "details": {"区域": "Custom", "年龄": "31岁"}
            }]
        }]})
    }

    #[tokio::test]
    async fn persona_iteration_records_feedback_without_promoting_echo_or_failure_to_fact() {
        for is_en in [false, true] {
            let mut ws = persona_iteration_fixture(is_en);
            let mut echo = ws["steps"][2]["personaCandidates"][0].clone();
            echo["name"] = json!("Lee");
            echo["summary"] = json!(" Visits  on weekends ");
            let normalized_age = json!({"age": "31岁"});
            for result in [Some(&echo), Some(&normalized_age), None] {
                let mut expected = ws["steps"][2].clone();
                let feedback = "Check wheelchair access";
                apply_persona_iteration(&mut ws, 0, feedback, result, is_en, 0).await;
                let note = ws["steps"][2]["notes"]
                    .as_array_mut()
                    .unwrap()
                    .pop()
                    .unwrap();
                assert_eq!(note["aiPowered"], false);
                assert!(note["reply"].as_str().unwrap().contains(if is_en {
                    "not changed"
                } else {
                    "未更新"
                }));
                expected["personaCandidates"][0]["discussionNotes"] = json!(feedback);
                assert_eq!(ws["steps"][2], expected);
            }
        }
    }

    #[tokio::test]
    async fn persona_iteration_distinguishes_visible_and_detail_changes_and_protects_confirmed_cards(
    ) {
        for is_en in [false, true] {
            let mut ws = persona_iteration_fixture(is_en);
            // Returning to edit a persona may leave the previous HMW choice in the workshop.
            ws["steps"][2]["hmwChoice"] = json!("How might we improve navigation?");
            ws["steps"][2]["personaConfirmed"] = json!(false);
            let revise = json!({"coreNeed": "Readable signs", "summary": "  "});
            apply_persona_iteration(&mut ws, 0, "Signage", Some(&revise), is_en, 0).await;
            let step = &ws["steps"][2];
            assert_eq!(step["personaCandidates"][0]["version"], 2);
            assert_eq!(step["fields"]["核心需求"], "Readable signs");
            assert_eq!(step["notes"][0]["aiPowered"], true);
            assert!(step["notes"][0]["reply"].as_str().unwrap().contains("V2"));
            apply_persona_iteration(
                &mut ws,
                0,
                "Age correction",
                Some(&json!({"age":"32"})),
                is_en,
                0,
            )
            .await;
            let step = &ws["steps"][2];
            assert!(step["notes"][1]["reply"]
                .as_str()
                .unwrap()
                .contains(if is_en {
                    "Only persona details"
                } else {
                    "仅更新"
                }));
            assert_eq!(
                step["personaDetails"]["年龄"],
                if is_en { "32" } else { "32岁" }
            );
            assert_eq!(step["personaDetails"]["区域"], "Custom");
            assert_eq!(
                step["personaCandidates"][0]["summary"],
                "Visits on weekends"
            );
            ws["steps"][2]["confirmed"] = json!(true);
            apply_persona_iteration(
                &mut ws,
                0,
                "New suggestion",
                Some(&json!({"role":"Manager"})),
                is_en,
                0,
            )
            .await;
            let persona = &ws["steps"][2]["personaCandidates"][0];
            assert_eq!(persona["role"], "Visitor");
            assert_eq!(persona["version"], 3);
            assert_eq!(persona["discussionNotes"], "New suggestion");
        }
    }

    #[tokio::test]
    async fn persona_iteration_does_not_reselect_an_inactive_candidate() {
        let mut ws = persona_iteration_fixture(false);
        let mut other = ws["steps"][2]["personaCandidates"][0].clone();
        other["id"] = json!("other");
        ws["steps"][2]["personaCandidates"]
            .as_array_mut()
            .unwrap()
            .push(other);
        apply_persona_iteration(
            &mut ws,
            1,
            "Revisit",
            Some(&json!({"coreNeed":"Shaded seating"})),
            false,
            0,
        )
        .await;
        let step = &ws["steps"][2];
        assert_eq!(step["activePersonaId"], "example");
        assert_eq!(step["fields"]["核心需求"], "Clear signs");
        assert_eq!(step["personaCandidates"][1]["coreNeed"], "Shaded seating");
    }
}
