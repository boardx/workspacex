//! Stage 5 (R09–R10): Memory Budget & GPU Exclusive Scheduler
//!
//! Tracks loaded local models against the host's hardware RAM tier budget
//! (`lite-8gb` / `standard-16gb` / `pro-32gb` / `studio-64gb`), automatically
//! evicts idle models when budget is tight or when an `exclusive-gpu` model
//! (such as `flux-2-klein-4b`) acquires the accelerator.

use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedModelSlot {
    pub model_id: String,
    pub memory_mb: u64,
    pub load_policy: String,
    pub last_used_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySnapshot {
    pub ok: bool,
    pub tier: String,
    pub budget_mb: u64,
    pub allocated_mb: u64,
    pub available_mb: u64,
    pub loaded_models: Vec<LoadedModelSlot>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AcquireResult {
    pub granted: bool,
    pub evicted_models: Vec<String>,
    pub allocated_mb: u64,
    pub budget_mb: u64,
}

pub struct MemoryManager {
    tier: String,
    budget_mb: u64,
    slots: Mutex<HashMap<String, LoadedModelSlot>>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn budget_mb_for_tier(tier: &str) -> u64 {
    match tier {
        "studio-64gb" => 44_000,
        "pro-32gb" => 20_000,
        "standard-16gb" => 9_500,
        _ => 4_500,
    }
}

impl MemoryManager {
    pub fn for_tier(tier: &str) -> Self {
        Self {
            tier: tier.to_string(),
            budget_mb: budget_mb_for_tier(tier),
            slots: Mutex::new(HashMap::new()),
        }
    }

    pub fn acquire(&self, model_id: &str, memory_mb: u64, load_policy: &str) -> AcquireResult {
        let mut slots = self.slots.lock().expect("memory manager lock");
        let mut evicted: Vec<String> = Vec::new();
        let now = now_secs();

        if let Some(existing) = slots.get_mut(model_id) {
            existing.last_used_at = now;
            let allocated: u64 = slots.values().map(|s| s.memory_mb).sum();
            return AcquireResult {
                granted: true,
                evicted_models: evicted,
                allocated_mb: allocated,
                budget_mb: self.budget_mb,
            };
        }

        // Exclusive GPU models (e.g., FLUX.2 Klein 4B) evict other loaded models first
        if load_policy == "exclusive-gpu" {
            for id in slots.keys().cloned().collect::<Vec<_>>() {
                if id != model_id {
                    slots.remove(&id);
                    evicted.push(id);
                }
            }
        } else {
            // Evict LRU models until memory fits within budget
            while slots.values().map(|s| s.memory_mb).sum::<u64>() + memory_mb > self.budget_mb {
                let Some(lru_id) = slots
                    .values()
                    .min_by_key(|s| s.last_used_at)
                    .map(|s| s.model_id.clone())
                else {
                    break;
                };
                slots.remove(&lru_id);
                evicted.push(lru_id);
            }
        }

        let allocated_before: u64 = slots.values().map(|s| s.memory_mb).sum();
        if allocated_before + memory_mb > self.budget_mb {
            return AcquireResult {
                granted: false,
                evicted_models: evicted,
                allocated_mb: allocated_before,
                budget_mb: self.budget_mb,
            };
        }

        slots.insert(
            model_id.to_string(),
            LoadedModelSlot {
                model_id: model_id.to_string(),
                memory_mb,
                load_policy: load_policy.to_string(),
                last_used_at: now,
            },
        );
        let allocated: u64 = slots.values().map(|s| s.memory_mb).sum();
        AcquireResult {
            granted: true,
            evicted_models: evicted,
            allocated_mb: allocated,
            budget_mb: self.budget_mb,
        }
    }

    pub fn unload(&self, model_id: Option<&str>) -> Vec<String> {
        let mut slots = self.slots.lock().expect("memory manager lock");
        match model_id {
            Some(id) => {
                if slots.remove(id).is_some() {
                    vec![id.to_string()]
                } else {
                    vec![]
                }
            }
            None => {
                let ids: Vec<String> = slots.keys().cloned().collect();
                slots.clear();
                ids
            }
        }
    }

    pub fn snapshot(&self) -> MemorySnapshot {
        let slots = self.slots.lock().expect("memory manager lock");
        let loaded_models: Vec<LoadedModelSlot> = slots.values().cloned().collect();
        let allocated_mb: u64 = loaded_models.iter().map(|s| s.memory_mb).sum();
        MemorySnapshot {
            ok: true,
            tier: self.tier.clone(),
            budget_mb: self.budget_mb,
            allocated_mb,
            available_mb: self.budget_mb.saturating_sub(allocated_mb),
            loaded_models,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exclusive_gpu_evicts_warm_models_and_respects_budget() {
        let mgr = MemoryManager::for_tier("standard-16gb");
        let r1 = mgr.acquire("qwen3.5:4b", 3800, "keep-warm");
        assert!(r1.granted);
        let r2 = mgr.acquire("qwen3-embedding:0.6b", 900, "keep-warm");
        assert!(r2.granted);
        assert_eq!(mgr.snapshot().loaded_models.len(), 2);

        // FLUX.2 Klein 4B requests exclusive GPU -> evicts both warm models cleanly
        let r3 = mgr.acquire("flux-2-klein-4b", 5200, "exclusive-gpu");
        assert!(r3.granted);
        assert_eq!(r3.evicted_models.len(), 2);
        assert_eq!(mgr.snapshot().loaded_models.len(), 1);
        assert_eq!(mgr.snapshot().loaded_models[0].model_id, "flux-2-klein-4b");

        let unloaded = mgr.unload(None);
        assert_eq!(unloaded, vec!["flux-2-klein-4b"]);
        assert_eq!(mgr.snapshot().allocated_mb, 0);
    }
}
