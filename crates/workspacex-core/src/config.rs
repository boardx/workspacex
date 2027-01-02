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
    /// Optional HuggingFace mirror base URL (`WORKSPACEX_HF_MIRROR`, defaults to `https://hf-mirror.com`).
    pub hf_mirror: Option<String>,
    /// When `true` (`WORKSPACEX_STRIP_API_PREFIX=1`/`true`), strips leading `/api` before
    /// proxying `/api/*` requests to `api_upstream` (used when bundled `web-standalone` sets
    /// `NEXT_PUBLIC_API_URL=/api`). Defaults to `false` to preserve `/api/...` routes.
    pub strip_api_prefix: bool,
    /// When `true` (`WORKSPACEX_ISOLATED_MODE=1`/`true`), disables update network checks/downloads/installs,
    /// clears cloud endpoints/keys, and confines runtime I/O to isolated paths.
    pub isolated_mode: bool,
    /// Optional explicit allowlisted loopback port (`!= 0 && != 11434`) for an isolated Ollama instance,
    /// populated in `from_env()` from `WSX_ISOLATED_ALLOWED_OLLAMA_PORT` (None by default).
    pub isolated_allowed_ollama_port: Option<u16>,
    /// Explicit allowlist of trusted isolated Ollama origins (`http://127.0.0.1:<port>`, etc.),
    /// populated in `from_env()` from `WSX_ISOLATED_ALLOWED_OLLAMA_URL` (empty by default).
    pub isolated_allowed_ollama_urls: Vec<String>,
    /// Explicit allowlist of trusted isolated upstream origins (API/Web/AIDT/ASR),
    /// populated in `from_env()` from `WSX_ISOLATED_ALLOWED_API_UPSTREAM`,
    /// `WSX_ISOLATED_ALLOWED_WEB_UPSTREAM`, `WSX_ISOLATED_ALLOWED_AIDT_UPSTREAM`, etc. (empty by default).
    pub isolated_allowed_upstreams: Vec<String>,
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

fn env_flag_enabled(var: &str) -> bool {
    std::env::var(var)
        .ok()
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false)
}

pub fn is_strict_offline_env() -> bool {
    env_flag_enabled("WORKSPACEX_STRICT_OFFLINE")
}

pub const SHARED_MODEL_BUNDLE_IDS: &[&str] = &[
    "com.workspacex.local",
    "us.workspacex.desktop",
    "us.boardx.workspacex",
    "WorkspaceX",
    "com.workspacex.aidt",
    "AIDT",
];

pub fn is_temp_models_dir(path: &std::path::Path) -> bool {
    let temp_dir = std::env::temp_dir();
    path.starts_with(&temp_dir)
        || path.starts_with("/tmp")
        || path.starts_with("/private/tmp")
        || path.starts_with("/var/folders")
        || path.starts_with("/private/var/folders")
}

pub fn legacy_models_search_dirs_for_env(
    primary_models_dir: &std::path::Path,
    isolated_env: bool,
    home: Option<&std::path::Path>,
    local_app_data: Option<&std::path::Path>,
    app_data: Option<&std::path::Path>,
    enforce_temp_short_circuit: bool,
) -> Vec<PathBuf> {
    if isolated_env || (enforce_temp_short_circuit && is_temp_models_dir(primary_models_dir)) {
        return Vec::new();
    }
    let Some(home) = home.filter(|h| primary_models_dir.starts_with(h)) else {
        return Vec::new();
    };

    let mut candidates: Vec<PathBuf> = Vec::new();
    candidates.push(home.join(".workspacex").join("models"));
    let app_support = home.join("Library").join("Application Support");
    for id in SHARED_MODEL_BUNDLE_IDS {
        candidates.push(app_support.join(id).join("models"));
    }
    candidates.push(home.join(".aidt").join("models"));

    if let Some(lad) = local_app_data.filter(|p| !enforce_temp_short_circuit || !is_temp_models_dir(p)) {
        for id in SHARED_MODEL_BUNDLE_IDS {
            candidates.push(lad.join(id).join("models"));
        }
    } else {
        let win_local = home.join("AppData").join("Local");
        for id in SHARED_MODEL_BUNDLE_IDS {
            candidates.push(win_local.join(id).join("models"));
        }
    }

    if let Some(ad) = app_data.filter(|p| !enforce_temp_short_circuit || !is_temp_models_dir(p)) {
        for id in SHARED_MODEL_BUNDLE_IDS {
            candidates.push(ad.join(id).join("models"));
        }
    } else {
        let win_roaming = home.join("AppData").join("Roaming");
        for id in SHARED_MODEL_BUNDLE_IDS {
            candidates.push(win_roaming.join(id).join("models"));
        }
    }

    let mut out: Vec<PathBuf> = Vec::new();
    for dir in candidates {
        if dir == primary_models_dir || !dir.is_dir() {
            continue;
        }
        if !out.iter().any(|existing| existing == &dir) {
            out.push(dir);
        }
    }
    out
}

/// Returns persistent user-level model directories used by earlier WorkspaceX / AIDT versions
/// so reinstalling or upgrading the app bundle never forces re-downloading already-present models.
/// Returns an empty list in isolated mode or when `primary_models_dir` is under temp or outside `$HOME`.
pub fn legacy_models_search_dirs(primary_models_dir: &std::path::Path) -> Vec<PathBuf> {
    let isolated =
        env_flag_enabled("WORKSPACEX_ISOLATED_MODE") || env_flag_enabled("AIDT_ISOLATED_MODE");
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let local_app_data = non_empty_path_env("LOCALAPPDATA");
    let app_data = non_empty_path_env("APPDATA");
    legacy_models_search_dirs_for_env(
        primary_models_dir,
        isolated,
        home.as_deref(),
        local_app_data.as_deref(),
        app_data.as_deref(),
        true,
    )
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
            hf_mirror: None,
            strip_api_prefix: false,
            isolated_mode: false,
            isolated_allowed_ollama_port: None,
            isolated_allowed_ollama_urls: Vec::new(),
            isolated_allowed_upstreams: Vec::new(),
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
        let mut explicit_api_upstream = false;
        if let Ok(v) = std::env::var("WORKSPACEX_API_UPSTREAM") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                cfg.api_upstream = trimmed.trim_end_matches('/').to_string();
                explicit_api_upstream = true;
            }
        }
        let mut explicit_web_upstream = false;
        if let Ok(v) = std::env::var("WORKSPACEX_WEB_UPSTREAM") {
            let trimmed = v.trim();
            if trimmed.is_empty() {
                cfg.web_upstream = None;
            } else {
                cfg.web_upstream = Some(trimmed.trim_end_matches('/').to_string());
                explicit_web_upstream = true;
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
        if let Ok(v) = std::env::var("WORKSPACEX_HF_MIRROR") {
            let trimmed = v.trim().trim_end_matches('/');
            if !trimmed.is_empty() {
                cfg.hf_mirror = Some(trimmed.to_string());
            }
        }
        if let Ok(v) = std::env::var("WORKSPACEX_STRIP_API_PREFIX") {
            let trimmed = v.trim();
            cfg.strip_api_prefix = trimmed == "1" || trimmed.eq_ignore_ascii_case("true");
        }
        if let Ok(v) = std::env::var("WORKSPACEX_ISOLATED_MODE") {
            let trimmed = v.trim();
            cfg.isolated_mode =
                trimmed == "1" || trimmed.eq_ignore_ascii_case("true") || trimmed.eq_ignore_ascii_case("yes");
        }
        if cfg.isolated_mode {
            if !explicit_api_upstream {
                cfg.api_upstream.clear();
            }
            if !explicit_web_upstream {
                cfg.web_upstream = None;
            }
            cfg.ollama_base_url = std::env::var("WORKSPACEX_ISOLATED_OLLAMA_URL")
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
                .map(|trimmed| {
                    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
                        trimmed.trim_end_matches('/').to_string()
                    } else {
                        format!("http://{}", trimmed.trim_end_matches('/'))
                    }
                });
            cfg.cloud_base_url = None;
            cfg.cloud_api_key = None;
            cfg.private_ai_base_url = None;
            cfg.hf_mirror = None;
            cfg.update_manifest_url.clear();
        } else if is_strict_offline_env() {
            cfg.cloud_base_url = None;
            cfg.cloud_api_key = None;
            if cfg
                .private_ai_base_url
                .as_deref()
                .is_some_and(|u| normalize_isolated_http_loopback_origin(u).is_err())
            {
                cfg.private_ai_base_url = None;
            }
            cfg.hf_mirror = None;
            cfg.update_manifest_url.clear();
        }
        for var in [
            "WSX_ISOLATED_ALLOWED_OLLAMA_PORT",
            "WORKSPACEX_ISOLATED_ALLOWED_OLLAMA_PORT",
            "AIDT_ISOLATED_ALLOWED_OLLAMA_PORT",
        ] {
            if let Ok(raw) = std::env::var(var) {
                if let Ok(port) = raw.trim().parse::<u16>() {
                    if port != 0 && port != 11434 {
                        cfg.isolated_allowed_ollama_port = Some(port);
                        break;
                    }
                }
            }
        }
        for var in [
            "WSX_ISOLATED_ALLOWED_OLLAMA_URL",
            "WSX_ISOLATED_ALLOWED_OLLAMA_URLS",
            "WORKSPACEX_ISOLATED_ALLOWED_OLLAMA_URL",
        ] {
            Self::extend_allowlist_from_env(&mut cfg.isolated_allowed_ollama_urls, var);
        }
        for var in [
            "WSX_ISOLATED_ALLOWED_API_UPSTREAM",
            "WSX_ISOLATED_ALLOWED_WEB_UPSTREAM",
            "WSX_ISOLATED_ALLOWED_AIDT_UPSTREAM",
            "WSX_ISOLATED_ALLOWED_ASR_UPSTREAM",
            "WSX_ISOLATED_ALLOWED_UPSTREAMS",
            "WORKSPACEX_ISOLATED_ALLOWED_API_UPSTREAM",
            "WORKSPACEX_ISOLATED_ALLOWED_WEB_UPSTREAM",
            "WORKSPACEX_ISOLATED_ALLOWED_AIDT_UPSTREAM",
        ] {
            Self::extend_allowlist_from_env(&mut cfg.isolated_allowed_upstreams, var);
        }
        cfg
    }

    fn extend_allowlist_from_env(target: &mut Vec<String>, var: &str) {
        if let Ok(raw) = std::env::var(var) {
            for part in raw.split(|c| c == ',' || c == ';') {
                let trimmed = part.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok((origin, _port)) = normalize_isolated_http_loopback_origin(trimmed) {
                    if !target.contains(&origin) {
                        target.push(origin);
                    }
                }
            }
        }
    }

    fn is_isolated_ollama_origin_allowlisted(&self, origin: &str, port: u16) -> bool {
        if port == 0 || port == 11434 {
            return false;
        }
        let port_allowlisted = self
            .isolated_allowed_ollama_port
            .is_some_and(|allowed_port| allowed_port != 0 && allowed_port != 11434 && allowed_port == port);
        if port_allowlisted {
            return true;
        }
        self.isolated_allowed_ollama_urls.iter().any(|entry| {
            normalize_isolated_http_loopback_origin(entry)
                .map(|(allowed_origin, allowed_port)| {
                    allowed_port != 11434 && allowed_origin == origin
                })
                .unwrap_or(false)
        })
    }

    /// Validates `self.ollama_base_url` for request-time use.
    ///
    /// When `self.isolated_mode == true`, enforces fail-closed rules:
    /// - must be non-empty, `http://` loopback-only (`127.0.0.1`, `[::1]`, `localhost`)
    /// - port `11434` (host default Ollama) is ALWAYS rejected even if listed in the allowlist
    /// - must match `self.isolated_allowed_ollama_port` (`!= 11434`) or an entry in
    ///   `self.isolated_allowed_ollama_urls`
    pub fn validated_isolated_ollama_url(&self) -> Result<&str, &'static str> {
        self.validated_isolated_ollama_url_for_mode(self.isolated_mode)
    }

    pub fn validated_isolated_ollama_url_for_mode(
        &self,
        isolated_mode: bool,
    ) -> Result<&str, &'static str> {
        let Some(raw) = self
            .ollama_base_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Err(if isolated_mode {
                "ISOLATED_OLLAMA_UNCONFIGURED"
            } else {
                "OLLAMA_URL_NOT_CONFIGURED"
            });
        };

        if !isolated_mode {
            return Ok(raw);
        }

        let (origin, port) = normalize_isolated_http_loopback_origin(raw)?;
        if port == 11434 {
            return Err("ISOLATED_OLLAMA_DEFAULT_PORT_BLOCKED");
        }

        if !self.is_isolated_ollama_origin_allowlisted(&origin, port) {
            return Err("ISOLATED_OLLAMA_NOT_ALLOWLISTED");
        }

        Ok(raw)
    }

    /// Validates an upstream URL (`api`, `web`, `aidt`, `asr`, or `ollama`) for request-time use.
    ///
    /// When `self.isolated_mode == true`, enforces fail-closed rules:
    /// - must be non-empty, `http://` loopback-only (`127.0.0.1`, `[::1]`, `localhost`)
    /// - for `ollama`: port `11434` is ALWAYS rejected, and target must match
    ///   `isolated_allowed_ollama_port` or `isolated_allowed_ollama_urls`
    /// - for other upstreams: origin MUST match an entry in `isolated_allowed_upstreams`
    ///   (unallowlisted host-default ports `3200` for API and `3000`/`3100` for Web are rejected
    ///   with `ISOLATED_UPSTREAM_DEFAULT_PORT_BLOCKED`)
    pub fn validated_isolated_upstream<'a>(
        &self,
        url: &'a str,
        kind: &str,
    ) -> Result<&'a str, &'static str> {
        self.validated_isolated_upstream_for_mode(self.isolated_mode, url, kind)
    }

    pub fn validated_isolated_upstream_for_mode<'a>(
        &self,
        isolated_mode: bool,
        url: &'a str,
        kind: &str,
    ) -> Result<&'a str, &'static str> {
        let trimmed = url.trim();
        if trimmed.is_empty() {
            return Err("ISOLATED_UPSTREAM_UNCONFIGURED");
        }

        if !isolated_mode {
            return Ok(trimmed);
        }

        let (origin, port) = normalize_isolated_http_loopback_origin(trimmed)?;

        if kind.eq_ignore_ascii_case("ollama") {
            if port == 11434 {
                return Err("ISOLATED_OLLAMA_DEFAULT_PORT_BLOCKED");
            }
            if !self.is_isolated_ollama_origin_allowlisted(&origin, port) {
                return Err("ISOLATED_OLLAMA_NOT_ALLOWLISTED");
            }
            return Ok(trimmed);
        }

        let allowlisted = self.isolated_allowed_upstreams.iter().any(|entry| {
            normalize_isolated_http_loopback_origin(entry)
                .map(|(allowed_origin, _)| allowed_origin == origin)
                .unwrap_or(false)
        });

        if !allowlisted {
            let is_default_host_port = (kind.eq_ignore_ascii_case("api") && port == 3200)
                || (kind.eq_ignore_ascii_case("web") && (port == 3000 || port == 3100));
            if is_default_host_port {
                return Err("ISOLATED_UPSTREAM_DEFAULT_PORT_BLOCKED");
            }
            return Err("ISOLATED_UPSTREAM_NOT_ALLOWLISTED");
        }

        Ok(trimmed)
    }
}

/// Parses and normalizes an isolated target URL into `(scheme://host:port, port)`.
/// Only `http://` loopback targets (`127.0.0.1`, `[::1]`, `localhost`) without credentials are accepted.
pub fn normalize_isolated_http_loopback_origin(raw: &str) -> Result<(String, u16), &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("ISOLATED_TARGET_MISSING");
    }
    let parsed = reqwest::Url::parse(trimmed).map_err(|_| "ISOLATED_TARGET_INVALID_URL")?;
    if parsed.scheme() != "http" {
        return Err("ISOLATED_TARGET_INVALID_SCHEME");
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("ISOLATED_TARGET_INVALID_URL");
    }
    let Some(host) = parsed.host_str() else {
        return Err("ISOLATED_TARGET_INVALID_URL");
    };
    let host_lower = host.to_ascii_lowercase();
    let is_loopback = matches!(host_lower.as_str(), "127.0.0.1" | "[::1]" | "localhost");
    if !is_loopback {
        return Err("ISOLATED_TARGET_NON_LOOPBACK");
    }
    let Some(port) = parsed.port_or_known_default() else {
        return Err("ISOLATED_TARGET_INVALID_URL");
    };
    Ok((format!("http://{host_lower}:{port}"), port))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static CONFIG_ENV_LOCK: Mutex<()> = Mutex::new(());

    struct EnvRestore(Vec<(String, Option<String>)>);

    impl EnvRestore {
        fn capture(keys: &[&str]) -> Self {
            Self(
                keys.iter()
                    .map(|k| ((*k).to_string(), std::env::var(k).ok()))
                    .collect(),
            )
        }
    }

    impl Drop for EnvRestore {
        fn drop(&mut self) {
            for (k, v) in &self.0 {
                match v {
                    Some(val) => std::env::set_var(k, val),
                    None => std::env::remove_var(k),
                }
            }
        }
    }

    #[test]
    fn normalize_accepts_http_loopback_and_rejects_non_loopback_or_https() {
        assert_eq!(
            normalize_isolated_http_loopback_origin("http://127.0.0.1:49123/"),
            Ok(("http://127.0.0.1:49123".to_string(), 49123))
        );
        assert_eq!(
            normalize_isolated_http_loopback_origin("http://[::1]:49124/api/tags"),
            Ok(("http://[::1]:49124".to_string(), 49124))
        );
        assert_eq!(
            normalize_isolated_http_loopback_origin("http://LOCALHOST:49125"),
            Ok(("http://localhost:49125".to_string(), 49125))
        );
        assert_eq!(
            normalize_isolated_http_loopback_origin("https://127.0.0.1:49123"),
            Err("ISOLATED_TARGET_INVALID_SCHEME")
        );
        assert_eq!(
            normalize_isolated_http_loopback_origin("http://192.168.1.10:49123"),
            Err("ISOLATED_TARGET_NON_LOOPBACK")
        );
        assert_eq!(
            normalize_isolated_http_loopback_origin("http://example.com:80"),
            Err("ISOLATED_TARGET_NON_LOOPBACK")
        );
        assert_eq!(
            normalize_isolated_http_loopback_origin("   "),
            Err("ISOLATED_TARGET_MISSING")
        );
    }

    #[test]
    fn validated_isolated_ollama_rejects_default_port_11434_and_unregistered_targets() {
        // Default port 11434 is ALWAYS rejected in isolated mode, even if placed in allowlist or port field.
        let cfg_default_port = CoreConfig {
            isolated_mode: true,
            ollama_base_url: Some("http://127.0.0.1:11434".to_string()),
            isolated_allowed_ollama_port: Some(11434),
            isolated_allowed_ollama_urls: vec!["http://127.0.0.1:11434".to_string()],
            ..CoreConfig::default()
        };
        assert_eq!(
            cfg_default_port.validated_isolated_ollama_url(),
            Err("ISOLATED_OLLAMA_DEFAULT_PORT_BLOCKED")
        );

        // Unregistered ephemeral loopback target is rejected.
        let cfg_unregistered = CoreConfig {
            isolated_mode: true,
            ollama_base_url: Some("http://127.0.0.1:45555".to_string()),
            isolated_allowed_ollama_port: None,
            isolated_allowed_ollama_urls: Vec::new(),
            ..CoreConfig::default()
        };
        assert_eq!(
            cfg_unregistered.validated_isolated_ollama_url(),
            Err("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
        );

        // Mismatched isolated_allowed_ollama_port is rejected.
        let cfg_mismatch_port = CoreConfig {
            isolated_mode: true,
            ollama_base_url: Some("http://127.0.0.1:45555".to_string()),
            isolated_allowed_ollama_port: Some(45556),
            ..CoreConfig::default()
        };
        assert_eq!(
            cfg_mismatch_port.validated_isolated_ollama_url(),
            Err("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
        );

        // Matching isolated_allowed_ollama_port on non-loopback host is still rejected.
        let cfg_non_loopback_port = CoreConfig {
            isolated_mode: true,
            ollama_base_url: Some("http://192.168.1.25:45555".to_string()),
            isolated_allowed_ollama_port: Some(45555),
            ..CoreConfig::default()
        };
        assert_eq!(
            cfg_non_loopback_port.validated_isolated_ollama_url(),
            Err("ISOLATED_TARGET_NON_LOOPBACK")
        );

        // Explicitly allowlisted non-11434 loopback port via isolated_allowed_ollama_port is accepted.
        let cfg_allowed_port = CoreConfig {
            isolated_mode: true,
            ollama_base_url: Some("http://127.0.0.1:45555/".to_string()),
            isolated_allowed_ollama_port: Some(45555),
            ..CoreConfig::default()
        };
        assert_eq!(
            cfg_allowed_port.validated_isolated_ollama_url(),
            Ok("http://127.0.0.1:45555/")
        );

        // Explicitly allowlisted non-11434 loopback target via URL allowlist is accepted.
        let cfg_allowed_url = CoreConfig {
            isolated_mode: true,
            ollama_base_url: Some("http://127.0.0.1:45555/".to_string()),
            isolated_allowed_ollama_urls: vec!["http://127.0.0.1:45555".to_string()],
            ..CoreConfig::default()
        };
        assert_eq!(
            cfg_allowed_url.validated_isolated_ollama_url(),
            Ok("http://127.0.0.1:45555/")
        );
    }

    #[test]
    fn validated_isolated_upstream_enforces_allowlist_and_host_defaults() {
        let cfg = CoreConfig {
            isolated_mode: true,
            isolated_allowed_upstreams: vec!["http://127.0.0.1:43200".to_string()],
            ..CoreConfig::default()
        };
        assert_eq!(
            cfg.validated_isolated_upstream("http://127.0.0.1:3200", "api"),
            Err("ISOLATED_UPSTREAM_DEFAULT_PORT_BLOCKED")
        );
        assert_eq!(
            cfg.validated_isolated_upstream("http://127.0.0.1:3000", "web"),
            Err("ISOLATED_UPSTREAM_DEFAULT_PORT_BLOCKED")
        );
        assert_eq!(
            cfg.validated_isolated_upstream("http://127.0.0.1:48888", "api"),
            Err("ISOLATED_UPSTREAM_NOT_ALLOWLISTED")
        );
        assert_eq!(
            cfg.validated_isolated_upstream("http://127.0.0.1:43200/", "api"),
            Ok("http://127.0.0.1:43200/")
        );
        assert_eq!(
            cfg.validated_isolated_upstream("http://10.0.0.5:43200", "api"),
            Err("ISOLATED_TARGET_NON_LOOPBACK")
        );
    }

    #[test]
    fn from_env_populates_isolated_allowlists_only_from_explicit_env_vars() {
        let _lock = CONFIG_ENV_LOCK.lock().unwrap();
        let _restore = EnvRestore::capture(&[
            "WORKSPACEX_ISOLATED_MODE",
            "WORKSPACEX_ISOLATED_OLLAMA_URL",
            "WORKSPACEX_API_UPSTREAM",
            "WORKSPACEX_WEB_UPSTREAM",
            "WORKSPACEX_AIDT_UPSTREAM",
            "WORKSPACEX_HF_MIRROR",
            "WSX_ISOLATED_ALLOWED_OLLAMA_PORT",
            "WORKSPACEX_ISOLATED_ALLOWED_OLLAMA_PORT",
            "AIDT_ISOLATED_ALLOWED_OLLAMA_PORT",
            "WSX_ISOLATED_ALLOWED_OLLAMA_URL",
            "WSX_ISOLATED_ALLOWED_API_UPSTREAM",
            "WSX_ISOLATED_ALLOWED_WEB_UPSTREAM",
            "WSX_ISOLATED_ALLOWED_AIDT_UPSTREAM",
        ]);

        std::env::set_var("WORKSPACEX_ISOLATED_MODE", "1");
        std::env::set_var("WORKSPACEX_ISOLATED_OLLAMA_URL", "http://127.0.0.1:49991");
        std::env::set_var("WORKSPACEX_API_UPSTREAM", "http://127.0.0.1:49992");
        std::env::set_var("WORKSPACEX_HF_MIRROR", "https://hf-mirror.com");
        std::env::remove_var("WSX_ISOLATED_ALLOWED_OLLAMA_PORT");
        std::env::remove_var("WORKSPACEX_ISOLATED_ALLOWED_OLLAMA_PORT");
        std::env::remove_var("AIDT_ISOLATED_ALLOWED_OLLAMA_PORT");
        std::env::remove_var("WSX_ISOLATED_ALLOWED_OLLAMA_URL");
        std::env::remove_var("WSX_ISOLATED_ALLOWED_API_UPSTREAM");
        std::env::remove_var("WSX_ISOLATED_ALLOWED_WEB_UPSTREAM");
        std::env::remove_var("WSX_ISOLATED_ALLOWED_AIDT_UPSTREAM");

        let cfg_no_allowlist = CoreConfig::from_env();
        assert_eq!(cfg_no_allowlist.hf_mirror, None);
        assert_eq!(cfg_no_allowlist.isolated_allowed_ollama_port, None);
        assert!(cfg_no_allowlist.isolated_allowed_ollama_urls.is_empty());
        assert!(cfg_no_allowlist.isolated_allowed_upstreams.is_empty());
        assert_eq!(
            cfg_no_allowlist.validated_isolated_ollama_url(),
            Err("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
        );
        assert_eq!(
            cfg_no_allowlist.validated_isolated_upstream(&cfg_no_allowlist.api_upstream, "api"),
            Err("ISOLATED_UPSTREAM_NOT_ALLOWLISTED")
        );

        // Default port 11434 in WSX_ISOLATED_ALLOWED_OLLAMA_PORT is never accepted.
        std::env::set_var("WSX_ISOLATED_ALLOWED_OLLAMA_PORT", "11434");
        assert_eq!(CoreConfig::from_env().isolated_allowed_ollama_port, None);

        // Explicit non-11434 WSX_ISOLATED_ALLOWED_OLLAMA_PORT allowlists matching loopback port.
        std::env::set_var("WSX_ISOLATED_ALLOWED_OLLAMA_PORT", "49991");
        let cfg_port_allowlist = CoreConfig::from_env();
        assert_eq!(cfg_port_allowlist.isolated_allowed_ollama_port, Some(49991));
        assert_eq!(
            cfg_port_allowlist.validated_isolated_ollama_url(),
            Ok("http://127.0.0.1:49991")
        );
        std::env::remove_var("WSX_ISOLATED_ALLOWED_OLLAMA_PORT");

        std::env::set_var("WSX_ISOLATED_ALLOWED_OLLAMA_URL", "http://127.0.0.1:49991/");
        std::env::set_var("WSX_ISOLATED_ALLOWED_API_UPSTREAM", "http://127.0.0.1:49992/");
        std::env::set_var("WSX_ISOLATED_ALLOWED_WEB_UPSTREAM", "http://127.0.0.1:49993/");
        std::env::set_var("WSX_ISOLATED_ALLOWED_AIDT_UPSTREAM", "http://127.0.0.1:49994/");

        let cfg_with_allowlist = CoreConfig::from_env();
        assert_eq!(
            cfg_with_allowlist.validated_isolated_ollama_url(),
            Ok("http://127.0.0.1:49991")
        );
        assert_eq!(
            cfg_with_allowlist.validated_isolated_upstream("http://127.0.0.1:49992", "api"),
            Ok("http://127.0.0.1:49992")
        );
        assert_eq!(
            cfg_with_allowlist.validated_isolated_upstream("http://127.0.0.1:49993", "web"),
            Ok("http://127.0.0.1:49993")
        );
        assert_eq!(
            cfg_with_allowlist.validated_isolated_upstream("http://127.0.0.1:49994", "aidt"),
            Ok("http://127.0.0.1:49994")
        );
    }

    #[test]
    fn legacy_models_search_dirs_short_circuits_tmp_and_var_folders_and_discovers_com_workspacex_local() {
        let _lock = CONFIG_ENV_LOCK.lock().unwrap();
        let _restore = EnvRestore::capture(&["WORKSPACEX_ISOLATED_MODE", "AIDT_ISOLATED_MODE"]);
        std::env::remove_var("WORKSPACEX_ISOLATED_MODE");
        std::env::remove_var("AIDT_ISOLATED_MODE");

        for temp_path in [
            "/tmp/wsx-r20/models",
            "/private/tmp/wsx-r20/models",
            "/var/folders/ab/cd1234/T/wsx-r20/models",
            "/private/var/folders/ab/cd1234/T/wsx-r20/models",
        ] {
            assert!(
                is_temp_models_dir(std::path::Path::new(temp_path)),
                "{temp_path} must be detected as a temp models dir"
            );
            assert!(
                legacy_models_search_dirs(std::path::Path::new(temp_path)).is_empty(),
                "{temp_path} must never scan $HOME even when WORKSPACEX_ISOLATED_MODE is unset"
            );
        }

        let sandbox = std::env::temp_dir().join(format!(
            "wsx-cfg-legacy-roots-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let fake_home = sandbox.join("home");
        let primary = fake_home.join(".workspacex").join("models");
        let tauri_local = fake_home
            .join("Library")
            .join("Application Support")
            .join("com.workspacex.local")
            .join("models");
        let desktop_id = fake_home
            .join("Library")
            .join("Application Support")
            .join("us.workspacex.desktop")
            .join("models");
        let dot_aidt = fake_home.join(".aidt").join("models");
        std::fs::create_dir_all(&primary).unwrap();
        std::fs::create_dir_all(&tauri_local).unwrap();
        std::fs::create_dir_all(&desktop_id).unwrap();
        std::fs::create_dir_all(&dot_aidt).unwrap();

        let discovered = legacy_models_search_dirs_for_env(
            &primary,
            false,
            Some(&fake_home),
            None,
            None,
            false,
        );
        assert_eq!(discovered, vec![tauri_local, desktop_id, dot_aidt]);

        let _ = std::fs::remove_dir_all(&sandbox);
    }
}
