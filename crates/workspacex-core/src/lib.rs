pub mod canvas_templates;
pub mod config;
pub mod copilot_stream;
pub mod gateway;
pub mod health;
pub mod knowledge_store;
pub mod local_api;
pub mod local_api_modules;
pub mod local_kg_engine;
pub mod local_kg_governor;
pub mod local_mcp;
pub mod local_personal_project_brief;
pub mod local_project_brain;
pub mod memory_manager;
pub mod model_archive_guard;
pub mod model_downloader;
pub mod models;
pub mod native_adapters;
pub mod policy;
pub mod ports;
pub mod recovery_splash;
pub mod runtime_v2;
pub mod shadow_router;
pub mod stack;
pub mod supervisor;
pub mod updater;
pub mod voice;
pub mod ws_proxy;

pub use canvas_templates::{
    CanvasTemplateListing, CanvasTemplateReadPort, CanvasTemplateRecord, OrgMembership, OrgRole,
    PrincipalSession, SectionDef, SqliteCanvasTemplateStore, TemplateFilter, TemplateStatus,
    TemplateVisibility,
};
pub use config::{is_strict_offline_env, CoreConfig};
pub use gateway::{
    ensure_ollama_installed_and_running_silent, ensure_ollama_running_silent, start_gateway,
    start_gateway_with_template_store, GatewayHandle,
};
pub use health::CoreStatus;
pub use ports::allocate_loopback_port;
pub use stack::{LocalStackOrchestrator, StackStatus};
pub use supervisor::{
    wait_until_http_ready, ManagedProcess, ProcessSpec, ProcessStatus, RestartPolicy,
    DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT,
};
pub use updater::{
    active_web_dist_dir, check_and_apply_web_hotfix, check_for_update, current_arch_key,
    current_platform_key, is_newer_version, select_platform_asset, sha256_hex,
    DownloadUpdateRequest, InstallUpdateRequest, InstallUpdateResult, ReleaseManifest,
    UpdateCheckResult, UpdateDownloadState, UpdateDownloadStatus, UpdateManager, WebBundleAsset,
    WebHotfixApplyResult, WebHotfixStatus,
};
