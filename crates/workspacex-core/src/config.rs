use std::path::PathBuf;

pub const DEFAULT_UPDATE_MANIFEST_URL: &str =
    "https://files.workspacex.cn/workspacex/latest.json";

#[derive(Debug, Clone)]
pub struct CoreConfig {
    /// Loopback bind host (always 127.0.0.1 for local desktop/browser safety).
    pub bind_host: String,
    /// Bind port (0 = ephemeral free loopback port).
    pub bind_port: u16,
    /// Local NestJS API upstream origin (e.g., `http://127.0.0.1:3200`).
    pub api_upstream: String,
    /// Optional Next.js standalone upstream origin (e.g., `http://127.0.0.1:3100`).
    pub web_upstream: Option<String>,
    /// Optional static SPA directory (takes precedence over `web_upstream` when present).
    pub static_web_dir: Option<PathBuf>,
    /// Optional AIDT Engine upstream origin (`WORKSPACEX_AIDT_UPSTREAM`, e.g., `http://127.0.0.1:8788`).
    pub aidt_upstream: Option<String>,
    /// Optional AIDT Studio static SPA directory (`WORKSPACEX_AIDT_STATIC_DIR`).
    pub aidt_static_dir: Option<PathBuf>,
    /// Release manifest URL for desktop/browser auto-update checks.
    pub update_manifest_url: String,
    /// Application semver string.
    pub app_version: String,
    /// Optional local Ollama base URL override (defaults to `OLLAMA_HOST` or `http://127.0.0.1:11434`).
    pub ollama_base_url: Option<String>,
    /// Optional local ASR transcription HTTP endpoint (`WORKSPACEX_ASR_URL`).
    pub asr_base_url: Option<String>,
    /// Optional OpenAI-compatible cloud endpoint base URL (`WORKSPACEX_CLOUD_BASE_URL`).
    pub cloud_base_url: Option<String>,
    /// Optional cloud API key (`WORKSPACEX_CLOUD_API_KEY`).
    pub cloud_api_key: Option<String>,
    /// Optional private organization AI server base URL (`WORKSPACEX_PRIVATE_AI_BASE_URL`).
    pub private_ai_base_url: Option<String>,
    /// Optional download directory override for installer packages (`WORKSPACEX_UPDATE_DOWNLOAD_DIR`).
    pub update_download_dir: Option<PathBuf>,
    /// Optional data directory override for 10-second web hotfix bundles (`WORKSPACEX_WEB_HOTFIX_DIR`).
    pub web_hotfix_data_dir: Option<PathBuf>,
    /// Optional SQLite path for local knowledge store (`WORKSPACEX_KNOWLEDGE_DB`).
    /// When `None`, defaults to `default_knowledge_db_path()` (persistent file).
    /// Pass `":memory:"` explicitly only when an ephemeral in-memory store is desired.
    pub knowledge_db_path: Option<PathBuf>,
    /// Optional explicit path for persisted model routing policy JSON (`WORKSPACEX_POLICY_PATH`).
    /// Resolution order: `policy_path` -> `WORKSPACEX_POLICY_PATH` -> `WORKSPACEX_DATA_DIR/model-routing.json`
    /// -> `$HOME/.workspacex/model-routing.json` -> temp fallback.
    pub policy_path: Option<PathBuf>,
    /// Optional explicit directory for downloaded local multimodal models (`WORKSPACEX_MODELS_DIR`).
    pub models_dir: Option<PathBuf>,
    /// When `true` (`WORKSPACEX_STRIP_API_PREFIX=1`/`true`), strips leading `/api` before
    /// proxying `/api/*` requests to `api_upstream` (used when bundled `web-standalone` sets
    /// `NEXT_PUBLIC_API_URL=/api`). Defaults to `false` to preserve `/api/...` routes.
    pub strip_api_prefix: bool,
}

fn non_empty_path_env(var: &str) -> Option<PathBuf> {
    std::env::var(var)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

fn home_workspacex_dir() -> Option<PathBuf> {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|home| PathBuf::from(home).join(".workspacex"))
}

pub fn default_knowledge_db_path() -> PathBuf {
    if let Some(dir) = non_empty_path_env("WORKSPACEX_DATA_DIR") {
        return dir.join("knowledge.sqlite");
    }
    if let Some(wsx_dir) = home_workspacex_dir() {
        return wsx_dir.join("knowledge.sqlite");
    }
    std::env::temp_dir()
        .join("workspacex")
        .join("knowledge.sqlite")
}

pub fn resolve_policy_path(override_path: Option<&std::path::Path>) -> PathBuf {
    if let Some(p) = override_path {
        if !p.as_os_str().is_empty() {
            return p.to_path_buf();
        }
    }
    if let Some(p) = non_empty_path_env("WORKSPACEX_POLICY_PATH") {
        return p;
    }
    if let Some(dir) = non_empty_path_env("WORKSPACEX_DATA_DIR") {
        return dir.join("model-routing.json");
    }
    if let Some(wsx_dir) = home_workspacex_dir() {
        return wsx_dir.join("model-routing.json");
    }
    std::env::temp_dir()
        .join("workspacex")
        .join("model-routing.json")
}

pub fn resolve_models_dir(override_dir: Option<&std::path::Path>) -> PathBuf {
    if let Some(p) = override_dir {
        if !p.as_os_str().is_empty() {
            return p.to_path_buf();
        }
    }
    if let Some(p) = non_empty_path_env("WORKSPACEX_MODELS_DIR") {
        return p;
    }
    if let Some(dir) = non_empty_path_env("WORKSPACEX_DATA_DIR") {
        return dir.join("models");
    }
    if let Some(wsx_dir) = home_workspacex_dir() {
        return wsx_dir.join("models");
    }
    std::env::temp_dir().join("workspacex").join("models")
}

pub fn resolve_workspacex_root_dir(models_dir: &std::path::Path) -> PathBuf {
    if let Some(dir) = non_empty_path_env("WORKSPACEX_DATA_DIR") {
        return dir;
    }
    if let Some(parent) = models_dir.parent() {
        if !parent.as_os_str().is_empty() {
            return parent.to_path_buf();
        }
    }
    home_workspacex_dir().unwrap_or_else(|| std::env::temp_dir().join("workspacex"))
}

impl Default for CoreConfig {
    fn default() -> Self {
        Self {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: "http://127.0.0.1:3200".to_string(),
            web_upstream: Some("http://127.0.0.1:3100".to_string()),
            static_web_dir: None,
            aidt_upstream: None,
            aidt_static_dir: None,
            update_manifest_url: DEFAULT_UPDATE_MANIFEST_URL.to_string(),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            ollama_base_url: None,
            asr_base_url: None,
            cloud_base_url: None,
            cloud_api_key: None,
            private_ai_base_url: None,
            update_download_dir: None,
            web_hotfix_data_dir: None,
            knowledge_db_path: None,
            policy_path: None,
            models_dir: None,
            strip_api_prefix: false,
        }
    }
}

impl CoreConfig {
    pub fn from_env() -> Self {
        let mut cfg = Self::default();
        if let Ok(v) = std::env::var("WORKSPACEX_CORE_HOST") {
            if !v.trim().is_empty() {
                cfg.bind_host = v;
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_CORE_PORT") {
            if let Ok(port) = v.parse::<u16>() {
                cfg.bind_port = port;
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_API_UPSTREAM") {
            if !v.trim().is_empty() {
                cfg.api_upstream = v.trim_end_matches('/').to_string();
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_WEB_UPSTREAM") {
            if v.trim().is_empty() {
                cfg.web_upstream = None;
            } else {
                cfg.web_upstream = Some(v.trim_end_matches('/').to_string());
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_STATIC_WEB_DIR") {
            if !v.trim().is_empty() {
                cfg.static_web_dir = Some(PathBuf::from(v));
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_AIDT_UPSTREAM") {
            let trimmed = v.trim().trim_end_matches('/');
            if trimmed.is_empty() {
                cfg.aidt_upstream = None;
            } else {
                cfg.aidt_upstream = Some(trimmed.to_string());
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_AIDT_STATIC_DIR") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                cfg.aidt_static_dir = Some(PathBuf::from(trimmed));
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_UPDATE_MANIFEST_URL") {
            if !v.trim().is_empty() {
                cfg.update_manifest_url = v;
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_ASR_URL") {
            let trimmed = v.trim().trim_end_matches('/');
            if !trimmed.is_empty() {
                cfg.asr_base_url = Some(trimmed.to_string());
            }
        }
        if let Ok(v) = std::env::var("OLLAMA_HOST") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                let normalized = if trimmed.starts_with("http://") || trimmed.starts_with("https://")
                {
                    trimmed.trim_end_matches('/').to_string()
                } else {
                    format!("http://{}", trimmed.trim_end_matches('/'))
                };
                cfg.ollama_base_url = Some(normalized);
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_CLOUD_BASE_URL") {
            let trimmed = v.trim().trim_end_matches('/');
            if !trimmed.is_empty() {
                cfg.cloud_base_url = Some(trimmed.to_string());
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_CLOUD_API_KEY") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                cfg.cloud_api_key = Some(trimmed.to_string());
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_PRIVATE_AI_BASE_URL") {
            let trimmed = v.trim().trim_end_matches('/');
            if !trimmed.is_empty() {
                cfg.private_ai_base_url = Some(trimmed.to_string());
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_UPDATE_DOWNLOAD_DIR") {
            if !v.trim().is_empty() {
                cfg.update_download_dir = Some(PathBuf::from(v.trim()));
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_WEB_HOTFIX_DIR") {
            if !v.trim().is_empty() {
                cfg.web_hotfix_data_dir = Some(PathBuf::from(v.trim()));
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_KNOWLEDGE_DB") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                cfg.knowledge_db_path = Some(PathBuf::from(trimmed));
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_POLICY_PATH") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                cfg.policy_path = Some(PathBuf::from(trimmed));
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_MODELS_DIR") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                cfg.models_dir = Some(PathBuf::from(trimmed));
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_STRIP_API_PREFIX") {
            let trimmed = v.trim();
            cfg.strip_api_prefix = trimmed == "1" || trimmed.eq_ignore_ascii_case("true");
        }
        cfg
    }
}
