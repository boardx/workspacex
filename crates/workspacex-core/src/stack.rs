use std::io;
use std::path::{Path, PathBuf};

use crate::supervisor::{ManagedProcess, ProcessSpec};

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

/// Optional orchestrator that spawns the local WorkspaceX service stack (`local-runtime up`)
/// under Rust `ManagedProcess` supervision so it tears down cleanly with the desktop shell.
pub struct LocalStackOrchestrator {
    process: ManagedProcess,
}

impl LocalStackOrchestrator {
    pub fn start(runtime_root: PathBuf, web_mode: &str) -> io::Result<Self> {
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
        };
        let process = ManagedProcess::spawn(&spec)?;
        Ok(Self { process })
    }

    pub fn pid(&self) -> Option<u32> {
        self.process.id()
    }

    pub async fn stop(mut self) -> io::Result<()> {
        self.process.stop().await
    }
}
