//! Keep per-frame edits isolated across slow model calls and gallery changes.
use crate::{default_storyboard_frames, ollama, upsert_storyboard_gallery_entry, workflow};
use axum::http::StatusCode;
use serde_json::{json, Value};

type EditResult<T> = Result<T, (StatusCode, String)>;

fn text<'a>(obj: &'a Value, key: &str) -> &'a str {
    obj.get(key).and_then(Value::as_str).unwrap_or("")
}

fn frames(ws: &Value) -> &[Value] {
    ws.pointer("/steps/4/storyboardFrames")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
}

fn active_id(ws: &Value) -> &str {
    text(&ws["steps"][4], "activeStoryboardId")
}

pub fn check_version(ws: &Value, body: &Value) -> EditResult<()> {
    for key in ["storyboardId", "versionId"] {
        let requested = text(body, key).trim();
        if !requested.is_empty() && requested != active_id(ws) {
            return Err((
                StatusCode::CONFLICT,
                "故事板版本已切换，请在原版本中修改。".into(),
            ));
        }
    }
    Ok(())
}

pub fn update_frames(ws: &mut Value, body: &Value) -> EditResult<()> {
    check_version(ws, body)?;
    let incoming = body
        .get("frames")
        .and_then(Value::as_array)
        .filter(|items| (1..=12).contains(&items.len()) && items.iter().all(Value::is_object))
        .ok_or((StatusCode::BAD_REQUEST, "请保留 1 至 12 个分镜。".into()))?;
    let mut updated = incoming.clone();
    let old = frames(ws);
    for (i, frame) in updated.iter_mut().enumerate() {
        frame["index"] = json!(i);
        // A legacy text-only save can omit images. An explicit empty image
        // (or a moved frame) must not resurrect a neighbour's sketch.
        if old.len() == incoming.len()
            && frame.get("dataUrl").is_none()
            && frame["title"] == old[i]["title"]
            && frame["desc"] == old[i]["desc"]
            && !text(&old[i], "dataUrl").is_empty()
        {
            frame["dataUrl"] = old[i]["dataUrl"].clone();
        }
    }
    ws["steps"][4]["storyboardFrames"] = Value::Array(updated);
    upsert_storyboard_gallery_entry(ws, false, None);
    Ok(())
}

pub struct FrameEdit {
    pub index: usize,
    pub total: usize,
    version: String,
    original_count: usize,
    original: Option<Value>,
}

impl FrameEdit {
    // Resolve the selected frame once. Other frames in the request may be
    // stale and are only used when creating a previously empty storyboard.
    pub fn prepare(ws: &mut Value, body: &Value) -> EditResult<Self> {
        check_version(ws, body)?;
        let incoming = body
            .get("frames")
            .and_then(Value::as_array)
            .filter(|arr| !arr.is_empty());
        let stored = frames(ws);
        let count = if stored.is_empty() {
            incoming.map_or(6, Vec::len)
        } else {
            stored.len()
        };
        let total = body
            .get("totalFrames")
            .map_or(count, |v| v.as_u64().unwrap_or(0) as usize);
        let index = body
            .get("frameIndex")
            .and_then(Value::as_u64)
            .unwrap_or(u64::MAX) as usize;
        if !(1..=12).contains(&total) || index >= total {
            return Err((
                StatusCode::BAD_REQUEST,
                "分镜序号超出范围，请选择当前故事板中的一格。".into(),
            ));
        }
        if (!stored.is_empty() && stored.len() != total)
            || incoming.is_some_and(|arr| arr.len() != total)
        {
            return Err((StatusCode::CONFLICT, "分镜数量已变化，请重新选择。".into()));
        }
        let edit = Self {
            index,
            total,
            version: active_id(ws).to_owned(),
            original_count: stored.len(),
            original: stored.get(index).cloned(),
        };
        if stored.is_empty() {
            let mut initial = incoming
                .cloned()
                .unwrap_or_else(|| default_storyboard_frames(ws, total));
            initial.truncate(total);
            ws["steps"][4]["storyboardFrames"] = Value::Array(initial);
        }
        let target = &mut ws["steps"][4]["storyboardFrames"][index];
        if !target.is_object() {
            return Err((StatusCode::BAD_REQUEST, "请检查分镜内容。".into()));
        }
        target["index"] = json!(index);
        for (param, field) in [
            ("frameTitle", "title"),
            ("frameDesc", "desc"),
            ("imagePrompt", "imagePrompt"),
            ("iterationNote", "iterationNote"),
        ] {
            if let Some(s) = body
                .get(param)
                .and_then(Value::as_str)
                .or_else(|| incoming.and_then(|arr| arr[index].get(field)?.as_str()))
            {
                target[field] = json!(s);
            }
        }
        Ok(edit)
    }

    pub fn field<'a>(&self, draft: &'a Value, name: &str) -> &'a str {
        text(&frames(draft)[self.index], name)
    }

    pub fn apply(&self, draft: &Value, latest: &mut Value, output: Value) -> EditResult<Value> {
        let current = frames(latest);
        if active_id(latest) != self.version
            || current.len() != self.original_count
            || current.get(self.index) != self.original.as_ref()
        {
            return Err((
                StatusCode::CONFLICT,
                "分镜或版本已修改，已保留最新内容，请重试。".into(),
            ));
        }
        let mut frame = frames(draft)[self.index].clone();
        if let Value::Object(fields) = output {
            for (k, v) in fields {
                frame[k] = v;
            }
        }
        if current.is_empty() {
            latest["steps"][4]["storyboardFrames"] = draft["steps"][4]["storyboardFrames"].clone();
        }
        latest["steps"][4]["storyboardFrames"][self.index] = frame.clone();
        Ok(frame)
    }

    pub fn apply_image(
        &self,
        draft: &Value,
        latest: &mut Value,
        mut image: Value,
    ) -> EditResult<Value> {
        if text(&image, "dataUrl").trim().is_empty() {
            return Err((
                StatusCode::BAD_GATEWAY,
                "图片引擎未返回图像，已保留原图。".into(),
            ));
        }
        // Persist the editable prompt separately from the renderer’s expanded
        // prompt, which can already contain the iteration note or style.
        if let Some(fields) = image.as_object_mut() {
            for key in ["index", "title", "desc", "imagePrompt", "iterationNote"] {
                fields.remove(key);
            }
        }
        self.apply(draft, latest, image)
    }

    pub fn just_completed(&self, ws: &Value) -> bool {
        self.original
            .as_ref()
            .is_none_or(|f| text(f, "dataUrl").trim().is_empty())
            && frames(ws)
                .iter()
                .all(|f| !text(f, "dataUrl").trim().is_empty())
    }
}

fn rewrite_prompt(ws: &Value, index: usize) -> (&'static str, String) {
    let all = frames(ws);
    let no = format!("{:02}", index + 1);
    let count = all.len();
    let target = &all[index];
    let note = text(target, "iterationNote").trim();
    let visual = text(target, "imagePrompt").trim();
    let idea = text(&ws["steps"][3]["fields"], "一句话点子");
    let hmw = text(&ws["steps"][2], "hmwChoice");
    let anchor = text(&ws["steps"][4], "storyboardAnchor");
    let persona = ws
        .pointer("/steps/2/fields/画像名称")
        .or_else(|| ws.pointer("/steps/0/fields/目标用户"))
        .and_then(Value::as_str)
        .unwrap_or_default();
    let outline = all
        .iter()
        .enumerate()
        .map(|(i, f)| format!("{:02}. {}: {}", i + 1, text(f, "title"), text(f, "desc")))
        .collect::<Vec<_>>()
        .join("\n");
    if workflow::ws_is_en(ws) {
        let task = if note.is_empty() {
            "Develop the current scene with concrete actions, feedback and emotional change."
                .to_owned()
        } else {
            format!(
                "Revise this scene’s title and description to reflect this specific change: {note}"
            )
        };
        (
            "You are a Design Thinking storyboard writer. Return a single scene as strict JSON in English.",
            format!("Storyboard ({count} frames):\n{outline}\nProtagonist: {persona}\nHMW: {hmw}\nConcept: {idea}\nVisual anchor: {anchor}\nCurrent visual prompt: {visual}\n\nRewrite only frame {no}. {task} Preserve continuity with the surrounding frames. Return desc (the full revised scene with concrete actions and feedback), title (2–5 words without numbering), and imagePrompt (one minimalist pencil shot without text).")
        )
    } else {
        let task = if note.is_empty() {
            "以本格已有情节为基础，推进具体的用户操作、产品反馈与情绪变化。".to_owned()
        } else {
            format!("请将以下本格补充想法具体落实到标题和描述中：{note}")
        };
        (
            "你是设计思维故事板编剧。严格按 JSON Schema 用中文输出单格结果。",
            format!("共 {count} 格故事板大纲：\n{outline}\n主人公：{persona}\nHMW 挑战：{hmw}\n设计点子：{idea}\n视觉锚点：{anchor}\n本格原画面提示：{visual}\n\n只改写第 {no} 格，与前后格自然衔接。{task}\n把简短想法扩写为具体动作和场景。输出 desc（本格修改后的完整情节，含交互细节）、title（4-7 字简短标题，不含编号）、imagePrompt（极简铅笔线条单镜头，呈现动作与核心道具，画面中无文字、气泡）。")
        )
    }
}

fn rewrite_fields(ws: &Value, index: usize, result: &Value) -> EditResult<Value> {
    let title = text(result, "title").trim();
    let desc = text(result, "desc").trim();
    let stripped = title.trim_start_matches(|c: char| c.is_ascii_digit() || "·. -".contains(c));
    if desc.is_empty() {
        return Err((
            StatusCode::BAD_GATEWAY,
            "未收到完整的分镜文案，已保留原稿。".into(),
        ));
    }
    let mut fields = json!({"desc": desc});
    // A short idea may produce just the scene. Leave the existing title and
    // prompt untouched when the model omits them or returns only a number.
    if !stripped.is_empty() {
        fields["title"] = json!(format!("{:02} · {stripped}", index + 1));
    }
    let prompt = text(result, "imagePrompt").trim();
    if !prompt.is_empty() && text(&frames(ws)[index], "imagePrompt").trim().is_empty() {
        fields["imagePrompt"] = json!(prompt);
    }
    Ok(fields)
}

pub async fn infer_frame(
    store: &crate::Store,
    id: &str,
    mut draft: Value,
    body: &Value,
    model: &str,
    port: u16,
) -> EditResult<(Value, Value)> {
    let edit = FrameEdit::prepare(&mut draft, body)?;
    let (system, prompt) = rewrite_prompt(&draft, edit.index);
    let schema = json!({
        "type": "object",
        "required": ["desc"],
        "properties": {
            "desc": { "type": "string", "minLength": 1 },
            "title": { "type": "string" },
            "imagePrompt": { "type": "string" }
        }
    });
    let result = ollama::generate_json(model, port, system, &prompt, schema, 0.3, 800)
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, e))?;
    let fields = rewrite_fields(&draft, edit.index, &result)?;
    let mut latest = store
        .load_workshop(id)
        .ok_or((StatusCode::NOT_FOUND, "未找到工作坊".into()))?;
    let frame = edit.apply(&draft, &mut latest, fields)?;
    latest["engine"]["lang"] = draft["engine"]["lang"].clone();
    upsert_storyboard_gallery_entry(&mut latest, false, None);
    Ok((latest, frame))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workshop() -> Value {
        json!({"steps":[{},{},{},{},{"storyboardGallery":[{"id":"old","frames":[{"title":"原版"}]}]}]})
    }

    fn board(count: usize) -> Value {
        let mut ws = workshop();
        let rows = (0..count)
            .map(|i| {
                json!({
                    "title":format!("场景{i}"), "desc":format!("第 {i} 段"),
                    "imagePrompt": "保留站牌", "iterationNote": format!("调整{i}"), "dataUrl":""
                })
            })
            .collect::<Vec<_>>();
        update_frames(&mut ws, &json!({"frames":rows})).unwrap();
        ws
    }

    #[test]
    fn a_single_image_initializes_the_right_size_and_never_claims_the_whole_board() {
        for total in [6, 9] {
            let mut latest = workshop();
            let mut draft = latest.clone();
            let edit = FrameEdit::prepare(
                &mut draft,
                &json!({
                    "frameIndex":total-1, "totalFrames":total, "frameTitle":"修改文字",
                    "frameDesc":"描述", "imagePrompt":"自定义", "iterationNote":"增加行人"
                }),
            )
            .unwrap();
            let frame = edit
                .apply_image(
                    &draft,
                    &mut latest,
                    json!({
                        "dataUrl":"generated", "imagePrompt":"expanded", "title":"autofilled",
                        "englishPrompt":"renderer input"
                    }),
                )
                .unwrap();
            assert_eq!(frames(&latest).len(), total);
            assert!(!edit.just_completed(&latest));
            assert_eq!(frame["title"], "修改文字");
            assert_eq!(frame["desc"], "描述");
            assert_eq!(frame["imagePrompt"], "自定义");
            assert_eq!(frame["iterationNote"], "增加行人");
            assert_eq!(frame["englishPrompt"], "renderer input");
        }
    }

    #[test]
    fn batch_generation_only_updates_the_active_gallery_and_finishes_once() {
        for count in [6, 9] {
            let mut latest = board(count);
            let id = active_id(&latest).to_owned();
            for (n, i) in (0..count).rev().chain([0]).enumerate() {
                let mut draft = latest.clone();
                let edit = FrameEdit::prepare(
                    &mut draft,
                    &json!({
                        "storyboardId":id, "frameIndex":i, "totalFrames":count
                    }),
                )
                .unwrap();
                let data = format!("img{i}");
                edit.apply_image(&draft, &mut latest, json!({"dataUrl":data}))
                    .unwrap();
                upsert_storyboard_gallery_entry(&mut latest, false, None);
                assert_eq!(edit.just_completed(&latest), n == count - 1);
                assert_eq!(active_id(&latest), id);
            }
            let gallery = latest["steps"][4]["storyboardGallery"].as_array().unwrap();
            assert_eq!(gallery.len(), 2);
            assert_eq!(gallery[0]["frames"][0]["title"], "原版");
            assert_eq!(gallery[1]["frames"], latest["steps"][4]["storyboardFrames"]);
            for (i, f) in frames(&latest).iter().enumerate() {
                assert_eq!(f["dataUrl"], format!("img{i}"));
                assert_eq!(f["iterationNote"], format!("调整{i}"));
                assert_eq!(f["imagePrompt"], "保留站牌");
            }
        }
    }

    #[test]
    fn rewrite_uses_the_current_idea_and_keeps_the_sketch_and_manual_prompt() {
        let mut latest = board(6);
        latest["steps"][4]["storyboardFrames"][2]["dataUrl"] = json!("sketch");
        for (note, expected) in [(Value::Null, "改成公交车"), (json!("改为火车"), "改为火车")]
        {
            let mut draft = latest.clone();
            let mut live = frames(&latest).to_vec();
            live[2]["iterationNote"] = json!("改成公交车");
            live[1]["desc"] = json!("不应覆盖");
            let edit = FrameEdit::prepare(
                &mut draft,
                &json!({
                    "frameIndex":2, "frames":live, "iterationNote":note
                }),
            )
            .unwrap();
            let (_, prompt) = rewrite_prompt(&draft, 2);
            assert!(prompt.contains(expected));
            assert!(!prompt.contains("调整1"));
            latest["steps"][4]["storyboardFrames"][1]["desc"] = json!("刚刚编辑过");
            let fields = rewrite_fields(
                &draft,
                2,
                &json!({
                    "title":"03 · 等车", "desc":"准备乘车", "imagePrompt":"去掉站牌"
                }),
            )
            .unwrap();
            let frame = edit.apply(&draft, &mut latest, fields).unwrap();
            assert_eq!(frame["title"], "03 · 等车");
            assert_eq!(frame["desc"], "准备乘车");
            assert_eq!(frame["iterationNote"], expected);
            assert_eq!(frame["imagePrompt"], "保留站牌");
            assert_eq!(frame["dataUrl"], "sketch");
            assert_eq!(frames(&latest)[1]["desc"], "刚刚编辑过");
        }
    }

    #[test]
    fn description_only_update_keeps_the_frame_title_and_prompt() {
        let draft = board(9);
        for response in [
            json!({"desc":"书架上有只猫。"}),
            json!({"title":"06 · ", "desc":"书架上有只猫。", "imagePrompt":""}),
        ] {
            let fields = rewrite_fields(&draft, 5, &response).unwrap();
            assert_eq!(fields, json!({"desc":"书架上有只猫。"}));
        }
        assert!(rewrite_fields(&draft, 5, &json!({"title":"橘猫", "desc":"  "})).is_err());
    }

    #[test]
    fn failed_or_stale_writes_leave_the_workshop_untouched() {
        let mut latest = board(6);
        latest["steps"][4]["storyboardFrames"][1]["dataUrl"] = json!("old");
        let mut draft = latest.clone();
        let edit = FrameEdit::prepare(&mut draft, &json!({"frameIndex":1})).unwrap();
        let before = latest.clone();
        assert!(rewrite_fields(&draft, 1, &json!({"title":"仅有标题"})).is_err());
        assert!(edit.apply_image(&draft, &mut latest, json!({})).is_err());
        assert!(FrameEdit::prepare(&mut latest, &json!({"frameIndex":6})).is_err());
        assert!(FrameEdit::prepare(&mut latest, &json!({"frameIndex":1,"totalFrames":9})).is_err());
        assert!(update_frames(&mut latest, &json!({"versionId":"old","frames":[{}]})).is_err());
        assert_eq!(latest, before);
        for path in [
            "/steps/4/activeStoryboardId",
            "/steps/4/storyboardFrames/1/desc",
        ] {
            let mut changed = before.clone();
            *changed.pointer_mut(path).unwrap() = json!("changed");
            latest = changed.clone();
            let err = edit
                .apply_image(&draft, &mut latest, json!({"dataUrl":"replaced"}))
                .unwrap_err();
            assert_eq!(err.0, StatusCode::CONFLICT);
            assert_eq!(latest, changed);
        }
    }
}
