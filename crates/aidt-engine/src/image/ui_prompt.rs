use crate::wsx_policy::WorkspaceXPolicy;
use serde_json::Value;

// Step 05 notes also contain action labels. aiPowered describes the reply, not the input.
fn submitted(text: &str) -> bool {
    !matches!(
        text,
        "" | "确认"
            | "生成"
            | "确认生成产物"
            | "confirm"
            | "Confirm"
            | "确认九宫格故事板"
            | "Approve 9-Panel Storyboard"
    ) && ![
        "🎨",
        "🎞",
        "🔄",
        "📷",
        "🔍",
        "🧊",
        "📊",
        "✓",
        "重新生成",
        "选定原型版本",
        "选定原型形式",
        "选定 3D 实体原型",
        "Selected Prototype V",
        "Selected Prototype Format:",
        "Selected 3D Physical Prototype V",
    ]
    .iter()
    .any(|prefix| text.starts_with(prefix))
}

fn excerpt(text: &str) -> String {
    text.trim()
        .chars()
        .take(200)
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .trim()
        .to_owned()
}

pub(crate) fn for_request(
    ws: &Value,
    scenario: &str,
    style: &str,
    iteration: &str,
    prefix: &str,
    cloud_request: bool,
    policy: &WorkspaceXPolicy,
) -> Option<String> {
    if cloud_request
        || policy.use_cloud
        || policy.canonical_preset != "local-only"
        || scenario != "app"
    {
        return None;
    }
    let sketch = match style {
        "modern-ui" => "clean graphite pencil UI sketch",
        "wireframe" => "low-fidelity pencil wireframe",
        _ => return None,
    };
    // Prefer explicit edits, then submitted inputs. Synthesized fields can omit hard
    // constraints. Never pull in unsent speech, facilitator replies or other steps' notes.
    let mut parts = Vec::new();
    let revision = excerpt(iteration);
    if !revision.is_empty() {
        parts.push(revision);
    }
    if let Some(notes) = ws.pointer("/steps/4/notes").and_then(Value::as_array) {
        let limit = parts.len() + 2;
        for value in notes.iter().rev().filter_map(|n| n["value"].as_str()) {
            let input = excerpt(value);
            if submitted(&input) && !parts.contains(&input) {
                parts.push(input);
                if parts.len() == limit {
                    break;
                }
            }
        }
    }
    for field in [
        prefix,
        ws["steps"][4]["fields"]["展示图说明"]
            .as_str()
            .unwrap_or(""),
        ws["steps"][4]["fields"]["原型用途"].as_str().unwrap_or(""),
        ws["steps"][3]["fields"]["一句话点子"]
            .as_str()
            .unwrap_or(""),
    ] {
        let input = excerpt(field);
        if !input.is_empty() && !parts.contains(&input) {
            parts.push(input);
        }
    }
    Some(format!(
        "A {sketch} of a single front-facing mobile app screen filling the page. \
         Clear hierarchy with a compact header, prominent data cards, aligned controls, \
         generous spacing and one obvious primary action. Represent labels and values \
         as blank text slots and simple horizontal strokes. Design priorities, highest first: {}",
        parts.join(" · ")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::wsx_policy::parse_policy_json;
    use serde_json::json;

    fn fixture() -> Value {
        json!({"steps": [
            {"notes": [{"value": "other-step"}]}, {}, {},
            {"fields": {"一句话点子": "图书馆自习室"}},
            {
                "fields": {"原型用途": "测试预约", "展示图说明": "查看空座"},
                "liveTranscript": "unsubmitted",
                "notes": [
                    {"value": "剩余27席，18分钟后关闭，入场仍需刷卡", "reply": "assistant-only", "aiPowered": true},
                    {"value": "选定原型形式：界面草图原型"},
                    {"value": "🎨 使用本地 FLUX.2 Klein 4B 生成原型 V1"},
                    {"value": "🔄 按戏剧结构重新生成 6 步分镜故事线"},
                    {"value": "Selected Prototype V2 as final deliverable"}
                ]
            }
        ]})
    }

    #[test]
    fn first_ui_image_recovers_submitted_requirements_only() {
        let prompt = for_request(
            &fixture(),
            "app",
            "modern-ui",
            "",
            "",
            false,
            &WorkspaceXPolicy::default(),
        )
        .unwrap();
        for required in ["27席", "18分钟", "仍需刷卡", "图书馆", "single", "blank"] {
            assert!(prompt.contains(required), "missing {required}");
        }
        for excluded in [
            "other-step",
            "unsubmitted",
            "assistant-only",
            "选定原型形式",
            "FLUX",
            "分镜",
            "Selected",
            "75%",
        ] {
            assert!(!prompt.contains(excluded), "unexpected {excluded}");
        }
    }

    #[test]
    fn iteration_precedes_prior_context_and_limits_are_unicode_safe() {
        let mut ws = fixture();
        ws["steps"][4]["notes"] = json!([
            {"value": "先前布局"}, {"value": "改用大卡片"}, {"value": "改用大卡片"},
        ]);
        let prompt = for_request(
            &ws,
            "app",
            "wireframe",
            "改用大卡片",
            "tablet",
            false,
            &WorkspaceXPolicy::default(),
        )
        .unwrap();
        assert_eq!(prompt.matches("改用大卡片").count(), 1);
        assert!(prompt.find("改用大卡片").unwrap() < prompt.find("先前布局").unwrap());
        assert!(prompt.contains("wireframe") && prompt.contains("tablet"));
        ws["steps"][4]["notes"] = json!([{"value": format!("前\0{}尾", "字".repeat(3000))}]);
        let bounded = for_request(
            &ws,
            "app",
            "modern-ui",
            "",
            "",
            false,
            &WorkspaceXPolicy::default(),
        )
        .unwrap();
        assert!(bounded.contains('前') && !bounded.contains('尾') && !bounded.contains('\0'));
        assert!(bounded.chars().count() < 1024);
    }

    #[test]
    fn explicit_cloud_policy_or_non_ui_keeps_the_original_path() {
        for (preset, cloud_request, scenario, style) in [
            ("local-only", true, "app", "modern-ui"),
            ("hybrid-cn", false, "app", "modern-ui"),
            ("hybrid-flagship", false, "app", "wireframe"),
            ("custom", false, "app", "modern-ui"),
            ("local-only", false, "storyboard", "illustration"),
            ("local-only", false, "product", "wireframe"),
            ("local-only", false, "app", "photorealistic"),
        ] {
            let policy = parse_policy_json(&json!({"preset": preset}), None, false);
            assert!(
                for_request(&fixture(), scenario, style, "", "", cloud_request, &policy).is_none()
            );
        }
    }
}
