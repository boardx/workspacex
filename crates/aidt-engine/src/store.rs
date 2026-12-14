use chrono::Utc;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;
use uuid::Uuid;

pub struct Store {
    pub root_dir: PathBuf,
    pub data_dir: PathBuf,
    pub output_dir: PathBuf,
    pub models_dir: PathBuf,
    summary_cache: Mutex<HashMap<PathBuf, (SystemTime, Value)>>,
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
            summary_cache: Mutex::new(HashMap::new()),
        }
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
        let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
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

    /// Save a data-URL cover image; returns a new cache-busting version string.
    pub fn save_cover_data_url(&self, id: &str, data_url: &str) -> Result<String, String> {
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
        self.remove_cover(id);
        let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
        fs::write(self.covers_dir().join(format!("{safe}.{ext}")), bytes).map_err(|e| e.to_string())?;
        Ok(Utc::now().timestamp_millis().to_string())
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
        let safe: String = id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        if safe.is_empty() {
            return Err("无效的工作坊编号".to_string());
        }
        Ok(self.data_dir.join(format!("{safe}.json")))
    }

    pub fn list_workshops(&self) -> Vec<Value> {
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
                        let confirmed_count = data
                            .get("steps")
                            .and_then(|s| s.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter(|st| st.get("confirmed").and_then(|b| b.as_bool()).unwrap_or(false))
                                    .count()
                            })
                            .unwrap_or(0);
                        let summary = json!({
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
        items
    }

    pub fn load_workshop(&self, id: &str) -> Option<Value> {
        let path = self.ws_path(id).ok()?;
        let raw = fs::read_to_string(path).ok()?;
        serde_json::from_str(&raw).ok()
    }

    pub fn save_workshop(&self, ws: &mut Value) -> Result<Value, String> {
        let id = ws
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "缺少工作坊编号".to_string())?
            .to_string();
        if let Some(obj) = ws.as_object_mut() {
            obj.insert("updatedAt".to_string(), json!(Utc::now().to_rfc3339()));
        }
        let path = self.ws_path(&id)?;
        let tmp_path = path.with_extension("json.tmp");
        let content = serde_json::to_string_pretty(ws).map_err(|e| e.to_string())?;
        fs::write(&tmp_path, content).map_err(|e| e.to_string())?;
        fs::rename(&tmp_path, &path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            e.to_string()
        })?;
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

    pub fn delete_workshop(&self, id: &str) {
        if let Ok(path) = self.ws_path(id) {
            let _ = fs::remove_file(&path);
            if let Ok(mut cache) = self.summary_cache.lock() {
                cache.remove(&path);
            }
        }
        let safe: String = id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        if !safe.is_empty() {
            let asset_dir = self.data_dir.join(&safe);
            if asset_dir.is_dir() {
                let _ = fs::remove_dir_all(&asset_dir);
            }
        }
    }

    pub fn export_outputs(&self, ws: &Value) -> PathBuf {
        let id = ws.get("id").and_then(|v| v.as_str()).unwrap_or("default");
        let dir = self.output_dir.join(id);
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
