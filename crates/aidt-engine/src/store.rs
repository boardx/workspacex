use chrono::Utc;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;
use uuid::Uuid;

pub(crate) struct CoverChange {
    pub version: String,
    previous: Option<(PathBuf, PathBuf)>,
    published: Option<PathBuf>,
}

impl CoverChange {
    pub fn commit(mut self) {
        self.published = None;
        if let Some((_, backup)) = self.previous.take() {
            let _ = fs::remove_file(backup);
        }
    }
}

impl Drop for CoverChange {
    fn drop(&mut self) {
        let original = self.previous.as_ref().map(|(path, _)| path);
        if self.published.as_ref() != original {
            if let Some(new) = &self.published {
                let _ = fs::remove_file(new);
            }
        }
        if let Some((original, backup)) = &self.previous {
            // Never discard the backup if an external file lock prevents a restore.
            if fs::rename(backup, original).is_ok() {
                // rename is a no-op when both paths still point to one inode.
                let _ = fs::remove_file(backup);
            }
        }
    }
}

pub struct Store {
    pub root_dir: PathBuf,
    pub data_dir: PathBuf,
    pub output_dir: PathBuf,
    pub models_dir: PathBuf,
    pub(crate) local_projects_lock: Mutex<()>,
    summary_cache: Mutex<HashMap<PathBuf, (SystemTime, Value)>>,
    // Only populated for an authorized, request-scoped project group execution.
    snapshot: Option<Mutex<Value>>,
}

impl Store {
    pub fn new() -> Self {
        let root_dir = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        let data_dir = std::env::var("AIDT_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| root_dir.join("data").join("workshops"));
        let output_dir = std::env::var("AIDT_OUTPUT_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| root_dir.join("output"));
        let models_dir = std::env::var("AIDT_MODELS_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| {
                data_dir
                    .parent()
                    .unwrap_or_else(|| Path::new("."))
                    .join("models")
            });

        let _ = fs::create_dir_all(&data_dir);
        let _ = fs::create_dir_all(&output_dir);
        let _ = fs::create_dir_all(&models_dir);

        Self {
            root_dir,
            data_dir,
            output_dir,
            models_dir,
            local_projects_lock: Mutex::new(()),
            summary_cache: Mutex::new(HashMap::new()),
            snapshot: None,
        }
    }

    #[allow(dead_code)]
    pub fn with_dirs(root_dir: PathBuf, data_dir: PathBuf, output_dir: PathBuf, models_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&data_dir);
        let _ = fs::create_dir_all(&output_dir);
        let _ = fs::create_dir_all(&models_dir);
        Self {
            root_dir,
            data_dir,
            output_dir,
            models_dir,
            local_projects_lock: Mutex::new(()),
            summary_cache: Mutex::new(HashMap::new()),
            snapshot: None,
        }
    }

    pub fn for_snapshot(&self, workshop: Value) -> Self {
        // Reuse only the runtime and model locations. No real workshop/output
        // directories are opened or created, even if the id matches a local one.
        let scratch = std::env::temp_dir().join(format!("aidt-snapshot-{}", Uuid::new_v4()));
        Self {
            root_dir: self.root_dir.clone(),
            data_dir: scratch.join("workshops"),
            output_dir: scratch.join("output"),
            models_dir: self.models_dir.clone(),
            local_projects_lock: Mutex::new(()),
            summary_cache: Mutex::new(HashMap::new()),
            snapshot: Some(Mutex::new(workshop)),
        }
    }

    pub fn is_snapshot(&self) -> bool {
        self.snapshot.is_some()
    }

    pub fn sanitize_id(id: &str) -> Result<String, String> {
        let safe: String = id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        if safe.is_empty() {
            return Err("无效的工作坊编号".to_string());
        }
        Ok(safe)
    }

    pub fn covers_dir(&self) -> PathBuf {
        let dir = self
            .data_dir
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("covers");
        let _ = fs::create_dir_all(&dir);
        dir
    }

    pub fn find_cover(&self, id: &str) -> Option<(PathBuf, &'static str)> {
        let safe = Self::sanitize_id(id).ok()?;
        for (ext, mime) in [("png", "image/png"), ("jpg", "image/jpeg"), ("webp", "image/webp"), ("svg", "image/svg+xml")] {
            let p = self.covers_dir().join(format!("{safe}.{ext}"));
            if p.is_file() {
                return Some((p, mime));
            }
        }
        None
    }

    pub fn remove_cover(&self, id: &str) {
        while let Some((p, _)) = self.find_cover(id) {
            if fs::remove_file(&p).is_err() {
                break;
            }
        }
    }

    pub(crate) fn decode_cover(data_url: &str) -> Result<(&'static str, Vec<u8>), String> {
        use base64::Engine;
        let (meta, payload) = data_url.split_once(";base64,").ok_or("封面图片格式无效")?;
        let ext = if meta.contains("jpeg") || meta.contains("jpg") {
            "jpg"
        } else if meta.contains("webp") {
            "webp"
        } else if meta.contains("svg") {
            "svg"
        } else {
            "png"
        };
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(payload.trim())
            .map_err(|e| format!("封面图片解码失败：{e}"))?;
        if bytes.len() > 12 * 1024 * 1024 {
            return Err("封面图片请控制在 12 MB 以内".into());
        }
        Ok((ext, bytes))
    }

    /// Stage a complete file first, then keep a reversible replacement until
    /// the project/workshop JSON is safely renamed. None is an explicit clear.
    pub(crate) fn replace_cover(
        &self,
        id: &str,
        image: Option<(&str, &[u8])>,
    ) -> io::Result<CoverChange> {
        let safe = Self::sanitize_id(id).map_err(io::Error::other)?;
        let dir = self.covers_dir();
        let nonce = Uuid::new_v4().simple().to_string();
        let staged = dir.join(format!("{nonce}.tmp"));
        let dest = image.map(|(ext, _)| dir.join(format!("{safe}.{ext}")));
        let mut change = CoverChange {
            version: if image.is_some() { nonce.clone() } else { String::new() },
            previous: None,
            published: None,
        };
        let install = || -> io::Result<()> {
            if let Some((_, bytes)) = image {
                let mut file = fs::File::create(&staged)?;
                file.write_all(bytes)?;
                file.sync_all()?;
            }
            if let Some((original, _)) = self.find_cover(&safe) {
                let backup = dir.join(format!("{nonce}.bak"));
                if Some(&original) == dest.as_ref() {
                    // Preserve the old inode across the atomic same-name swap.
                    if fs::hard_link(&original, &backup).is_err() {
                        if let Err(e) = fs::copy(&original, &backup) {
                            let _ = fs::remove_file(backup);
                            return Err(e);
                        }
                    }
                } else {
                    fs::rename(&original, &backup)?;
                }
                change.previous = Some((original, backup));
            }
            if let Some(path) = dest {
                fs::rename(&staged, &path)?;
                change.published = Some(path);
            }
            Ok(())
        };
        install().map_err(|e| {
            let _ = fs::remove_file(staged);
            e
        })?;
        Ok(change)
    }

    #[cfg(test)]
    pub fn save_cover_data_url(&self, id: &str, data_url: &str) -> Result<String, String> {
        let (ext, bytes) = Self::decode_cover(data_url)?;
        let change = self.replace_cover(id, Some((ext, &bytes))).map_err(|e| e.to_string())?;
        let version = change.version.clone();
        change.commit();
        Ok(version)
    }

    pub fn create_empty_workshop(&self, title: &str, team_name: &str, members: &str) -> Value {
        let short_id = Uuid::new_v4().simple().to_string();
        let clean_title = if title.trim().is_empty() {
            "设计思维工作坊"
        } else {
            title.trim()
        };
        let id = format!("ws-{}", &short_id[..8]);
        let now = Utc::now().to_rfc3339();
        let steps: Vec<Value> = (0..6)
            .map(|_| {
                json!({
                    "confirmed": false,
                    "needsReview": false,
                    "ready": false,
                    "canConfirm": false,
                    "fields": {},
                    "notes": [],
                    "candidates": Value::Null,
                    "chosen": Value::Null,
                    "studentQuestion": "",
                    "guideDraft": Value::Null,
                    "guideVersion": 0,
                    "discoveryPhoto": Value::Null,
                    "interviewTranscript": "",
                    "interviewQuotes": [],
                    "personaChosen": Value::Null,
                    "personaDetails": Value::Null,
                    "hmwOriginal": Value::Null,
                    "hmwRewrites": [],
                    "hmwChoice": Value::Null,
                    "ideas": {
                        "phase": "start",
                        "sketches": [],
                        "seed": "",
                        "method": "S · 替换",
                        "scamperQuestion": "",
                        "variants": [],
                        "votes": {}
                    },
                    "prototypeImage": Value::Null,
                    "customPrototypeImage": Value::Null,
                    "generatedPrompt": Value::Null,
                    "storyboardPanels": [],
                    "storyApproved": false,
                    "feedbackGrid": Value::Null,
                    "testChecklist": Value::Null
                })
            })
            .collect();

        json!({
            "id": id,
            "title": clean_title,
            "teamName": team_name.trim(),
            "members": members.trim(),
            "createdAt": now,
            "updatedAt": now,
            "engine": {
                "port": 11434,
                "model": "qwen3.5:4b"
            },
            "steps": steps,
            "artifacts": {
                "drafts": vec![Value::Null; 10],
                "saved": vec![Value::Null; 10]
            },
            "report": {
                "markdown": Value::Null,
                "confirmed": false,
                "facts": {}
            }
        })
    }

    fn ws_path(&self, id: &str) -> Result<PathBuf, String> {
        let safe = Self::sanitize_id(id)?;
        Ok(self.data_dir.join(format!("{safe}.json")))
    }

    pub fn list_workshops(&self) -> Vec<Value> {
        self.workshop_inventory().0
    }

    pub(crate) fn workshop_inventory(&self) -> (Vec<Value>, usize) {
        let mut items: Vec<Value> = Vec::new();
        let mut cache = self.summary_cache.lock().unwrap_or_else(|e| e.into_inner());
        let mut live_paths = std::collections::HashSet::new();
        if let Ok(entries) = fs::read_dir(&self.data_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("json") {
                    continue;
                }
                live_paths.insert(path.clone());
                let mtime = entry
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .unwrap_or(SystemTime::UNIX_EPOCH);
                if let Some((cached_mtime, cached_val)) = cache.get(&path) {
                    if *cached_mtime == mtime {
                        items.push(cached_val.clone());
                        continue;
                    }
                }
                if let Ok(raw) = fs::read_to_string(&path) {
                    if let Ok(data) = serde_json::from_str::<Value>(&raw) {
                        let Some(id) = data.get("id").and_then(Value::as_str) else { continue; };
                        if Self::sanitize_id(id).as_deref() != Ok(id) || self.ws_path(id).ok().as_ref() != Some(&path) {
                            continue;
                        }
                        let confirmed_count = data
                            .get("steps")
                            .and_then(|s| s.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter(|st| st.get("confirmed").and_then(|b| b.as_bool()).unwrap_or(false))
                                    .count()
                            })
                            .unwrap_or(0);
                        let mut summary = json!({
                            "id": data.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                            "title": data.get("title").and_then(|v| v.as_str()).unwrap_or("未命名工作坊"),
                            "teamName": data.get("teamName").and_then(|v| v.as_str()).unwrap_or(""),
                            "members": data.get("members").and_then(|v| v.as_str()).unwrap_or(""),
                            "updatedAt": data.get("updatedAt").or_else(|| data.get("createdAt")).and_then(|v| v.as_str()).unwrap_or(""),
                            "confirmedCount": confirmed_count,
                            "reportConfirmed": data.pointer("/report/confirmed").and_then(|v| v.as_bool()).unwrap_or(false),
                            "tags": data.get("tags").cloned().filter(|v| v.is_array()).unwrap_or_else(|| json!([])),
                            "coverUrl": data
                                .get("coverVersion")
                                .and_then(|v| v.as_str())
                                .filter(|v| !v.is_empty())
                                .map(|ver| format!(
                                    "/api/workshops/{}/cover?v={}",
                                    data.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                                    ver
                                ))
                                .unwrap_or_default(),
                        });
                        if let Some(project) = data.get("localProjectId").and_then(Value::as_str) {
                            summary["localProjectId"] = json!(project);
                            if let Some(details) = data.get("localGroupDetails").filter(|v| v.is_object()) {
                                summary["localGroupDetails"] = details.clone();
                            }
                        }
                        cache.insert(path, (mtime, summary.clone()));
                        items.push(summary);
                    }
                }
            }
        }
        cache.retain(|k, _| live_paths.contains(k));
        items.sort_by(|a, b| {
            let ta = a.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
            let tb = b.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
            tb.cmp(ta)
        });
        let skipped = live_paths.len().saturating_sub(items.len());
        (items, skipped)
    }

    pub fn load_workshop(&self, id: &str) -> Option<Value> {
        if let Some(snapshot) = &self.snapshot {
            let ws = snapshot.lock().ok()?;
            return (ws["id"].as_str() == Some(id)).then(|| ws.clone());
        }
        let path = self.ws_path(id).ok()?;
        let raw = fs::read_to_string(path).ok()?;
        let mut workshop: Value = serde_json::from_str(&raw).ok()?;
        crate::local_projects::apply_project_title(self, &mut workshop);
        Some(workshop)
    }

    #[allow(dead_code)]
    pub fn get_workshop(&self, id: &str) -> Option<Value> {
        self.load_workshop(id)
    }

    pub fn save_workshop_preserving_timestamp(
        &self,
        ws: &mut Value,
        preserve_updated_at: bool,
    ) -> Result<(), String> {
        let id = ws
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "缺少工作坊编号".to_string())?
            .to_string();
        let has_existing_ts = ws
            .get("updatedAt")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.trim().is_empty());
        if let Some(obj) = ws.as_object_mut() {
            if !preserve_updated_at || !has_existing_ts {
                obj.insert("updatedAt".to_string(), json!(Utc::now().to_rfc3339()));
            }
        }
        if let Some(snapshot) = &self.snapshot {
            let mut current = snapshot.lock().map_err(|_| "小组工作坊快照不可用")?;
            if current["id"].as_str() != Some(&id) {
                return Err("小组工作坊编号不匹配".into());
            }
            *current = ws.clone();
            return Ok(());
        }
        let path = self.ws_path(&id)?;
        let safe = Self::sanitize_id(&id)?;
        let tmp_path = self.data_dir.join(format!("{safe}.{}.json.tmp", Uuid::new_v4().simple()));
        let content = serde_json::to_string_pretty(ws).map_err(|e| e.to_string())?;
        fs::write(&tmp_path, content).and_then(|_| fs::rename(&tmp_path, &path)).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            e.to_string()
        })?;
        let mut cache = self.summary_cache.lock().unwrap_or_else(|e| e.into_inner());
        cache.remove(&path);
        Ok(())
    }

    pub fn save_workshop(&self, ws: &mut Value) -> Result<Value, String> {
        self.save_workshop_preserving_timestamp(ws, false)?;
        Ok(ws.clone())
    }

    pub fn get_or_create_default(&self) -> Value {
        let list = self.list_workshops();
        if let Some(first) = list.first() {
            if let Some(id) = first.get("id").and_then(|v| v.as_str()) {
                if let Some(ws) = self.load_workshop(id) {
                    return ws;
                }
            }
        }
        let mut ws = self.create_empty_workshop("设计思维工作坊 · 第 1 轮", "", "");
        let _ = self.save_workshop(&mut ws);
        ws
    }

    pub fn delete_workshop(&self, id: &str) -> Result<(), String> {
        let path = self.ws_path(id)?;
        fs::remove_file(&path).map_err(|e| e.to_string())?;
        if let Ok(mut cache) = self.summary_cache.lock() {
            cache.remove(&path);
        }
        self.remove_cover(id);
        if let Ok(safe) = Self::sanitize_id(id) {
            let asset_dir = self.data_dir.join(&safe);
            if asset_dir.is_dir() {
                let _ = fs::remove_dir_all(&asset_dir);
            }
        }
        Ok(())
    }

    pub fn export_outputs(&self, ws: &Value) -> PathBuf {
        let raw_id = ws.get("id").and_then(|v| v.as_str()).unwrap_or("default");
        let id = Self::sanitize_id(raw_id).unwrap_or_else(|_| "default".to_string());
        let dir = self.output_dir.join(id);
        if self.is_snapshot() {
            return dir;
        }
        let _ = fs::create_dir_all(&dir);
        if let Ok(s) = serde_json::to_string_pretty(ws) {
            let _ = fs::write(dir.join("workshop-snapshot.json"), s);
        }
        if let Some(md) = ws.pointer("/report/markdown").and_then(|v| v.as_str()) {
            let _ = fs::write(dir.join("project-report.md"), md);
        }
        dir
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;

    fn make_temp_store() -> (Store, PathBuf) {
        let base = std::env::temp_dir().join(format!("aidt-store-test-{}", Uuid::new_v4().simple()));
        let store = Store::with_dirs(
            base.clone(),
            base.join("data"),
            base.join("output"),
            base.join("models"),
        );
        (store, base)
    }

    #[test]
    fn test_store_crud_and_cache_invalidation() {
        let (store, base) = make_temp_store();
        let mut ws = store.create_empty_workshop("测试工作坊 A", "第一组", "张三、李四");
        let id = ws["id"].as_str().unwrap().to_string();
        store.save_workshop(&mut ws).unwrap();

        let list1 = store.list_workshops();
        assert_eq!(list1.len(), 1);
        assert_eq!(list1[0]["title"], "测试工作坊 A");

        // Immediate second save within the same filesystem mtime tick must invalidate summary_cache
        ws["title"] = json!("测试工作坊 B");
        store.save_workshop(&mut ws).unwrap();
        let list2 = store.list_workshops();
        assert_eq!(list2.len(), 1);
        assert_eq!(list2[0]["title"], "测试工作坊 B");

        store.delete_workshop(&id).unwrap();
        assert!(store.load_workshop(&id).is_none());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_store_concurrent_saves_no_tmp_collision() {
        use std::sync::Arc;
        let (store, base) = make_temp_store();
        let store = Arc::new(store);
        let mut ws = store.create_empty_workshop("并发测试", "", "");
        let id = ws["id"].as_str().unwrap().to_string();
        store.save_workshop(&mut ws).unwrap();

        let mut handles = Vec::new();
        for i in 0..8 {
            let st = Arc::clone(&store);
            let mut copy = ws.clone();
            handles.push(std::thread::spawn(move || {
                copy["title"] = json!(format!("并发版本-{i}"));
                st.save_workshop(&mut copy).unwrap();
            }));
        }
        for h in handles {
            h.join().unwrap();
        }
        let loaded = store.load_workshop(&id).expect("workshop JSON must remain valid after concurrent saves");
        assert!(loaded["title"].as_str().unwrap().starts_with("并发版本-"));
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_store_cover_lifecycle_and_traversal_guard() {
        let (store, base) = make_temp_store();
        assert!(Store::sanitize_id("").is_err());
        assert!(Store::sanitize_id("../../../").is_err());
        assert_eq!(Store::sanitize_id("ws_123-abc").unwrap(), "ws_123-abc");

        let mut ws = store.create_empty_workshop("封面测试", "", "");
        let id = ws["id"].as_str().unwrap().to_string();
        store.save_workshop(&mut ws).unwrap();

        let fake_png = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b"\x89PNG\r\n\x1a\n1234"));
        let ver = store.save_cover_data_url(&id, &fake_png).unwrap();
        assert!(!ver.is_empty());
        assert!(store.find_cover(&id).is_some());

        // Deleting workshop must also remove its cover file
        store.delete_workshop(&id).unwrap();
        assert!(store.find_cover(&id).is_none());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_store_skips_corrupt_json_gracefully() {
        let (store, base) = make_temp_store();
        fs::write(store.data_dir.join("broken.json"), "{ not valid json").unwrap();
        let list = store.list_workshops();
        assert!(list.is_empty());
        assert!(store.load_workshop("broken").is_none());
        let _ = fs::remove_dir_all(&base);
    }

    fn make_temp_app_state() -> (std::sync::Arc<crate::AppState>, PathBuf) {
        let (store, base) = make_temp_store();
        let state = std::sync::Arc::new(crate::AppState {
            store,
            models: crate::models::ModelManager::new(),
            port: 3456,
            started_at: std::time::Instant::now(),
        });
        (state, base)
    }

    async fn parse_resp_json(resp: axum::response::Response) -> (axum::http::StatusCode, Value) {
        let status = resp.status();
        let bytes = axum::body::to_bytes(resp.into_body(), 8 * 1024 * 1024)
            .await
            .unwrap();
        let val: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({}));
        (status, val)
    }

    #[tokio::test]
    async fn hydrate_preserves_exact_id_steps_artifacts_report_and_timestamp() {
        use axum::{extract::State, http::StatusCode, Json};
        let (state, base) = make_temp_app_state();
        let cloud_steps: Vec<Value> = (0..6)
            .map(|idx| {
                json!({
                    "index": idx,
                    "messages": [
                        { "role": "user", "content": format!("step-{idx}-question") },
                        { "role": "assistant", "content": format!("step-{idx}-guidance") }
                    ],
                    "summary": format!("summary-{idx}"),
                    "completed": idx < 4,
                    "fields": { "阶段记录": format!("field-{idx}") }
                })
            })
            .collect();
        let mut drafts = vec![Value::Null; 10];
        let mut saved = vec![Value::Null; 10];
        drafts[0] = json!("<div>draft-card-0</div>");
        saved[0] = json!("<div>saved-card-0</div>");
        saved[3] = json!("<div>saved-persona-3</div>");

        let payload = json!({
            "workshopId": "ws-cloud-01",
            "title": "云端同步设计思维工作坊",
            "teamName": "先锋共创组",
            "members": ["Alice", "Bob"],
            "steps": cloud_steps,
            "artifacts": {
                "drafts": drafts,
                "saved": saved,
                "canvasMarkdown": { "0": "# Card 0" }
            },
            "report": {
                "markdown": "# 云端工作坊结项报告\n\n## 一、项目背景\n完整云端内容。",
                "confirmed": true,
                "source": "local-llm",
                "model": "qwen3.5:4b",
                "generatedAt": "2026-12-16T09:29:00Z",
                "facts": { "2.2": "先锋共创组分工明确" }
            },
            "updatedAt": "2026-12-16T09:30:00Z"
        });

        let resp = crate::api_create_workshop(State(state.clone()), Json(payload)).await;
        let (status, body) = parse_resp_json(resp).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["ok"], true);
        assert_eq!(body["hydrated"], true);
        assert_eq!(body["workshop"]["id"], "ws-cloud-01");

        let list = state.store.list_workshops();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["id"], "ws-cloud-01");
        assert_eq!(list[0]["title"], "云端同步设计思维工作坊");
        assert_eq!(list[0]["teamName"], "先锋共创组");
        assert_eq!(list[0]["members"], "Alice, Bob");
        assert_eq!(list[0]["updatedAt"], "2026-12-16T09:30:00Z");
        assert_eq!(list[0]["confirmedCount"], 4);
        assert_eq!(list[0]["reportConfirmed"], true);

        let loaded = state.store.load_workshop("ws-cloud-01").expect("hydrated workshop must load");
        assert_eq!(loaded["id"], "ws-cloud-01");
        assert_eq!(loaded["updatedAt"], "2026-12-16T09:30:00Z");
        assert_eq!(loaded["currentStep"], 4);
        assert_eq!(loaded["steps"].as_array().unwrap().len(), 6);
        assert_eq!(loaded["steps"][2]["messages"][0]["content"], "step-2-question");
        assert_eq!(loaded["steps"][2]["fields"]["阶段记录"], "field-2");
        assert_eq!(loaded["steps"][3]["completed"], true);
        assert_eq!(loaded["steps"][3]["confirmed"], true);
        assert_eq!(loaded["steps"][4]["completed"], false);
        assert_eq!(loaded["artifacts"]["saved"][0], "<div>saved-card-0</div>");
        assert_eq!(loaded["artifacts"]["saved"][3], "<div>saved-persona-3</div>");
        assert_eq!(loaded["artifacts"]["canvasMarkdown"]["0"], "# Card 0");
        assert_eq!(loaded["report"]["source"], "local-llm");
        assert_eq!(loaded["report"]["confirmed"], true);
        assert_eq!(loaded["report"]["model"], "qwen3.5:4b");
        assert!(loaded["report"]["markdown"].as_str().unwrap().contains("云端工作坊结项报告"));
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn hydrate_idempotent_repeated_pull_no_duplicates() {
        use axum::{
            extract::{Path as AxumPath, State},
            http::StatusCode,
            Json,
        };
        let (state, base) = make_temp_app_state();
        let pull_v1 = json!({
            "workshopId": "ws-cloud-01",
            "title": "第一次拉取",
            "members": "Alice, Bob",
            "steps": [{ "summary": "v1", "completed": true }],
            "updatedAt": "2026-12-16T10:00:00Z"
        });
        let pull_v2 = json!({
            "workshopId": "ws-cloud-01",
            "title": "第二次拉取更新",
            "members": "Alice, Bob, Carol",
            "steps": [
                { "summary": "v2-step0", "completed": true },
                { "summary": "v2-step1", "completed": true }
            ],
            "updatedAt": "2026-12-16T10:05:00Z"
        });

        let (s1, _) = parse_resp_json(crate::api_create_workshop(State(state.clone()), Json(pull_v1)).await).await;
        let (s2, _) = parse_resp_json(crate::api_create_workshop(State(state.clone()), Json(pull_v2)).await).await;
        assert_eq!(s1, StatusCode::OK);
        assert_eq!(s2, StatusCode::OK);

        let list_after_posts = state.store.list_workshops();
        assert_eq!(list_after_posts.len(), 1, "repeated pulls must NEVER create duplicate ws-* files");
        assert_eq!(list_after_posts[0]["id"], "ws-cloud-01");
        assert_eq!(list_after_posts[0]["title"], "第二次拉取更新");
        assert_eq!(list_after_posts[0]["updatedAt"], "2026-12-16T10:05:00Z");

        // Explicit PUT /api/workshops/:id (keep-cloud conflict resolution) also updates in place
        let put_v3 = json!({
            "title": "冲突解决保留云端版本",
            "steps": [{ "summary": "v3-step0", "completed": true }],
            "report": { "markdown": "# Keep Cloud", "confirmed": true, "source": "cloud-llm" },
            "updatedAt": "2026-12-16T10:10:00Z"
        });
        let (s3, b3) = parse_resp_json(
            crate::api_put_hydrated_workshop(
                State(state.clone()),
                AxumPath("ws-cloud-01".to_string()),
                Json(put_v3),
            )
            .await,
        )
        .await;
        assert_eq!(s3, StatusCode::OK);
        assert_eq!(b3["hydrated"], true);
        let final_list = state.store.list_workshops();
        assert_eq!(final_list.len(), 1);
        let loaded = state.store.load_workshop("ws-cloud-01").unwrap();
        assert_eq!(loaded["title"], "冲突解决保留云端版本");
        assert_eq!(loaded["updatedAt"], "2026-12-16T10:10:00Z");
        assert_eq!(loaded["report"]["source"], "cloud-llm");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn hydrate_sparse_payload_pads_6_steps_and_10_artifact_slots() {
        let (store, base) = make_temp_store();
        let sparse = json!({
            "workshopId": "ws-sparse-02",
            "title": "Sparse",
            "steps": [],
            "artifacts": {},
            "report": "# Markdown string"
        });
        let mut ws = store
            .upsert_hydrated_workshop(&sparse, None)
            .expect("sparse hydration must succeed");

        assert_eq!(ws["id"], "ws-sparse-02");
        assert_eq!(ws["title"], "Sparse");
        assert_eq!(ws["steps"].as_array().unwrap().len(), 6);
        assert_eq!(ws["artifacts"]["drafts"].as_array().unwrap().len(), 10);
        assert_eq!(ws["artifacts"]["saved"].as_array().unwrap().len(), 10);
        assert_eq!(ws["report"]["markdown"], "# Markdown string");
        assert_eq!(ws["report"]["confirmed"], false);
        assert!(ws["report"]["facts"].is_object());

        // Verify IndexMut access across all 6 steps and all 10 artifact slots NEVER panics
        for idx in 0..6 {
            assert!(ws["steps"][idx]["messages"].is_array());
            assert!(ws["steps"][idx]["notes"].is_array());
            ws["steps"][idx]["fields"]["测试键"] = json!(format!("val-{idx}"));
        }
        for slot in 0..10 {
            ws["artifacts"]["drafts"][slot] = json!(format!("draft-{slot}"));
            ws["artifacts"]["saved"][slot] = json!(format!("saved-{slot}"));
        }

        // Also verify object-keyed steps ("0".."5") and array-shaped artifacts adapt cleanly
        let object_steps_payload = json!({
            "id": "ws-sparse-02",
            "steps": { "2": { "summary": "HMW 阶段更新", "completed": true } },
            "artifacts": ["card-slot-0", "card-slot-1"]
        });
        let updated = store
            .upsert_hydrated_workshop(&object_steps_payload, None)
            .expect("object steps + array artifacts hydration must succeed");
        assert_eq!(updated["steps"].as_array().unwrap().len(), 6);
        assert_eq!(updated["steps"][2]["summary"], "HMW 阶段更新");
        assert_eq!(updated["steps"][2]["confirmed"], true);
        assert_eq!(updated["artifacts"]["saved"].as_array().unwrap().len(), 10);
        assert_eq!(updated["artifacts"]["saved"][0], "card-slot-0");
        assert_eq!(updated["artifacts"]["saved"][1], "card-slot-1");
        assert_eq!(updated["artifacts"]["items"].as_array().unwrap().len(), 2);
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn hydrate_rejects_path_traversal_and_id_mismatch_fail_closed() {
        use axum::{
            extract::{Path as AxumPath, State},
            http::StatusCode,
            Json,
        };
        let (state, base) = make_temp_app_state();
        let bad_ids = [
            "../evil",
            "ws/evil",
            "ws\\evil",
            "..\\evil",
            "ws..evil",
            "",
            "   ",
            "ws\0null",
        ];
        for bad in bad_ids {
            assert!(
                Store::validate_exact_workshop_id(bad).is_err(),
                "expected validate_exact_workshop_id to reject {bad:?}"
            );
            let (status, body) = parse_resp_json(
                crate::api_create_workshop(
                    State(state.clone()),
                    Json(json!({ "workshopId": bad, "title": "Evil" })),
                )
                .await,
            )
            .await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "POST must reject {bad:?} with 400");
            assert_eq!(body["ok"], false);
            assert_eq!(body["error"], "hydration_failed");
        }

        // > 128 chars rejected
        let too_long = "w".repeat(129);
        assert!(Store::validate_exact_workshop_id(&too_long).is_err());

        // Path "ws-a" vs body "ws-b" mismatch rejected with 400
        let (mismatch_status, mismatch_body) = parse_resp_json(
            crate::api_put_hydrated_workshop(
                State(state.clone()),
                AxumPath("ws-a".to_string()),
                Json(json!({ "workshopId": "ws-b", "title": "Mismatch" })),
            )
            .await,
        )
        .await;
        assert_eq!(mismatch_status, StatusCode::BAD_REQUEST);
        assert_eq!(mismatch_body["ok"], false);
        assert!(mismatch_body["message"]
            .as_str()
            .unwrap_or("")
            .contains("workshop_id_mismatch"));

        // Body workshopId vs id mismatch also rejected with 400
        let (body_mismatch, _) = parse_resp_json(
            crate::api_create_workshop(
                State(state.clone()),
                Json(json!({ "workshopId": "ws-a", "id": "ws-b" })),
            )
            .await,
        )
        .await;
        assert_eq!(body_mismatch, StatusCode::BAD_REQUEST);

        // Zero files written anywhere in data_dir or parent base
        assert!(state.store.list_workshops().is_empty());
        let data_files: Vec<_> = fs::read_dir(&state.store.data_dir)
            .unwrap()
            .flatten()
            .collect();
        assert!(data_files.is_empty(), "fail-closed rejection must write zero files");
        assert!(!base.join("evil.json").exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn normal_create_without_id_unchanged() {
        use axum::{extract::State, http::StatusCode, Json};
        let (state, base) = make_temp_app_state();

        let direct = state.store.create_empty_workshop("本地新建工作坊", "第三组", "赵六");
        let direct_id = direct["id"].as_str().unwrap();
        assert!(direct_id.starts_with("ws-"));
        assert_eq!(direct_id.len(), 11);
        assert!(direct_id[3..].chars().all(|c| c.is_ascii_hexdigit()));

        let (status, body) = parse_resp_json(
            crate::api_create_workshop(
                State(state.clone()),
                Json(json!({
                    "title": "UI 新建工作坊",
                    "teamName": "第三组",
                    "members": "赵六"
                })),
            )
            .await,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.get("hydrated").is_none());
        let http_id = body["workshop"]["id"].as_str().unwrap();
        assert!(http_id.starts_with("ws-"));
        assert_eq!(http_id.len(), 11);
        assert!(http_id[3..].chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(body["workshop"]["steps"].as_array().unwrap().len(), 6);
        assert_eq!(body["workshop"]["artifacts"]["drafts"].as_array().unwrap().len(), 10);
        assert!(state.store.load_workshop(http_id).is_some());
        let _ = fs::remove_dir_all(&base);
    }
}
