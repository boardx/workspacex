use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::supervisor::{
    wait_until_http_ready, ManagedProcess, ProcessSpec, RestartPolicy,
};

/// Resolves the Node executable for launching local-runtime (prefers bundled `resources/bin/node`).
pub fn resolve_node_bin(runtime_root: &Path) -> String {
    if let Ok(explicit) = std::env::var("WORKSPACEX_NODE_BIN") {
        if !explicit.trim().is_empty() {
            return explicit;
        }
    }
    let bin_name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };
    let candidate = runtime_root.join("apps").join("desktop").join("bin").join(bin_name);
    if candidate.exists() {
        return candidate.to_string_lossy().to_string();
    }
    bin_name.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StackStatus {
    pub name: String,
    pub pid: Option<u32>,
    pub running: bool,
    pub restart_count: u32,
    pub last_exit_code: Option<i32>,
    pub health_url: Option<String>,
}

/// Optional orchestrator that spawns the local WorkspaceX service stack (`local-runtime up`)
/// under Rust `ManagedProcess` supervision so it tears down cleanly with the desktop shell.
pub struct LocalStackOrchestrator {
    process: ManagedProcess,
    health_url: Option<String>,
}

impl LocalStackOrchestrator {
    pub fn start(runtime_root: PathBuf, web_mode: &str) -> io::Result<Self> {
        Self::start_with_options(runtime_root, web_mode, RestartPolicy::default(), None)
    }

    pub fn start_with_options(
        runtime_root: PathBuf,
        web_mode: &str,
        restart_policy: RestartPolicy,
        health_url: Option<String>,
    ) -> io::Result<Self> {
        let node = resolve_node_bin(&runtime_root);
        let tsx_cli = runtime_root
            .join("node_modules")
            .join("tsx")
            .join("dist")
            .join("cli.mjs");
        let local_runtime_cli = runtime_root
            .join("packages")
            .join("local-runtime")
            .join("src")
            .join("cli.ts");

        let spec = ProcessSpec {
            name: "workspacex-local-stack".to_string(),
            program: node,
            args: vec![
                tsx_cli.to_string_lossy().to_string(),
                local_runtime_cli.to_string_lossy().to_string(),
                "up".to_string(),
                "--web".to_string(),
                web_mode.to_string(),
            ],
            cwd: Some(runtime_root),
            env: Vec::new(),
            clear_inherited_env: false,
        };
        let process = ManagedProcess::spawn_with_policy(&spec, restart_policy)?;
        Ok(Self {
            process,
            health_url,
        })
    }

    /// Creates a `LocalStackOrchestrator` from an explicit `ProcessSpec` (useful for custom
    /// commands and integration testing).
    pub fn from_spec(
        spec: &ProcessSpec,
        restart_policy: RestartPolicy,
        health_url: Option<String>,
    ) -> io::Result<Self> {
        let process = ManagedProcess::spawn_with_policy(spec, restart_policy)?;
        Ok(Self {
            process,
            health_url,
        })
    }

    pub fn pid(&self) -> Option<u32> {
        self.process.id()
    }

    pub fn status(&mut self) -> StackStatus {
        let ps = self.process.status();
        StackStatus {
            name: ps.name,
            pid: ps.pid,
            running: ps.running,
            restart_count: ps.restart_count,
            last_exit_code: ps.last_exit_code,
            health_url: self.health_url.clone(),
        }
    }

    pub async fn wait_ready(
        &self,
        timeout: Duration,
        poll_interval: Duration,
    ) -> io::Result<()> {
        if let Some(ref url) = self.health_url {
            wait_until_http_ready(url, timeout, poll_interval).await?;
        }
        Ok(())
    }

    pub async fn ensure_running(&mut self) -> io::Result<bool> {
        self.process.ensure_running().await
    }

    pub async fn stop(mut self) -> io::Result<()> {
        self.process.stop().await
    }

    pub async fn stop_with_timeout(mut self, timeout: Duration) -> io::Result<()> {
        self.process.stop_with_timeout(timeout).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stack_orchestrator_reports_status_and_stops_cleanly() {
        let spec = if cfg!(target_os = "windows") {
            ProcessSpec {
                name: "test-local-stack".to_string(),
                program: "cmd".to_string(),
                args: vec!["/C".into(), "ping -n 30 127.0.0.1 >NUL".into()],
                cwd: None,
                env: vec![],
                clear_inherited_env: false,
            }
        } else {
            ProcessSpec {
                name: "test-local-stack".to_string(),
                program: "sh".to_string(),
                args: vec!["-c".into(), "exec sleep 30".into()],
                cwd: None,
                env: vec![],
                clear_inherited_env: false,
            }
        };

        let mut stack = LocalStackOrchestrator::from_spec(
            &spec,
            RestartPolicy::disabled(),
            None,
        )
        .expect("start stack");

        let status = stack.status();
        assert_eq!(status.name, "test-local-stack");
        assert!(status.running);
        assert!(status.pid.is_some());
        assert_eq!(status.restart_count, 0);
        assert_eq!(status.last_exit_code, None);
        assert_eq!(status.health_url, None);

        stack
            .wait_ready(Duration::from_millis(50), Duration::from_millis(10))
            .await
            .expect("no health_url means immediately ready");

        stack
            .stop_with_timeout(Duration::from_secs(2))
            .await
            .expect("stack stop should succeed");
    }
}
