pub mod config;
pub mod gateway;
pub mod health;
pub mod ports;
pub mod supervisor;

pub use config::CoreConfig;
pub use gateway::{start_gateway, GatewayHandle};
pub use health::CoreStatus;
pub use ports::allocate_loopback_port;
pub use supervisor::{ManagedProcess, ProcessSpec};
