//! Model Configuration & Routing Policy Persistence (`~/.workspacex/model-routing.json`)
//!
//! - 4 Presets: `local-only` (default), `hybrid-cn`, `hybrid-flagship`, `custom`
//! - 6 Capability Slots: `chat.fast`, `chat.reasoning`, `audio.asr`, `embedding`, `vision.ocr`, `image.generate`
//! - 3 Cost Multiplier Tiers: `free` (本机免费), `standard` (标准计费 1x-2x), `flagship` (旗舰计费 8x-15x)
//! - BYOK (stored on disk, NEVER leaked in plaintext via HTTP or Debug/logs)
//! - Monthly Token Budget with automatic YYYY-MM rollover & local auto-downgrade
//! - Privacy Lock (`lockLocalAttachments`, `blockCloudForSensitiveDocs`)
//! - Atomic persistence (`<path>.tmp.<uuid>` + rename) under async `Mutex`

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex;
use uuid::Uuid;

pub const POLICY_PRESETS: &[&str] = &["local-only", "hybrid-cn", "hybrid-flagship", "custom"];

pub const CAPABILITY_SLOTS: &[&str] = &[
    "chat.fast",
    "chat.reasoning",
    "audio.asr",
    "embedding",
    "vision.ocr",
    "image.generate",
];

pub fn cost_badge_for_tier(tier: &str) -> &'static str {
    match tier {
        "standard" => "标准计费 1x-2x",
        "flagship" => "旗舰计费 8x-15x",
        _ => "本机免费",
    }
}

pub fn is_valid_preset(preset: &str) -> bool {
    POLICY_PRESETS.contains(&preset)
}

pub fn is_valid_slot(slot: &str) -> bool {
    CAPABILITY_SLOTS.contains(&slot)
}

pub fn is_valid_cost_tier(tier: &str) -> bool {
    matches!(tier, "free" | "standard" | "flagship")
}

pub fn is_valid_target(target: &str) -> bool {
    matches!(target, "local" | "cloud" | "private")
}

/// Maps any runtime capability ID to one of the 6 canonical policy slots.
pub fn slot_for_capability(capability: &str, input: Option<&Value>) -> &'static str {
    match capability {
        "chat.fast" | "text.structure" | "text.translate" => "chat.fast",
        "chat.reasoning" | "agent.reason" => "chat.reasoning",
        "text.generate" => {
            if let Some(inp) = input {
                if inp.get("reasoning").and_then(|v| v.as_bool()) == Some(true)
                    || inp.get("complexity").and_then(|v| v.as_str()) == Some("reasoning")
                    || inp.get("slot").and_then(|v| v.as_str()) == Some("chat.reasoning")
                {
                    return "chat.reasoning";
                }
            }
            "chat.fast"
        }
        "audio.asr" | "audio.transcribe" | "audio.diarize" | "audio.tts" | "audio.synthesize" => {
            "audio.asr"
        }
        "embedding" | "embedding.encode" | "search.rerank" => "embedding",
        "vision.ocr" | "document.ocr" | "document.parse" | "vision.analyze" | "vision.segment"
        | "vision.depth" => "vision.ocr",
        "image.generate" | "image.edit" | "image.enhance" => "image.generate",
        _ => "chat.fast",
    }
}

/// Howard Hinnant's civil-from-days algorithm in pure std (`SystemTime::now()`).
fn utc_ymdhms_from_secs(secs: u64) -> (i32, u32, u32, u32, u32, u32) {
    let days = (secs / 86_400) as i64;
    let sod = (secs % 86_400) as u32;
    let hour = sod / 3600;
    let min = (sod % 3600) / 60;
    let sec = sod % 60;

    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64; // [0, 146096]
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365; // [0, 399]
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // [0, 365]
    let mp = (5 * doy + 2) / 153; // [0, 11]
    let d = doy - (153 * mp + 2) / 5 + 1; // [1, 31]
    let m = if mp < 10 { mp + 3 } else { mp - 9 }; // [1, 12]
    let year = (y + if m <= 2 { 1 } else { 0 }) as i32;
    (year, m as u32, d as u32, hour, min, sec)
}

pub fn current_yyyy_mm() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (y, m, _, _, _, _) = utc_ymdhms_from_secs(secs);
    format!("{y:04}-{m:02}")
}

pub fn current_iso8601_utc() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (y, m, d, hh, mm, ss) = utc_ymdhms_from_secs(secs);
    format!("{y:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}Z")
}

pub fn mask_api_key(key: &str) -> String {
    let trimmed = key.trim();
    let count = trimmed.chars().count();
    if count <= 4 {
        return "****".to_string();
    }
    let tail: String = trimmed
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    if count <= 8 {
        return format!("****{tail}");
    }
    let prefix: String = trimmed.chars().take(3).collect();
    format!("{prefix}****{tail}")
}

fn default_true() -> bool {
    true
}

fn default_version() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SlotConfig {
    pub target: String,
    pub model_id: String,
    pub cost_tier: String,
    pub cost_badge: String,
    #[serde(default = "default_true")]
    pub fallback_to_local: bool,
    #[serde(default)]
    pub fallback_to_cloud: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tts_model: Option<String>,
}

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ByokConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_byok_provider")]
    pub provider: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub endpoint: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
}

fn default_byok_provider() -> String {
    "openai".to_string()
}

impl Default for ByokConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: default_byok_provider(),
            endpoint: None,
            model: None,
            api_key: None,
        }
    }
}

impl fmt::Debug for ByokConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ByokConfig")
            .field("enabled", &self.enabled)
            .field("provider", &self.provider)
            .field("endpoint", &self.endpoint)
            .field("model", &self.model)
            .field(
                "api_key",
                &self.api_key.as_deref().map(mask_api_key),
            )
            .finish()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ByokPublicView {
    pub enabled: bool,
    pub provider: String,
    pub endpoint: Option<String>,
    pub model: Option<String>,
    pub api_key_configured: bool,
    pub api_key_masked: Option<String>,
}

impl From<&ByokConfig> for ByokPublicView {
    fn from(cfg: &ByokConfig) -> Self {
        let trimmed_key = cfg
            .api_key
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        Self {
            enabled: cfg.enabled,
            provider: cfg.provider.clone(),
            endpoint: cfg.endpoint.clone(),
            model: cfg.model.clone(),
            api_key_configured: trimmed_key.is_some(),
            api_key_masked: trimmed_key.map(mask_api_key),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MonthlyTokenBudget {
    #[serde(default)]
    pub limit_tokens: Option<u64>,
    #[serde(default)]
    pub used_tokens: u64,
    #[serde(default = "current_yyyy_mm")]
    pub reset_month: String,
    #[serde(default = "default_true")]
    pub auto_downgrade_to_local: bool,
}

impl Default for MonthlyTokenBudget {
    fn default() -> Self {
        Self {
            limit_tokens: None,
            used_tokens: 0,
            reset_month: current_yyyy_mm(),
            auto_downgrade_to_local: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrivacyLockConfig {
    #[serde(default = "default_true")]
    pub lock_local_attachments: bool,
    #[serde(default = "default_true")]
    pub block_cloud_for_sensitive_docs: bool,
}

impl Default for PrivacyLockConfig {
    fn default() -> Self {
        Self {
            lock_local_attachments: true,
            block_cloud_for_sensitive_docs: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FallbackRulesConfig {
    #[serde(default = "default_on_local_unavailable")]
    pub on_local_unavailable: String,
    #[serde(default = "default_on_cloud_unavailable")]
    pub on_cloud_unavailable: String,
    #[serde(default = "default_true")]
    pub require_cloud_authorization: bool,
}

fn default_on_local_unavailable() -> String {
    "fail".to_string()
}

fn default_on_cloud_unavailable() -> String {
    "fallback-local".to_string()
}

impl Default for FallbackRulesConfig {
    fn default() -> Self {
        Self {
            on_local_unavailable: default_on_local_unavailable(),
            on_cloud_unavailable: default_on_cloud_unavailable(),
            require_cloud_authorization: true,
        }
    }
}

/// Persisted policy structure (written to `model-routing.json` ONLY; never directly serialized to HTTP).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutingPolicy {
    #[serde(default = "default_version")]
    pub version: u32,
    pub preset: String,
    pub slots: BTreeMap<String, SlotConfig>,
    #[serde(default)]
    pub byok: ByokConfig,
    #[serde(default)]
    pub budget: MonthlyTokenBudget,
    #[serde(default)]
    pub privacy_lock: PrivacyLockConfig,
    #[serde(default)]
    pub fallback_rules: FallbackRulesConfig,
    #[serde(default = "current_iso8601_utc")]
    pub updated_at: String,
}

/// Public HTTP view of `RoutingPolicy` — guaranteed never to leak plaintext BYOK API keys.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutingPolicyView {
    pub version: u32,
    pub preset: String,
    #[serde(serialize_with = "serialize_public_slots")]
    pub slots: BTreeMap<String, SlotConfig>,
    pub byok: ByokPublicView,
    pub budget: MonthlyTokenBudget,
    pub privacy_lock: PrivacyLockConfig,
    pub fallback_rules: FallbackRulesConfig,
    pub updated_at: String,
}

// The web contract includes slotId in each public slot. Keep the map key authoritative on disk.
fn serialize_public_slots<S: serde::Serializer>(
    slots: &BTreeMap<String, SlotConfig>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct PublicSlot<'a> {
        slot_id: &'a str,
        #[serde(flatten)]
        slot: &'a SlotConfig,
    }
    serializer.collect_map(slots.iter().map(|(id, slot)| (id, PublicSlot { slot_id: id, slot })))
}

impl RoutingPolicy {
    pub fn to_public_view(&self) -> RoutingPolicyView {
        RoutingPolicyView {
            version: self.version,
            preset: self.preset.clone(),
            slots: self.slots.clone(),
            byok: ByokPublicView::from(&self.byok),
            budget: self.budget.clone(),
            privacy_lock: self.privacy_lock.clone(),
            fallback_rules: self.fallback_rules.clone(),
            updated_at: self.updated_at.clone(),
        }
    }

    pub fn default_slots_for_preset(preset: &str) -> BTreeMap<String, SlotConfig> {
        let mut slots = BTreeMap::new();
        match preset {
            "hybrid-cn" => {
                slots.insert(
                    "chat.fast".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3.5:4b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: true,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "chat.reasoning".to_string(),
                    SlotConfig {
                        target: "cloud".to_string(),
                        model_id: "qwen4-max".to_string(),
                        cost_tier: "standard".to_string(),
                        cost_badge: cost_badge_for_tier("standard").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "audio.asr".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3-asr-0.6b-int8".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: Some("qwen3-tts-0.6b-customvoice".to_string()),
                    },
                );
                slots.insert(
                    "embedding".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3-embedding:0.6b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "vision.ocr".to_string(),
                    SlotConfig {
                        target: "cloud".to_string(),
                        model_id: "qwen3-omni-flash".to_string(),
                        cost_tier: "standard".to_string(),
                        cost_badge: cost_badge_for_tier("standard").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "image.generate".to_string(),
                    SlotConfig {
                        target: "cloud".to_string(),
                        model_id: "qwen-image-3.0-pro".to_string(),
                        cost_tier: "standard".to_string(),
                        cost_badge: cost_badge_for_tier("standard").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
            }
            "hybrid-flagship" => {
                slots.insert(
                    "chat.fast".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3.5:4b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: true,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "chat.reasoning".to_string(),
                    SlotConfig {
                        target: "cloud".to_string(),
                        model_id: "claude-opus-5-5".to_string(),
                        cost_tier: "flagship".to_string(),
                        cost_badge: cost_badge_for_tier("flagship").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "audio.asr".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3-asr-0.6b-int8".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: Some("qwen3-tts-0.6b-customvoice".to_string()),
                    },
                );
                slots.insert(
                    "embedding".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3-embedding:0.6b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "vision.ocr".to_string(),
                    SlotConfig {
                        target: "cloud".to_string(),
                        model_id: "gpt-6.1-terra".to_string(),
                        cost_tier: "flagship".to_string(),
                        cost_badge: cost_badge_for_tier("flagship").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "image.generate".to_string(),
                    SlotConfig {
                        target: "cloud".to_string(),
                        model_id: "gpt-image-2.6".to_string(),
                        cost_tier: "flagship".to_string(),
                        cost_badge: cost_badge_for_tier("flagship").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
            }
            _ => {
                // "local-only" (and initial seed for "custom")
                slots.insert(
                    "chat.fast".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3.5:4b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "chat.reasoning".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3.5:4b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "audio.asr".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3-asr-0.6b-int8".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: Some("qwen3-tts-0.6b-customvoice".to_string()),
                    },
                );
                slots.insert(
                    "embedding".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3-embedding:0.6b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "vision.ocr".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "qwen3.5:4b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
                slots.insert(
                    "image.generate".to_string(),
                    SlotConfig {
                        target: "local".to_string(),
                        model_id: "flux2-klein-4b".to_string(),
                        cost_tier: "free".to_string(),
                        cost_badge: cost_badge_for_tier("free").to_string(),
                        fallback_to_local: true,
                        fallback_to_cloud: false,
                        tts_model: None,
                    },
                );
            }
        }
        slots
    }

    pub fn default_fallback_for_preset(preset: &str) -> FallbackRulesConfig {
        match preset {
            "hybrid-cn" | "hybrid-flagship" => FallbackRulesConfig {
                on_local_unavailable: "fallback-cloud".to_string(),
                on_cloud_unavailable: "fallback-local".to_string(),
                require_cloud_authorization: true,
            },
            _ => FallbackRulesConfig {
                on_local_unavailable: "fail".to_string(),
                on_cloud_unavailable: "fallback-local".to_string(),
                require_cloud_authorization: true,
            },
        }
    }

    pub fn default_for_preset(preset: &str) -> Self {
        let normalized = if is_valid_preset(preset) {
            preset
        } else {
            "local-only"
        };
        Self {
            version: 1,
            preset: normalized.to_string(),
            slots: Self::default_slots_for_preset(normalized),
            byok: ByokConfig::default(),
            budget: MonthlyTokenBudget::default(),
            privacy_lock: PrivacyLockConfig::default(),
            fallback_rules: Self::default_fallback_for_preset(normalized),
            updated_at: current_iso8601_utc(),
        }
    }

    /// Maps the policy preset/slots to the legacy `defaultMode` field expected by existing callers.
    pub fn legacy_default_mode(&self) -> &'static str {
        match self.preset.as_str() {
            "local-only" => "local-only",
            "hybrid-cn" | "hybrid-flagship" => "hybrid-ai",
            "custom" => {
                let any_cloud = self.slots.values().any(|s| s.target == "cloud");
                let any_private = self.slots.values().any(|s| s.target == "private");
                let any_local = self.slots.values().any(|s| s.target == "local");
                if any_cloud && any_local {
                    "hybrid-ai"
                } else if any_cloud {
                    "cloud-only"
                } else if any_private && !any_local {
                    "private-ai"
                } else if any_private {
                    "hybrid-ai"
                } else {
                    "local-only"
                }
            }
            _ => "local-only",
        }
    }

    /// Resets monthly usage to 0 if the calendar month (`YYYY-MM`) has rolled over.
    /// Returns `true` if a rollover mutation occurred.
    pub fn apply_monthly_rollover(&mut self, current_month: &str) -> bool {
        if self.budget.reset_month != current_month {
            self.budget.used_tokens = 0;
            self.budget.reset_month = current_month.to_string();
            true
        } else {
            false
        }
    }

    pub fn is_budget_exhausted(&self) -> bool {
        self.budget
            .limit_tokens
            .map(|limit| self.budget.used_tokens >= limit)
            .unwrap_or(false)
    }

    pub fn ensure_all_slots_present(&mut self) {
        let defaults = Self::default_slots_for_preset(&self.preset);
        for (k, v) in defaults {
            self.slots.entry(k).or_insert(v);
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotUpdateRequest {
    pub target: Option<String>,
    pub model_id: Option<String>,
    pub cost_tier: Option<String>,
    pub cost_badge: Option<String>,
    pub fallback_to_local: Option<bool>,
    pub fallback_to_cloud: Option<bool>,
    pub tts_model: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokUpdateRequest {
    pub enabled: Option<bool>,
    pub provider: Option<String>,
    pub endpoint: Option<Value>,
    pub model: Option<Value>,
    pub api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetUpdateRequest {
    pub limit_tokens: Option<Value>,
    pub used_tokens: Option<u64>,
    pub reset_month: Option<String>,
    pub auto_downgrade_to_local: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacyLockUpdateRequest {
    pub lock_local_attachments: Option<bool>,
    pub block_cloud_for_sensitive_docs: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FallbackRulesUpdateRequest {
    pub on_local_unavailable: Option<String>,
    pub on_cloud_unavailable: Option<String>,
    pub require_cloud_authorization: Option<bool>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PolicyUpdateRequest {
    pub preset: Option<String>,
    pub slots: Option<BTreeMap<String, SlotUpdateRequest>>,
    pub byok: Option<ByokUpdateRequest>,
    pub budget: Option<BudgetUpdateRequest>,
    pub privacy_lock: Option<PrivacyLockUpdateRequest>,
    pub fallback_rules: Option<FallbackRulesUpdateRequest>,
    pub record_token_usage: Option<u64>,
}

#[derive(Debug, Clone)]
pub enum PolicyError {
    Validation(String),
    Io(String),
}

impl fmt::Display for PolicyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Validation(msg) => write!(f, "{msg}"),
            Self::Io(msg) => write!(f, "{msg}"),
        }
    }
}

pub struct PolicyStore {
    path: PathBuf,
    inner: Mutex<RoutingPolicy>,
}

impl PolicyStore {
    pub fn open(path: PathBuf) -> io::Result<Self> {
        let mut policy = if path.is_file() {
            let raw = fs::read_to_string(&path)?;
            let mut parsed: RoutingPolicy = serde_json::from_str(&raw).map_err(|e| {
                io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("invalid policy JSON at {}: {e}", path.display()),
                )
            })?;
            if !is_valid_preset(&parsed.preset) {
                parsed.preset = "local-only".to_string();
            }
            parsed.ensure_all_slots_present();
            parsed
        } else {
            RoutingPolicy::default_for_preset("local-only")
        };

        let month = current_yyyy_mm();
        let rolled_over = policy.apply_monthly_rollover(&month);
        if rolled_over && path.is_file() {
            write_policy_atomic(&path, &policy)?;
        }

        Ok(Self {
            path,
            inner: Mutex::new(policy),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub async fn get_policy(&self) -> RoutingPolicy {
        let mut guard = self.inner.lock().await;
        let month = current_yyyy_mm();
        if guard.apply_monthly_rollover(&month) && self.path.is_file() {
            let _ = write_policy_atomic(&self.path, &guard);
        }
        guard.clone()
    }

    pub async fn update_policy(&self, req: PolicyUpdateRequest) -> Result<RoutingPolicy, PolicyError> {
        self.update_policy_with(req, |_| Ok(())).await
    }

    pub(crate) async fn update_policy_with(
        &self,
        req: PolicyUpdateRequest,
        persist_mode: impl FnOnce(&RoutingPolicy) -> io::Result<()>,
    ) -> Result<RoutingPolicy, PolicyError> {
        let mut guard = self.inner.lock().await;
        let month = current_yyyy_mm();
        guard.apply_monthly_rollover(&month);

        let mut next = guard.clone();

        if let Some(ref preset) = req.preset {
            let p = preset.trim();
            if !is_valid_preset(p) {
                return Err(PolicyError::Validation(format!(
                    "Invalid preset '{p}'. Must be one of: local-only, hybrid-cn, hybrid-flagship, custom"
                )));
            }
            if p != next.preset {
                next.preset = p.to_string();
                if p != "custom" {
                    next.slots = RoutingPolicy::default_slots_for_preset(p);
                    next.fallback_rules = RoutingPolicy::default_fallback_for_preset(p);
                }
            }
        }

        if let Some(slots_patch) = req.slots {
            for (slot_id, patch) in slots_patch {
                if !is_valid_slot(&slot_id) {
                    return Err(PolicyError::Validation(format!(
                        "Unknown capability slot '{slot_id}'"
                    )));
                }
                let entry = next.slots.entry(slot_id.clone()).or_insert_with(|| {
                    RoutingPolicy::default_slots_for_preset(&next.preset)
                        .remove(&slot_id)
                        .expect("valid slot")
                });

                if let Some(target) = patch.target {
                    let t = target.trim();
                    if !is_valid_target(t) {
                        return Err(PolicyError::Validation(format!(
                            "Invalid slot target '{t}' for '{slot_id}'"
                        )));
                    }
                    entry.target = t.to_string();
                }
                if let Some(model_id) = patch.model_id {
                    let m = model_id.trim();
                    if m.is_empty() {
                        return Err(PolicyError::Validation(format!(
                            "modelId cannot be empty for '{slot_id}'"
                        )));
                    }
                    entry.model_id = m.to_string();
                }
                if let Some(cost_tier) = patch.cost_tier {
                    let ct = cost_tier.trim();
                    if !is_valid_cost_tier(ct) {
                        return Err(PolicyError::Validation(format!(
                            "Invalid costTier '{ct}' for '{slot_id}'"
                        )));
                    }
                    entry.cost_tier = ct.to_string();
                    entry.cost_badge = cost_badge_for_tier(ct).to_string();
                }
                if let Some(badge) = patch.cost_badge {
                    let b = badge.trim();
                    if !b.is_empty() {
                        entry.cost_badge = b.to_string();
                    }
                }
                if let Some(fb_local) = patch.fallback_to_local {
                    entry.fallback_to_local = fb_local;
                }
                if let Some(fb_cloud) = patch.fallback_to_cloud {
                    entry.fallback_to_cloud = fb_cloud;
                }
                if let Some(tts) = patch.tts_model {
                    let t = tts.trim();
                    entry.tts_model = if t.is_empty() {
                        None
                    } else {
                        Some(t.to_string())
                    };
                }
            }
        }

        if let Some(byok) = req.byok {
            if let Some(enabled) = byok.enabled {
                next.byok.enabled = enabled;
            }
            if let Some(provider) = byok.provider {
                let p = provider.trim();
                if p.is_empty() {
                    return Err(PolicyError::Validation(
                        "byok.provider cannot be empty".to_string(),
                    ));
                }
                next.byok.provider = p.to_string();
            }
            if let Some(endpoint_val) = byok.endpoint {
                match endpoint_val {
                    Value::Null => next.byok.endpoint = None,
                    Value::String(s) => {
                        let t = s.trim().trim_end_matches('/');
                        next.byok.endpoint = if t.is_empty() {
                            None
                        } else {
                            Some(t.to_string())
                        };
                    }
                    _ => {
                        return Err(PolicyError::Validation(
                            "byok.endpoint must be a string or null".to_string(),
                        ))
                    }
                }
            }
            if let Some(model_val) = byok.model {
                match model_val {
                    Value::Null => next.byok.model = None,
                    Value::String(s) => {
                        let t = s.trim();
                        next.byok.model = if t.is_empty() {
                            None
                        } else {
                            Some(t.to_string())
                        };
                    }
                    _ => {
                        return Err(PolicyError::Validation(
                            "byok.model must be a string or null".to_string(),
                        ))
                    }
                }
            }
            if byok.clear_api_key {
                next.byok.api_key = None;
            } else if let Some(key) = byok.api_key {
                let trimmed = key.trim();
                if !trimmed.is_empty() {
                    next.byok.api_key = Some(trimmed.to_string());
                }
            }
        }

        if let Some(budget) = req.budget {
            if let Some(limit_val) = budget.limit_tokens {
                match limit_val {
                    Value::Null => next.budget.limit_tokens = None,
                    Value::Number(n) => {
                        if let Some(v) = n.as_u64() {
                            next.budget.limit_tokens = Some(v);
                        } else {
                            return Err(PolicyError::Validation(
                                "budget.limitTokens must be a non-negative integer or null"
                                    .to_string(),
                            ));
                        }
                    }
                    _ => {
                        return Err(PolicyError::Validation(
                            "budget.limitTokens must be a non-negative integer or null".to_string(),
                        ))
                    }
                }
            }
            if let Some(used) = budget.used_tokens {
                next.budget.used_tokens = used;
            }
            if let Some(rm) = budget.reset_month {
                let t = rm.trim();
                if !t.is_empty() {
                    next.budget.reset_month = t.to_string();
                }
            }
            if let Some(auto) = budget.auto_downgrade_to_local {
                next.budget.auto_downgrade_to_local = auto;
            }
        }

        if let Some(privacy) = req.privacy_lock {
            if let Some(lock_att) = privacy.lock_local_attachments {
                next.privacy_lock.lock_local_attachments = lock_att;
            }
            if let Some(block_sens) = privacy.block_cloud_for_sensitive_docs {
                next.privacy_lock.block_cloud_for_sensitive_docs = block_sens;
            }
        }

        if let Some(fb) = req.fallback_rules {
            if let Some(on_local) = fb.on_local_unavailable {
                let v = on_local.trim();
                if !matches!(v, "fail" | "fallback-cloud") {
                    return Err(PolicyError::Validation(format!(
                        "Invalid fallbackRules.onLocalUnavailable '{v}'"
                    )));
                }
                next.fallback_rules.on_local_unavailable = v.to_string();
            }
            if let Some(on_cloud) = fb.on_cloud_unavailable {
                let v = on_cloud.trim();
                if !matches!(v, "fail" | "fallback-local") {
                    return Err(PolicyError::Validation(format!(
                        "Invalid fallbackRules.onCloudUnavailable '{v}'"
                    )));
                }
                next.fallback_rules.on_cloud_unavailable = v.to_string();
            }
            if let Some(req_auth) = fb.require_cloud_authorization {
                next.fallback_rules.require_cloud_authorization = req_auth;
            }
        }

        if let Some(delta) = req.record_token_usage {
            next.budget.used_tokens = next.budget.used_tokens.saturating_add(delta);
        }

        // Enforce strict invariants for `local-only` preset
        if next.preset == "local-only" {
            if next.fallback_rules.on_local_unavailable == "fallback-cloud" {
                return Err(PolicyError::Validation(
                    "local-only preset cannot enable cloud fallback (onLocalUnavailable must be 'fail')"
                        .to_string(),
                ));
            }
            for (slot_id, slot_cfg) in &next.slots {
                if slot_cfg.target != "local" || slot_cfg.fallback_to_cloud {
                    return Err(PolicyError::Validation(format!(
                        "local-only preset forbids non-local target or cloud fallback on slot '{slot_id}'"
                    )));
                }
            }
        }

        next.apply_monthly_rollover(&month);
        next.updated_at = current_iso8601_utc();

        let existed = self.path.is_file();
        write_policy_atomic(&self.path, &next)
            .map_err(|e| PolicyError::Io(format!("failed to persist policy: {e}")))?;
        // Keep the old route active if the gateway cannot commit its companion mode.
        if let Err(err) = persist_mode(&next) {
            let rollback = if existed {
                write_policy_atomic(&self.path, &guard)
            } else {
                fs::remove_file(&self.path)
            };
            rollback.map_err(|e| PolicyError::Io(format!("failed to restore policy: {e}")))?;
            return Err(PolicyError::Io(format!("failed to persist runtime mode: {err}")));
        }
        *guard = next.clone();
        Ok(next)
    }

    pub async fn record_token_usage(&self, tokens: u64) -> io::Result<RoutingPolicy> {
        let mut guard = self.inner.lock().await;
        let month = current_yyyy_mm();
        guard.apply_monthly_rollover(&month);
        guard.budget.used_tokens = guard.budget.used_tokens.saturating_add(tokens);
        guard.updated_at = current_iso8601_utc();
        write_policy_atomic(&self.path, &guard)?;
        Ok(guard.clone())
    }
}

fn write_policy_atomic(path: &Path, policy: &RoutingPolicy) -> io::Result<()> {
    write_json_atomic(path, policy)
}

pub(crate) fn write_json_atomic(path: &Path, value: &impl Serialize) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    let json = serde_json::to_string_pretty(value).map_err(io::Error::other)?;
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("model-routing.json");
    let tmp_name = format!(".{file_name}.tmp.{}", Uuid::new_v4().simple());
    let tmp_path = path
        .parent()
        .map(|p| p.join(&tmp_name))
        .unwrap_or_else(|| PathBuf::from(&tmp_name));

    fs::write(&tmp_path, json.as_bytes())?;
    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(tmp_path);
        return Err(err);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn four_presets_six_slots_and_three_cost_tiers_are_well_formed() {
        for preset in POLICY_PRESETS {
            let p = RoutingPolicy::default_for_preset(preset);
            assert_eq!(p.preset, *preset);
            assert_eq!(p.slots.len(), 6);
            let public = serde_json::to_value(p.to_public_view()).unwrap();
            for slot in CAPABILITY_SLOTS {
                assert_eq!(public["slots"][*slot]["slotId"], *slot);
                let s = p.slots.get(*slot).expect("slot must exist");
                assert!(is_valid_cost_tier(&s.cost_tier));
                assert_eq!(s.cost_badge, cost_badge_for_tier(&s.cost_tier));
            }
        }

        let local = RoutingPolicy::default_for_preset("local-only");
        assert!(local.slots.values().all(|s| s.target == "local" && s.cost_tier == "free"));
        assert_eq!(local.fallback_rules.on_local_unavailable, "fail");
        assert_eq!(local.slots["chat.fast"].model_id, "qwen3.5:4b");
        assert_eq!(local.slots["chat.reasoning"].model_id, "qwen3.5:4b");
        assert_eq!(local.slots["audio.asr"].model_id, "qwen3-asr-0.6b-int8");
        assert_eq!(
            local.slots["audio.asr"].tts_model.as_deref(),
            Some("qwen3-tts-0.6b-customvoice")
        );
        assert_eq!(local.slots["embedding"].model_id, "qwen3-embedding:0.6b");
        assert_eq!(local.slots["vision.ocr"].model_id, "qwen3.5:4b");
        assert_eq!(local.slots["image.generate"].model_id, "flux2-klein-4b");

        let cn = RoutingPolicy::default_for_preset("hybrid-cn");
        assert_eq!(cn.slots["chat.fast"].cost_badge, "本机免费");
        assert_eq!(cn.slots["chat.fast"].model_id, "qwen3.5:4b");
        assert_eq!(cn.slots["chat.reasoning"].cost_badge, "标准计费 1x-2x");
        assert_eq!(cn.slots["chat.reasoning"].target, "cloud");
        assert_eq!(cn.slots["chat.reasoning"].model_id, "qwen4-max");
        assert_eq!(cn.slots["vision.ocr"].model_id, "qwen3-omni-flash");
        assert_eq!(cn.slots["image.generate"].model_id, "qwen-image-3.0-pro");
        assert_eq!(cn.slots["audio.asr"].model_id, "qwen3-asr-0.6b-int8");
        assert_eq!(
            cn.slots["audio.asr"].tts_model.as_deref(),
            Some("qwen3-tts-0.6b-customvoice")
        );

        let flagship = RoutingPolicy::default_for_preset("hybrid-flagship");
        assert_eq!(flagship.slots["chat.reasoning"].cost_badge, "旗舰计费 8x-15x");
        assert_eq!(flagship.slots["chat.reasoning"].target, "cloud");
        assert_eq!(flagship.slots["chat.reasoning"].model_id, "claude-opus-5-5");
        assert_eq!(flagship.slots["vision.ocr"].model_id, "gpt-6.1-terra");
        assert_eq!(flagship.slots["image.generate"].model_id, "gpt-image-2.6");
        assert_eq!(flagship.slots["audio.asr"].model_id, "qwen3-asr-0.6b-int8");
        assert_eq!(
            flagship.slots["audio.asr"].tts_model.as_deref(),
            Some("qwen3-tts-0.6b-customvoice")
        );
    }

    #[test]
    fn byok_api_key_is_masked_and_never_leaked_in_public_view_or_debug() {
        let mut policy = RoutingPolicy::default_for_preset("hybrid-flagship");
        policy.byok = ByokConfig {
            enabled: true,
            provider: "anthropic".to_string(),
            endpoint: Some("https://api.anthropic.com".to_string()),
            model: Some("claude-sonnet-4".to_string()),
            api_key: Some("sk-ant-secret-token-9876".to_string()),
        };

        let view = policy.to_public_view();
        let json_str = serde_json::to_string(&view).unwrap();
        assert!(!json_str.contains("sk-ant-secret-token-9876"));
        assert!(view.byok.api_key_configured);
        assert_eq!(view.byok.api_key_masked.as_deref(), Some("sk-****9876"));

        let dbg = format!("{:?}", policy.byok);
        assert!(!dbg.contains("sk-ant-secret-token-9876"));
    }

    #[test]
    fn monthly_rollover_resets_used_tokens_on_new_month() {
        let mut policy = RoutingPolicy::default_for_preset("hybrid-cn");
        policy.budget.used_tokens = 123_456;
        policy.budget.reset_month = "2020-01".to_string();

        let now_month = current_yyyy_mm();
        assert!(policy.apply_monthly_rollover(&now_month));
        assert_eq!(policy.budget.used_tokens, 0);
        assert_eq!(policy.budget.reset_month, now_month);
        assert!(!policy.apply_monthly_rollover(&now_month));
    }

    #[tokio::test]
    async fn policy_store_persists_atomically_and_enforces_local_only_invariants() {
        let dir = std::env::temp_dir().join(format!("wsx-policy-unit-{}", Uuid::new_v4().simple()));
        let path = dir.join("model-routing.json");

        let store = PolicyStore::open(path.clone()).unwrap();
        let initial = store.get_policy().await;
        assert_eq!(initial.preset, "local-only");

        // Reject cloud fallback in local-only
        let bad = store
            .update_policy(PolicyUpdateRequest {
                preset: Some("local-only".to_string()),
                fallback_rules: Some(FallbackRulesUpdateRequest {
                    on_local_unavailable: Some("fallback-cloud".to_string()),
                    on_cloud_unavailable: None,
                    require_cloud_authorization: None,
                }),
                ..Default::default()
            })
            .await;
        assert!(bad.is_err());

        // Reject negative limitTokens
        let bad_neg = store
            .update_policy(PolicyUpdateRequest {
                budget: Some(BudgetUpdateRequest {
                    limit_tokens: Some(serde_json::json!(-10)),
                    used_tokens: None,
                    reset_month: None,
                    auto_downgrade_to_local: None,
                }),
                ..Default::default()
            })
            .await;
        assert!(bad_neg.is_err());

        // Valid update + reload
        let updated = store
            .update_policy(PolicyUpdateRequest {
                preset: Some("hybrid-cn".to_string()),
                byok: Some(ByokUpdateRequest {
                    enabled: Some(true),
                    provider: Some("qwen".to_string()),
                    endpoint: Some(serde_json::json!("https://dashscope.aliyuncs.com/compatible-mode")),
                    model: Some(serde_json::json!("qwen-max")),
                    api_key: Some("sk-secret-unit-4321".to_string()),
                    clear_api_key: false,
                }),
                budget: Some(BudgetUpdateRequest {
                    limit_tokens: Some(serde_json::json!(5000)),
                    used_tokens: None,
                    reset_month: None,
                    auto_downgrade_to_local: Some(true),
                }),
                ..Default::default()
            })
            .await
            .unwrap();
        assert_eq!(updated.preset, "hybrid-cn");
        assert_eq!(updated.budget.limit_tokens, Some(5000));

        // Record token usage
        let after_usage = store.record_token_usage(5000).await.unwrap();
        assert!(after_usage.is_budget_exhausted());

        // Re-open from disk
        let reopened = PolicyStore::open(path.clone()).unwrap();
        let loaded = reopened.get_policy().await;
        assert_eq!(loaded.preset, "hybrid-cn");
        assert_eq!(loaded.budget.used_tokens, 5000);
        assert_eq!(loaded.byok.api_key.as_deref(), Some("sk-secret-unit-4321"));

        let _ = fs::remove_dir_all(&dir);
    }
}
