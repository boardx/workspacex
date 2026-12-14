pub mod canvas_templates;
pub mod config;
pub mod gateway;
pub mod health;
pub mod knowledge_store;
pub mod local_mcp;
pub mod memory_manager;
pub mod native_adapters;
pub mod ports;
pub mod runtime_v2;
pub mod shadow_router;
pub mod stack;
pub mod supervisor;
pub mod updater;
pub mod ws_proxy;

pub use canvas_templates::{
    CanvasTemplateListing, CanvasTemplateReadPort, CanvasTemplateRecord, OrgMembership, OrgRole,
    PrincipalSession, SectionDef, SqliteCanvasTemplateStore, TemplateFilter, TemplateStatus,
    TemplateVisibility,
};
pub use config::CoreConfig;
pub use gateway::{start_gateway, start_gateway_with_template_store, GatewayHandle};
pub use health::CoreStatus;
pub use ports::allocate_loopback_port;
pub use stack::{LocalStackOrchestrator, StackStatus};
pub use supervisor::{
    wait_until_http_ready, ManagedProcess, ProcessSpec, ProcessStatus, RestartPolicy,
    DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT,
};
pub use updater::{check_for_update, is_newer_version, UpdateCheckResult};
