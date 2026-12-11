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
    /// Release manifest URL for desktop/browser auto-update checks.
    pub update_manifest_url: String,
    /// Application semver string.
    pub app_version: String,
}

impl Default for CoreConfig {
    fn default() -> Self {
        Self {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: "http://127.0.0.1:3200".to_string(),
            web_upstream: Some("http://127.0.0.1:3100".to_string()),
            static_web_dir: None,
            update_manifest_url: DEFAULT_UPDATE_MANIFEST_URL.to_string(),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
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
        if let Ok(v) = std::env::var("WORKSPACEX_UPDATE_MANIFEST_URL") {
            if !v.trim().is_empty() {
                cfg.update_manifest_url = v;
            }
        }
        cfg
    }
}
