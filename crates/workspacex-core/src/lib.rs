pub mod config;
pub mod gateway;
pub mod health;
pub mod knowledge_store;
pub mod memory_manager;
pub mod ports;
pub mod runtime_v2;
pub mod stack;
pub mod supervisor;
pub mod updater;
pub mod ws_proxy;

pub use config::CoreConfig;
pub use gateway::{start_gateway, GatewayHandle};
pub use health::CoreStatus;
pub use ports::allocate_loopback_port;
pub use stack::LocalStackOrchestrator;
pub use supervisor::{ManagedProcess, ProcessSpec};
pub use updater::{check_for_update, is_newer_version, UpdateCheckResult};
