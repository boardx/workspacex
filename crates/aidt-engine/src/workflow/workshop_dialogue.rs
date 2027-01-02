//! Route coaching and single-field edits before the stage-specific parsers.
//! Questions must not become interview evidence, HMW drafts or votes.
use super::{
    field_english_aliases, field_label_en, process_submission, push_note, set_field, topic_guide, STEP_REQUIRED,
};
use crate::interview_guide;
use serde_json::{json, Value};

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default().trim()
}

mod guidance;
use guidance::{help, next};

fn starts(input: &str, words: &[&str]) -> bool {
    words.iter().any(|word| input.starts_with(word))
}

pub(super) fn is_draft(input: &str) -> bool {
    let lower = input.to_ascii_lowercase();
    if starts(&lower, &["how might we ", "how can we help ", "how could we help "]) {
        return true;
    }
    ["我们如何", "我们怎样", "我们怎么", "如何", "怎样", "怎么"].iter().find_map(|p| lower.strip_prefix(p)).is_some_and(
        |rest| {
            starts(
                rest,
                &[
                    "能够",
                    "能帮",
                    "能让",
                    "可以帮",
                    "可以让",
                    "帮助",
                    "帮",
                    "让",
                    "为",
                    "使",
                    "解决",
                    "减少",
                    "提高",
                    "改善",
                    "提升",
                    "避免",
                ],
            )
        },
    )
}

pub(super) fn persona_ready(step: &Value) -> bool {
    !text(&step["personaChosen"]).is_empty() && step["personaConfirmed"] != false
}

fn named(input: &str) -> Option<(&'static str, &str)> {
    let input = input.strip_prefix("请").unwrap_or(input).trim_start();
    let input = input.strip_prefix(['把', '将']).unwrap_or(input).trim_start();
    let lower = input.to_ascii_lowercase();
    for (prefix, key) in [("change the design question to ", "设计问题"), ("change the last idea to ", "上一个点子")]
    {
        if lower.starts_with(prefix) {
            return Some((key, input[prefix.len()..].trim()));
        }
    }
    for key in [
        "一句原话",
        "用户原话",
        "受访者原话",
        "观察到的行为",
        "现场观察",
        "当时情境",
        "受访者",
        "访谈对象",
        "访谈目标",
        "访谈目的",
        "想了解什么",
        "学生拟题",
        "核心需求",
        "设计问题",
        "上一个点子",
        "上个点子",
        "上一条点子",
        "原型用途",
        "展示图说明",
        "测试目标",
        "现场反馈",
        "本轮改进",
        "优先改进项",
    ] {
        let key_name = match key {
            "访谈目标" | "访谈目的" => "想了解什么",
            "受访者" => "访谈对象",
            "用户原话" | "受访者原话" => "一句原话",
            "现场观察" => "观察到的行为",
            "上个点子" | "上一条点子" => "上一个点子",
            "优先改进项" => "本轮改进",
            _ => key,
        };
        if let Some(rest) = input.strip_prefix(key) {
            let rest = rest.trim_start();
            let replacement =
                ["改为", "改成", "换成", "更正为", "：", ":"].iter().find_map(|s| rest.strip_prefix(s))?;
            return Some((key_name, replacement.trim()));
        }
        if key_name == "观察到的行为" && lower.starts_with("observed behavior:") {
            return Some((key_name, input["observed behavior:".len()..].trim()));
        }
        for &alias in field_english_aliases(key_name) {
            if lower.strip_prefix(alias).is_some_and(|s| s.trim_start().starts_with([':', '：'])) {
                return Some((key_name, input[alias.len()..].trim_start().trim_start_matches([':', '：']).trim()));
            }
        }
    }
    None
}

fn ideas_locked(step: &Value) -> bool {
    let ideas = &step["ideas"];
    !text(&step["selectedTop3Id"]).is_empty()
        || !text(&step["fields"]["一句话点子"]).is_empty()
        || step["top3Cards"].as_array().is_some_and(|a| !a.is_empty())
        || ideas["votes"].as_object().is_some_and(|votes| !votes.is_empty())
}

fn revise_idea(step: &mut Value, replacement: &str) -> bool {
    if ideas_locked(step) {
        return false;
    }
    let ideas = &step["ideas"];
    let target = match text(&ideas["phase"]) {
        "start" | "sketch" if text(&ideas["seed"]).is_empty() => {
            step["ideas"]["sketches"].as_array_mut().and_then(|a| a.last_mut())
        }
        "scamper" => {
            step["ideas"]["variants"].as_array_mut().and_then(|a| a.last_mut()).and_then(|v| v.get_mut("detail"))
        }
        _ => None,
    };
    if let Some(slot) = target.filter(|v| v.is_string()) {
        *slot = json!(replacement);
        return true;
    }
    false
}

fn filled(step: &Value, key: &str) -> bool {
    !text(&step["fields"][key]).is_empty()
}

fn has_grid(step: &Value) -> bool {
    ["positive", "negative", "question", "newIdea"].iter().any(|key| !text(&step["feedbackGrid"][key]).is_empty())
}

fn revise_test(step: &mut Value, key: &str, detail: &str) {
    // Preserve the manually classified feedback grid. A free-form observation
    // has no known quadrant and cannot stand in for the student's classification.
    set_field(step, key, detail);
    if key == "本轮改进" {
        set_field(step, "优先改进项", detail);
    } else if key == "现场反馈" {
        set_field(step, "测试发现", detail);
    }
    test_progress(step);
}

fn test_progress(step: &mut Value) {
    let feedback = has_grid(step);
    let goal = filled(step, "测试目标");
    if goal && (feedback || filled(step, "现场反馈")) {
        step["ready"] = json!(true);
    }
    step["canConfirm"] = json!(goal && feedback && (filled(step, "本轮改进") || filled(step, "优先改进项")));
}

fn classify_observation(step: &mut Value, input: &str, en: bool) -> Option<Value> {
    // Accept both the short reply from the prompt and the copied Studio label.
    let label = input.trim_end_matches(['。', '.', '！', '!']).trim().to_ascii_lowercase();
    let cell = match label.as_str() {
        "亮点" | "positive" | "有效亮点" | "+ 有效亮点" | "worked well" | "+ worked well" => "positive",
        "问题" | "negative" | "操作卡点" | "△ 操作卡点" | "friction" | "△ friction" => "negative",
        "疑问" | "question" | "用户疑问" | "? 用户疑问" | "questions" | "? questions" => "question",
        "新点子" | "new idea" | "✦ 新点子" | "ideas" | "✦ ideas" => "newIdea",
        _ => return None,
    };
    let note = text(&step["fields"]["现场反馈"]).to_owned();
    if note.is_empty() || has_grid(step) {
        let message = if en {
            "Enter your observation in the corresponding quadrant."
        } else {
            "请在对应的格子里填写你观察到的情况。"
        };
        return Some(guide(step, 5, input, en, message));
    }
    // Only a standalone choice can classify a previously recorded observation.
    step["feedbackGrid"] = json!({"positive":"","negative":"","question":"","newIdea":""});
    step["feedbackGrid"][cell] = json!(note);
    test_progress(step);
    let answer = if en {
        format!("Added “{note}” to “{input}”.")
    } else {
        format!("已把「{note}」放进「{input}」一格。")
    };
    let reply = format!("{answer}\n\n{}", next(step, 5, en));
    push_note(step, input, &reply, false);
    Some(json!({"reply":reply,"aiPowered":false}))
}

fn guide(step: &mut Value, index: usize, input: &str, en: bool, answer: &str) -> Value {
    let reply = format!("{answer}\n\n{}", next(step, index, en));
    topic_guide::record_guide(step, input, &reply, false)
}

fn valid_detail(key: &str, detail: &str) -> bool {
    let lower = detail.trim_end_matches(['?', '？']).trim().to_ascii_lowercase();
    if lower.is_empty()
        || matches!(
            lower.as_str(),
            "…" | "……"
                | "..."
                | "不知道"
                | "暂无"
                | "未提供"
                | "待补"
                | "待补充"
                | "待定"
                | "未知"
                | "无"
                | "none"
                | "n/a"
                | "tbd"
                | "unknown"
                | "什么"
                | "啥"
                | "怎么改"
                | "什么好"
        )
    {
        return false;
    }
    if matches!(key, "现场反馈" | "本轮改进")
        && starts(&lower, &["暂无", "待补", "待定", "还没", "尚未", "未收集", "未测试", "待测试", "not yet"])
    {
        return false;
    }
    matches!(key, "学生拟题" | "一句原话" | "设计问题" | "想了解什么" | "现场反馈" | "测试目标")
        || !lower.ends_with(['吗', '呢'])
}

fn record_discovery(ws: &mut Value, key: &str, detail: &str, en: bool) -> Result<(), &'static str> {
    let step = &ws["steps"][1];
    let active = text(&step["activeInterviewId"]);
    let row = step["interviews"]
        .as_array()
        .and_then(|rows| {
            if active.is_empty() && rows.len() == 1 {
                rows.first()
            } else {
                rows.iter().find(|row| !active.is_empty() && row["id"] == active)
            }
        })
        .ok_or(if en { "Select a participant first." } else { "请先选择正在访谈的对象。" })?;
    let transcript = text(&row["transcript"]);
    if key == "一句原话" && !transcript.is_empty() && !transcript.contains(detail) {
        return Err(if en {
            "Choose an exact quote from this participant’s transcript."
        } else {
            "在这位受访者的记录中没有找到这句话。请选用原文。"
        });
    }
    let mirror_context =
        key == "观察到的行为" && (text(&row["context"]).is_empty() || text(&row["context"]) == text(&row["behavior"]));
    let id = text(&row["id"]).to_owned();
    crate::load_interview_into_step2(ws, &id);
    if mirror_context {
        set_field(&mut ws["steps"][1], "当时情境", detail);
    }
    set_field(&mut ws["steps"][1], key, detail);
    crate::sync_active_interview_from_step2(ws, None);
    ws["steps"][1]["canConfirm"] = json!(crate::has_any_complete_interview(ws));
    Ok(())
}

pub(super) async fn turn(
    ws: &mut Value,
    index: usize,
    input: &str,
    en: bool,
    model: &str,
    port: u16,
) -> Result<Value, String> {
    let step = ws.get_mut("steps").and_then(|s| s.get_mut(index)).filter(|s| s.is_object()).ok_or(if en {
        "Step not found"
    } else {
        "步骤不存在"
    })?;
    if step["confirmed"] == true {
        let reply = if en {
            "This step is confirmed. Review the saved card before making changes."
        } else {
            "本步成果已确认，聊天不会覆盖它。需要调整时，请先核对已保存的成果卡。"
        };
        let reply = help(index, input, en).unwrap_or(reply);
        return Ok(topic_guide::record_guide(step, input, reply, false));
    }
    if index == 1 && interview_guide::request(input).is_some() {
        return process_submission(ws, index, input, en, model, port).await;
    }
    if index == 5 {
        if let Some(reply) = classify_observation(step, input, en) {
            return Ok(reply);
        }
    }
    let Some((key, detail)) = named(input) else {
        if let Some(answer) = help(index, input, en) {
            return Ok(guide(step, index, input, en, answer));
        }
        if index == 3 && matches!(text(&step["ideas"]["phase"]), "start" | "sketch" | "scamper") && ideas_locked(step) {
            return Ok(guide(
                step,
                index,
                input,
                en,
                if en {
                    "Review the votes before editing ideas."
                } else {
                    "已有投票或选定的点子，请先在卡片上核对结果。"
                },
            ));
        }
        if index == 2
            && !text(&step["hmwChoice"]).is_empty()
            && !starts(
                &input.to_ascii_lowercase(),
                &["hmw 原稿：", "hmw 原稿:", "hmw原稿：", "hmw原稿:", "hmw:", "hmw draft:"],
            )
        {
            return Ok(guide(
                step,
                index,
                input,
                en,
                if en {
                    "To revise the selected question, say “Change the design question to …”."
                } else {
                    "如需重拟已选问题，请发送「设计问题改为……」。"
                },
            ));
        }
        return process_submission(ws, index, input, en, model, port).await;
    };
    let allowed = STEP_REQUIRED[index].contains(&key)
        || matches!(
            (index, key),
            (1, "学生拟题" | "一句原话" | "当时情境" | "观察到的行为") | (2, "设计问题") | (3, "上一个点子")
        );
    if !allowed {
        return Ok(guide(
            step,
            index,
            input,
            en,
            if en {
                "That field belongs to another step."
            } else {
                "这是其他步骤的内容，本步没有改动。"
            },
        ));
    }
    let discovery = matches!(key, "一句原话" | "当时情境" | "观察到的行为");
    if discovery && step["ready"] != true {
        return Ok(guide(
            step,
            index,
            input,
            en,
            if en {
                "Confirm the guide before recording interview evidence."
            } else {
                "请先确认访谈提纲，再记录原话和观察。"
            },
        ));
    }
    if index == 1 && step["ready"] == true && !discovery {
        return Ok(guide(
            step,
            index,
            input,
            en,
            if en {
                "The guide is confirmed. Reopen it before changing the brief."
            } else {
                "提纲已确认。请先重新生成访谈提纲，再调整对象或目标。"
            },
        ));
    }
    if key == "现场反馈" && has_grid(step) {
        return Ok(guide(
            step,
            index,
            input,
            en,
            if en {
                "The feedback grid is saved. Edit the appropriate quadrant directly."
            } else {
                "四格反馈表已保存，请直接修改对应的格子。"
            },
        ));
    }
    if key == "核心需求" && step["personaConfirmed"] == true {
        return Ok(guide(
            step,
            index,
            input,
            en,
            if en {
                "Reopen the persona to change the need."
            } else {
                "画像已确认，请先重新打开画像再修改核心需求。"
            },
        ));
    }
    if key == "设计问题" && !persona_ready(step) {
        return Ok(guide(
            step,
            index,
            input,
            en,
            if en {
                "Choose a persona before revising the question."
            } else {
                "请先选择画像，再修改设计问题。"
            },
        ));
    }
    // Preserve the existing combined submission parser, including genuine
    // questions in participant statements and multiple fields on one line.
    if detail.split(['，', ',', '。', '；', ';', '\n']).skip(1).any(|clause| named(clause.trim()).is_some())
        || super::parse_explicit_fields(input, STEP_REQUIRED[index]).len() > 1
    {
        if discovery
            || (index == 5 && has_grid(step))
            || ["改为", "换成", "改成", "更正为"].iter().any(|s| input.contains(s))
        {
            return Ok(guide(
                step,
                index,
                input,
                en,
                if en { "Change one field at a time." } else { "这次没有改动。请一次修改一项。" },
            ));
        }
        return process_submission(ws, index, input, en, model, port).await;
    }
    let detail = detail.trim_end_matches(['。', '！']).trim();
    let normalized = format!("{key}：{detail}");
    if !valid_detail(key, detail) {
        return Ok(guide(
            &mut ws["steps"][index],
            index,
            input,
            en,
            if en {
                "What should replace the current value?"
            } else {
                "你想改成什么具体内容？原来的记录已保留。"
            },
        ));
    }

    let current = match key {
        "设计问题" if !text(&step["hmwChoice"]).is_empty() => text(&step["hmwChoice"]),
        "设计问题" => text(&step["hmwOriginal"]),
        "学生拟题" => text(&step["studentQuestion"]),
        _ if discovery => "",
        _ => text(&step["fields"][key]),
    };
    if current == detail {
        return Ok(guide(
            step,
            index,
            input,
            en,
            if en {
                "This already matches the saved wording."
            } else {
                "这和已保存的内容相同，当前选择和记录都已保留。"
            },
        ));
    }
    let before = ws["steps"][index]["notes"].as_array().map_or(0, Vec::len);
    let mut result = json!({"aiPowered":false});
    match (index, key) {
        (1, _) if discovery => {
            if let Err(reason) = record_discovery(ws, key, detail, en) {
                return Ok(guide(&mut ws["steps"][index], index, input, en, reason));
            }
            result["generateDiscoveryCard"] = json!(ws["steps"][1]["canConfirm"] == true);
        }
        (1, _) | (2, "设计问题") => {
            // Let the normal handlers update the versioned guide, or reset
            // the HMW selection and rebuild the alternatives from this draft.
            let submission = if key == "设计问题" { format!("HMW 原稿：{detail}") } else { normalized };
            result = process_submission(ws, index, &submission, en, "", port).await?;
        }
        (2, "核心需求") => {
            super::sync_step_handoff(ws, index);
            let step = &ws["steps"][index];
            if let Some(i) = step["personaCandidates"]
                .as_array()
                .and_then(|a| a.iter().position(|p| p["id"].is_string() && p["id"] == step["activePersonaId"]))
            {
                let notes = text(&step["personaCandidates"][i]["discussionNotes"]).to_string();
                crate::persona_iteration::apply_persona_iteration(
                    ws,
                    i,
                    &notes,
                    Some(&json!({"coreNeed":detail})),
                    en,
                    port,
                )
                .await;
            }
            set_field(&mut ws["steps"][index], key, detail);
        }
        (3, "上一个点子") => {
            if !revise_idea(&mut ws["steps"][index], detail) {
                return Ok(guide(
                    &mut ws["steps"][index],
                    index,
                    input,
                    en,
                    if en {
                        "There is no editable idea in this round. Votes and selected ideas are unchanged."
                    } else {
                        "本轮没有可修改的点子，已投票或选定的方案会保留。"
                    },
                ));
            }
        }
        (4, _) => {
            set_field(&mut ws["steps"][index], key, detail);
        }
        (5, _) => {
            super::sync_step_handoff(ws, index);
            revise_test(&mut ws["steps"][index], key, detail);
        }
        _ => return process_submission(ws, index, input, en, model, port).await,
    }
    let step = &mut ws["steps"][index];
    let stored = match key {
        "设计问题" => text(&step["hmwOriginal"]),
        "学生拟题" => text(&step["studentQuestion"]),
        "上一个点子" => detail,
        _ => text(&step["fields"][key]),
    };
    let answer = if stored.is_empty() || stored != detail {
        if en {
            "Please check the field. I could not verify the change.".to_owned()
        } else {
            "没有核实这项修改，请检查字段内容。".to_owned()
        }
    } else if en {
        let label = match key {
            "设计问题" => "Design question",
            "学生拟题" => "Student question",
            "上一个点子" => "Last idea",
            _ => field_label_en(key),
        };
        format!("Updated {label} to “{stored}”.")
    } else {
        let label = if key == "想了解什么" { "访谈目标" } else { key };
        format!("已更新{label}为「{stored}」。")
    };
    let reply = format!("{answer}\n\n{}", next(step, index, en));
    // Reusing an existing update can emit a templated note. Keep just one
    // conversational turn and the student's actual words, not the adapter.
    if let Some(note) = step["notes"].as_array_mut().and_then(|a| a.get_mut(before)) {
        note["value"] = json!(input);
        note["reply"] = json!(reply);
        note["aiPowered"] = json!(false);
    } else {
        push_note(step, input, &reply, false);
    }
    result["reply"] = json!(reply);
    Ok(result)
}

#[cfg(test)]
mod tests;
