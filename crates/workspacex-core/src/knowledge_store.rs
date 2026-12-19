//! Stage 2 (R03–R04): Local SQLite Metadata + Multimodal Vector Store & Benchmark Ledger
//!
//! Storage Architecture (Scheme B):
//! - Cloud (`apps/api`): PostgreSQL + pgvector (untouched)
//! - Local Rust Runtime 2.0: SQLite metadata (`evidence_items`, `benchmark_runs`)
//!   + local vector index (`evidence_vectors`, LanceDB-compatible columnar/cosine seam).

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceIngestRequest {
    pub id: String,
    pub source_id: String,
    pub modality: String,
    pub content: String,
    #[serde(default)]
    pub vector: Vec<f32>,
    #[serde(default = "default_model_id")]
    pub model_id: String,
    #[serde(default = "default_model_version")]
    pub model_version: String,
    #[serde(default)]
    pub simulated: bool,
}

fn default_model_id() -> String {
    "qwen3-embedding:0.6b".to_string()
}

fn default_model_version() -> String {
    "q8_0".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceSearchRequest {
    #[serde(default)]
    pub query_text: String,
    #[serde(default)]
    pub query_vector: Vec<f32>,
    #[serde(default = "default_top_k")]
    pub top_k: usize,
    #[serde(default = "default_rerank")]
    pub rerank: bool,
}

fn default_top_k() -> usize {
    5
}

fn default_rerank() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceSearchHit {
    pub id: String,
    pub source_id: String,
    pub modality: String,
    pub content: String,
    pub score: f32,
    pub model_id: String,
    pub model_version: String,
    pub simulated: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkRecordRequest {
    pub model_id: String,
    pub capability: String,
    pub backend: String,
    pub chip: String,
    pub ram_gb: u64,
    pub ttft_ms: f64,
    pub tokens_per_sec: f64,
    pub peak_memory_mb: f64,
    #[serde(default)]
    pub quality_score: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeStoreStats {
    pub ok: bool,
    pub storage_mode: &'static str,
    pub db_path: Option<String>,
    pub cloud_engine: &'static str,
    pub local_metadata_engine: &'static str,
    pub local_vector_engine: &'static str,
    pub evidence_count: i64,
    pub vector_count: i64,
    pub benchmark_count: i64,
}

pub struct LocalKnowledgeStore {
    conn: Mutex<Connection>,
    storage_mode: &'static str,
    db_path: Option<String>,
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn encode_f32_le(vec: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(vec.len() * 4);
    for v in vec {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    bytes
}

fn decode_f32_le(bytes: &[u8]) -> Vec<f32> {
    bytes
        .chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.is_empty() || a.len() != b.len() {
        return 0.0;
    }
    let mut dot = 0.0f32;
    let mut na = 0.0f32;
    let mut nb = 0.0f32;
    for (x, y) in a.iter().zip(b.iter()) {
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom <= f32::EPSILON {
        0.0
    } else {
        dot / denom
    }
}

fn lexical_overlap_score(query: &str, content: &str) -> f32 {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return 0.0;
    }
    let c = content.to_lowercase();
    if c.contains(&q) {
        return 1.0;
    }
    let terms: Vec<&str> = q.split_whitespace().filter(|t| !t.is_empty()).collect();
    if terms.is_empty() {
        return 0.0;
    }
    let matched = terms.iter().filter(|t| c.contains(*t)).count();
    (matched as f32) / (terms.len() as f32)
}

impl LocalKnowledgeStore {
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| format!("sqlite memory open failed: {e}"))?;
        let store = Self {
            conn: Mutex::new(conn),
            storage_mode: "memory",
            db_path: None,
        };
        store.init_schema()?;
        Ok(store)
    }

    pub fn open_file(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|e| {
                    format!(
                        "create db dir failed for {}: {e}",
                        parent.display()
                    )
                })?;
            }
        }
        let conn = Connection::open(path)
            .map_err(|e| format!("sqlite file open failed for {}: {e}", path.display()))?;
        conn.busy_timeout(std::time::Duration::from_secs(5))
            .map_err(|e| format!("sqlite busy_timeout failed for {}: {e}", path.display()))?;
        let store = Self {
            conn: Mutex::new(conn),
            storage_mode: "file",
            db_path: Some(path.to_string_lossy().to_string()),
        };
        store.init_schema()?;
        Ok(store)
    }

    /// Open a knowledge store from an optional configured path, falling back to `default_path`
    /// (a persistent file) rather than silently degrading to in-memory storage.
    /// In-memory storage is only used when `":memory:"` is explicitly configured.
    pub fn open_configured(configured_path: Option<&Path>, default_path: &Path) -> Result<Self, String> {
        let target = configured_path.unwrap_or(default_path);
        if target == Path::new(":memory:") {
            return Self::open_in_memory();
        }
        Self::open_file(target)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "sqlite lock poisoned".to_string())?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA temp_store = MEMORY;
            PRAGMA cache_size = -16000;
            PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS evidence_items (
                id TEXT PRIMARY KEY,
                source_id TEXT NOT NULL,
                modality TEXT NOT NULL,
                content TEXT NOT NULL,
                model_id TEXT NOT NULL,
                model_version TEXT NOT NULL,
                simulated INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS evidence_vectors (
                evidence_id TEXT PRIMARY KEY,
                dims INTEGER NOT NULL,
                vector_blob BLOB NOT NULL,
                FOREIGN KEY(evidence_id) REFERENCES evidence_items(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS benchmark_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                model_id TEXT NOT NULL,
                capability TEXT NOT NULL,
                backend TEXT NOT NULL,
                chip TEXT NOT NULL,
                ram_gb INTEGER NOT NULL,
                ttft_ms REAL NOT NULL,
                tokens_per_sec REAL NOT NULL,
                peak_memory_mb REAL NOT NULL,
                quality_score REAL,
                recorded_at INTEGER NOT NULL
            );
            "#,
        )
        .map_err(|e| format!("sqlite schema init failed: {e}"))?;
        Ok(())
    }

    pub fn ingest(&self, req: &EvidenceIngestRequest) -> Result<i64, String> {
        let ts = now_unix_secs();
        let conn = self.conn.lock().map_err(|_| "sqlite lock poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO evidence_items (id, source_id, modality, content, model_id, model_version, simulated, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                req.id,
                req.source_id,
                req.modality,
                req.content,
                req.model_id,
                req.model_version,
                if req.simulated { 1 } else { 0 },
                ts
            ],
        )
        .map_err(|e| format!("sqlite insert evidence failed: {e}"))?;

        if !req.vector.is_empty() {
            let blob = encode_f32_le(&req.vector);
            conn.execute(
                "INSERT OR REPLACE INTO evidence_vectors (evidence_id, dims, vector_blob) VALUES (?1, ?2, ?3)",
                params![req.id, req.vector.len() as i64, blob],
            )
            .map_err(|e| format!("sqlite insert vector failed: {e}"))?;
        }
        Ok(ts)
    }

    pub fn search(&self, req: &EvidenceSearchRequest) -> Result<Vec<EvidenceSearchHit>, String> {
        let conn = self.conn.lock().map_err(|_| "sqlite lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT e.id, e.source_id, e.modality, e.content, e.model_id, e.model_version, e.simulated, e.created_at, v.vector_blob
                 FROM evidence_items e
                 LEFT JOIN evidence_vectors v ON e.id = v.evidence_id",
            )
            .map_err(|e| format!("sqlite prepare search failed: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                let blob: Option<Vec<u8>> = row.get(8)?;
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, i64>(6)? != 0,
                    row.get::<_, i64>(7)?,
                    blob,
                ))
            })
            .map_err(|e| format!("sqlite query search failed: {e}"))?;

        let mut hits: Vec<EvidenceSearchHit> = Vec::new();
        for row_res in rows {
            let (id, source_id, modality, content, model_id, model_version, simulated, created_at, blob) =
                row_res.map_err(|e| format!("sqlite row decode failed: {e}"))?;
            let vec_score = match (&blob, req.query_vector.is_empty()) {
                (Some(b), false) => cosine_similarity(&req.query_vector, &decode_f32_le(b)),
                _ => 0.0,
            };
            let lex_score = lexical_overlap_score(&req.query_text, &content);
            let combined = if req.query_vector.is_empty() {
                lex_score
            } else if req.rerank {
                0.75 * vec_score + 0.25 * lex_score
            } else {
                vec_score
            };
            hits.push(EvidenceSearchHit {
                id,
                source_id,
                modality,
                content,
                score: combined,
                model_id,
                model_version,
                simulated,
                created_at,
            });
        }

        hits.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
        hits.truncate(req.top_k.max(1).min(50));
        Ok(hits)
    }

    pub fn record_benchmark(&self, req: &BenchmarkRecordRequest) -> Result<i64, String> {
        let ts = now_unix_secs();
        let conn = self.conn.lock().map_err(|_| "sqlite lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO benchmark_runs (model_id, capability, backend, chip, ram_gb, ttft_ms, tokens_per_sec, peak_memory_mb, quality_score, recorded_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                req.model_id,
                req.capability,
                req.backend,
                req.chip,
                req.ram_gb as i64,
                req.ttft_ms,
                req.tokens_per_sec,
                req.peak_memory_mb,
                req.quality_score,
                ts
            ],
        )
        .map_err(|e| format!("sqlite insert benchmark failed: {e}"))?;
        Ok(conn.last_insert_rowid())
    }

    pub fn benchmark_summary(&self) -> Result<Vec<serde_json::Value>, String> {
        let conn = self.conn.lock().map_err(|_| "sqlite lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, model_id, capability, backend, chip, ram_gb, ttft_ms, tokens_per_sec, peak_memory_mb, quality_score, recorded_at
                 FROM benchmark_runs ORDER BY id DESC LIMIT 30",
            )
            .map_err(|e| format!("sqlite prepare benchmark summary failed: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(serde_json::json!({
                    "id": r.get::<_, i64>(0)?,
                    "modelId": r.get::<_, String>(1)?,
                    "capability": r.get::<_, String>(2)?,
                    "backend": r.get::<_, String>(3)?,
                    "chip": r.get::<_, String>(4)?,
                    "ramGb": r.get::<_, i64>(5)?,
                    "ttftMs": r.get::<_, f64>(6)?,
                    "tokensPerSec": r.get::<_, f64>(7)?,
                    "peakMemoryMb": r.get::<_, f64>(8)?,
                    "qualityScore": r.get::<_, Option<f64>>(9)?,
                    "recordedAt": r.get::<_, i64>(10)?,
                }))
            })
            .map_err(|e| format!("sqlite query benchmark summary failed: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("sqlite decode benchmark failed: {e}"))?);
        }
        Ok(out)
    }

    pub fn stats(&self) -> Result<KnowledgeStoreStats, String> {
        let conn = self.conn.lock().map_err(|_| "sqlite lock poisoned".to_string())?;
        let evidence_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM evidence_items", [], |r| r.get(0))
            .unwrap_or(0);
        let vector_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM evidence_vectors", [], |r| r.get(0))
            .unwrap_or(0);
        let benchmark_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM benchmark_runs", [], |r| r.get(0))
            .unwrap_or(0);
        Ok(KnowledgeStoreStats {
            ok: true,
            storage_mode: self.storage_mode,
            db_path: self.db_path.clone(),
            cloud_engine: "postgresql+pgvector",
            local_metadata_engine: "sqlite",
            local_vector_engine: "lancedb-compatible-sqlite",
            evidence_count,
            vector_count,
            benchmark_count,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ingests_searches_and_reranks_multimodal_evidence() {
        let store = LocalKnowledgeStore::open_in_memory().expect("open in-memory sqlite");
        store
            .ingest(&EvidenceIngestRequest {
                id: "ev-1".to_string(),
                source_id: "board-sticky-1".to_string(),
                modality: "board".to_string(),
                content: "WorkspaceX local-first whiteboard with Yjs offline sync".to_string(),
                vector: vec![1.0, 0.0, 0.0],
                model_id: "qwen3-embedding:0.6b".to_string(),
                model_version: "q8_0".to_string(),
                simulated: false,
            })
            .expect("ingest ev-1");
        store
            .ingest(&EvidenceIngestRequest {
                id: "ev-2".to_string(),
                source_id: "interview-audio-1".to_string(),
                modality: "audio".to_string(),
                content: "User wants fast pinch zoom and zero-login onboarding".to_string(),
                vector: vec![0.0, 1.0, 0.0],
                model_id: "qwen3-embedding:0.6b".to_string(),
                model_version: "q8_0".to_string(),
                simulated: true,
            })
            .expect("ingest ev-2");

        let hits = store
            .search(&EvidenceSearchRequest {
                query_text: "pinch zoom".to_string(),
                query_vector: vec![0.05, 0.95, 0.0],
                top_k: 2,
                rerank: true,
            })
            .expect("search");
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].id, "ev-2");
        assert!(hits[0].simulated);
        assert!(hits[0].score > hits[1].score);

        let bench_id = store
            .record_benchmark(&BenchmarkRecordRequest {
                model_id: "qwen3.5:4b".to_string(),
                capability: "text.generate".to_string(),
                backend: "ollama".to_string(),
                chip: "Apple M5".to_string(),
                ram_gb: 16,
                ttft_ms: 140.5,
                tokens_per_sec: 48.2,
                peak_memory_mb: 3120.0,
                quality_score: Some(0.94),
            })
            .expect("record benchmark");
        assert!(bench_id > 0);

        let stats = store.stats().expect("stats");
        assert_eq!(stats.storage_mode, "memory");
        assert_eq!(stats.db_path, None);
        assert_eq!(stats.evidence_count, 2);
        assert_eq!(stats.vector_count, 2);
        assert_eq!(stats.benchmark_count, 1);
    }

    #[test]
    fn open_configured_persists_to_default_file_and_fails_closed_on_invalid_path() {
        let base_dir = std::env::temp_dir().join(format!(
            "wsx-knowledge-persist-unit-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&base_dir);
        let default_db = base_dir.join("nested").join("knowledge.sqlite");

        {
            let store = LocalKnowledgeStore::open_configured(None, &default_db)
                .expect("should open default persistent file");
            store
                .ingest(&EvidenceIngestRequest {
                    id: "ev-persist-1".to_string(),
                    source_id: "doc-1".to_string(),
                    modality: "text".to_string(),
                    content: "Persistent local knowledge survives restart".to_string(),
                    vector: vec![0.5, 0.5],
                    model_id: "qwen3-embedding:0.6b".to_string(),
                    model_version: "q8_0".to_string(),
                    simulated: false,
                })
                .expect("ingest should succeed");
            let stats = store.stats().expect("stats");
            assert_eq!(stats.storage_mode, "file");
            assert_eq!(
                stats.db_path.as_deref(),
                Some(default_db.to_string_lossy().as_ref())
            );
            assert_eq!(stats.evidence_count, 1);
        }

        // Reopen from disk and confirm data survived.
        {
            let reopened = LocalKnowledgeStore::open_configured(None, &default_db)
                .expect("should reopen persistent file");
            let stats = reopened.stats().expect("stats after reopen");
            assert_eq!(stats.storage_mode, "file");
            assert_eq!(stats.evidence_count, 1);
            assert_eq!(stats.vector_count, 1);
        }

        // Explicit ":memory:" opt-in still works.
        let mem = LocalKnowledgeStore::open_configured(Some(Path::new(":memory:")), &default_db)
            .expect("explicit :memory: should succeed");
        assert_eq!(mem.stats().unwrap().storage_mode, "memory");

        // Invalid path (parent is a regular file) must fail closed instead of falling back to memory.
        let blocking_file = base_dir.join("not-a-dir");
        std::fs::write(&blocking_file, b"file").expect("write blocking file");
        let invalid_db = blocking_file.join("knowledge.sqlite");
        let err = LocalKnowledgeStore::open_configured(Some(&invalid_db), &default_db)
            .err()
            .expect("invalid db path must return Err instead of falling back to memory");
        assert!(
            err.contains("create db dir failed") || err.contains("sqlite file open failed"),
            "unexpected error message: {err}"
        );

        let _ = std::fs::remove_dir_all(&base_dir);
    }
}
