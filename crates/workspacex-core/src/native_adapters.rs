//! Round 4 (RT2-401..405): Pluggable Native Multimodal Adapter Registry & Scheme B Vector Engine Seam
//!
//! - Model Matrix (User-Locked):
//!   * Unified Text + Vision: `qwen3.5:4b` (8GB fallback: `qwen3.5:2b`) via `mistral.rs` / `ollama`
//!   * Image Generation & Editing: `flux-2-klein-4b` ONLY (NO Z-Image, NO SD 1.5),
//!     scheduled via `MemoryManager` with `exclusive-gpu` eviction + post-run unload.
//!   * ONNX Runtime (`ort`): `pp-ocrv5-mobile`, `sam-2.1-tiny`, `depth-anything-v2-small`, `chronos-2`
//!   * Voice (`sherpa-onnx`): `qwen3-asr:0.6b` + `silero-vad` + `qwen3-tts:0.6b`
//! - Storage Scheme B:
//!   * Cloud (`apps/api`): PostgreSQL + pgvector (untouched)
//!   * Local: SQLite metadata + `VectorIndexEngine` trait (LanceDB columnar seam + SQLite fallback)

use serde::{Deserialize, Serialize};
use crate::memory_manager::{AcquireResult, MemoryManager};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NativeBackendKind {
    MistralRs,
    Ort,
    SherpaOnnx,
    DedicatedFlux2,
    Ollama,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeAdapterSpec {
    pub model_id: String,
    pub backend: NativeBackendKind,
    pub capabilities: Vec<String>,
    pub memory_budget_mb: u64,
    pub load_policy: String,
    pub lgpl_free: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Flux2ExclusiveExecutionPlan {
    pub model_id: String,
    pub acquired: AcquireResult,
    pub released_after_run: bool,
}

/// Canonical native adapter catalog (strictly LGPL-free, FLUX.2 Klein 4B only for image gen/edit).
pub fn native_adapter_registry() -> Vec<NativeAdapterSpec> {
    vec![
        NativeAdapterSpec {
            model_id: "qwen3.5:4b".to_string(),
            backend: NativeBackendKind::MistralRs,
            capabilities: vec![
                "text.generate".to_string(),
                "text.structure".to_string(),
                "text.translate".to_string(),
                "vision.analyze".to_string(),
            ],
            memory_budget_mb: 3200,
            load_policy: "keep-warm".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "flux-2-klein-4b".to_string(),
            backend: NativeBackendKind::DedicatedFlux2,
            capabilities: vec!["image.generate".to_string(), "image.edit".to_string()],
            memory_budget_mb: 6200,
            load_policy: "exclusive-gpu".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "pp-ocrv5-mobile".to_string(),
            backend: NativeBackendKind::Ort,
            capabilities: vec!["document.ocr".to_string()],
            memory_budget_mb: 256,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "sam-2.1-tiny".to_string(),
            backend: NativeBackendKind::Ort,
            capabilities: vec!["vision.segment".to_string()],
            memory_budget_mb: 512,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "depth-anything-v2-small".to_string(),
            backend: NativeBackendKind::Ort,
            capabilities: vec!["vision.depth".to_string()],
            memory_budget_mb: 384,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "chronos-2".to_string(),
            backend: NativeBackendKind::Ort,
            capabilities: vec!["forecast.predict".to_string()],
            memory_budget_mb: 512,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "qwen3-asr:0.6b".to_string(),
            backend: NativeBackendKind::SherpaOnnx,
            capabilities: vec!["audio.transcribe".to_string(), "audio.diarize".to_string()],
            memory_budget_mb: 768,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "qwen3-tts:0.6b".to_string(),
            backend: NativeBackendKind::SherpaOnnx,
            capabilities: vec!["audio.synthesize".to_string()],
            memory_budget_mb: 768,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
    ]
}

/// RT2-402: Acquires exclusive GPU budget for `flux-2-klein-4b` (evicting LLM KV-cache),
/// executes the supplied closure, and immediately unloads `flux-2-klein-4b` so LLM can warm back up.
pub fn run_flux2_with_exclusive_gpu<F, T>(
    memory: &MemoryManager,
    work: F,
) -> Result<(T, Flux2ExclusiveExecutionPlan), String>
where
    F: FnOnce() -> Result<T, String>,
{
    let acquired = memory.acquire("flux-2-klein-4b", 6200, "exclusive-gpu");
    if !acquired.granted {
        return Err(format!(
            "FLUX.2 Klein 4B requires 6200 MB GPU/RAM budget, host budget is {} MB",
            acquired.budget_mb
        ));
    }
    let output = work();
    let released = !memory.unload(Some("flux-2-klein-4b")).is_empty();
    match output {
        Ok(val) => Ok((
            val,
            Flux2ExclusiveExecutionPlan {
                model_id: "flux-2-klein-4b".to_string(),
                acquired,
                released_after_run: released,
            },
        )),
        Err(err) => Err(err),
    }
}

/// RT2-401: Scheme B Local Vector Engine Trait (implemented by LanceDB columnar engine or SQLite fallback).
pub trait LocalVectorEngine: Send + Sync {
    fn engine_name(&self) -> &'static str;
    fn upsert_vector(&self, id: &str, vector: &[f32]) -> Result<(), String>;
    fn search_cosine(&self, query: &[f32], top_k: usize) -> Result<Vec<(String, f32)>, String>;
}

/// In-memory columnar vector table mirroring LanceDB Arrow-columnar cosine recall semantics
/// for fast local benchmarks & feature-gated LanceDB drop-in replacement.
#[derive(Default)]
pub struct ColumnarLanceCompatVectorIndex {
    rows: std::sync::Mutex<Vec<(String, Vec<f32>)>>,
}

impl LocalVectorEngine for ColumnarLanceCompatVectorIndex {
    fn engine_name(&self) -> &'static str {
        "lancedb-columnar-compat"
    }

    fn upsert_vector(&self, id: &str, vector: &[f32]) -> Result<(), String> {
        let mut rows = self.rows.lock().map_err(|_| "vector index lock poisoned")?;
        if let Some(existing) = rows.iter_mut().find(|(k, _)| k == id) {
            existing.1 = vector.to_vec();
        } else {
            rows.push((id.to_string(), vector.to_vec()));
        }
        Ok(())
    }

    fn search_cosine(&self, query: &[f32], top_k: usize) -> Result<Vec<(String, f32)>, String> {
        let rows = self.rows.lock().map_err(|_| "vector index lock poisoned")?;
        let q_norm: f32 = query.iter().map(|v| v * v).sum::<f32>().sqrt();
        if q_norm <= f32::EPSILON {
            return Ok(Vec::new());
        }
        let mut scored: Vec<(String, f32)> = rows
            .iter()
            .filter(|(_, v)| v.len() == query.len())
            .map(|(id, v)| {
                let dot: f32 = query.iter().zip(v.iter()).map(|(a, b)| a * b).sum();
                let v_norm: f32 = v.iter().map(|x| x * x).sum::<f32>().sqrt();
                let score = if v_norm > f32::EPSILON {
                    dot / (q_norm * v_norm)
                } else {
                    0.0
                };
                (id.clone(), score)
            })
            .collect();
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        scored.truncate(top_k);
        Ok(scored)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_excludes_zimage_sd15_and_lgpl() {
        let reg = native_adapter_registry();
        assert!(reg.iter().all(|m| m.lgpl_free));
        assert!(reg.iter().any(|m| m.model_id == "flux-2-klein-4b"));
        assert!(reg.iter().any(|m| m.model_id == "qwen3.5:4b"));
        assert!(!reg.iter().any(|m| m.model_id.contains("z-image")));
        assert!(!reg.iter().any(|m| m.model_id.contains("sd-1.5")));
    }

    #[test]
    fn flux2_evicts_warm_llm_and_releases_gpu_after_run() {
        let mm = MemoryManager::for_tier("standard-16gb");
        let warm = mm.acquire("qwen3.5:4b", 3200, "keep-warm");
        assert!(warm.granted);

        let (img_id, plan) = run_flux2_with_exclusive_gpu(&mm, || Ok("img-001".to_string()))
            .expect("flux2 run succeeds on 16gb");
        assert_eq!(img_id, "img-001");
        assert!(plan.acquired.evicted_models.contains(&"qwen3.5:4b".to_string()));
        assert!(plan.released_after_run);
        assert_eq!(mm.snapshot().allocated_mb, 0);
    }

    #[test]
    fn columnar_vector_engine_ranks_cosine_similarity() {
        let idx = ColumnarLanceCompatVectorIndex::default();
        idx.upsert_vector("doc-a", &[1.0, 0.0, 0.0]).unwrap();
        idx.upsert_vector("doc-b", &[0.0, 1.0, 0.0]).unwrap();
        idx.upsert_vector("doc-c", &[0.9, 0.1, 0.0]).unwrap();

        let hits = idx.search_cosine(&[1.0, 0.0, 0.0], 2).unwrap();
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].0, "doc-a");
        assert_eq!(hits[1].0, "doc-c");
    }
}
