use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreStatus {
    pub ok: bool,
    pub engine: String,
    pub version: String,
    pub gateway_url: String,
    pub api_upstream: String,
    pub api_reachable: bool,
    pub web_reachable: bool,
    pub boot_stage: String,
    pub web_mode: String,
    pub supports_desktop: bool,
    pub supports_browser: bool,
    pub supports_websocket_proxy: bool,
    pub update_manifest_url: String,
    pub uptime_secs: u64,
}
