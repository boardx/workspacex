//! Desktop Sidecar Watchdog, Orphan PID Registry Reaper & Unix Signal Teardown (`R01-01..04`).
//!
//! Ensures:
//! 1. Detached `aidt-engine` and `node server.js` (`web-standalone`) sidecars are tracked in
//!    `<wsx_data_dir>/sidecars.json` and safely reaped on startup if a previous desktop session
//!    crashed or was killed (`SIGKILL`), verifying process command names before sending signals.
//! 2. A background 3-second Tokio watchdog calls `ManagedProcess::ensure_running()` so sidecars
//!    auto-heal immediately if they crash, preventing persistent `502 UPSTREAM_UNAVAILABLE`.
//! 3. Unix `SIGTERM` / `SIGINT` signals cleanly invoke `AppHandle::exit(0)` so Tauri's Cocoa
//!    loop runs `RunEvent::Exit` and tears down all child process groups cleanly.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::Manager;

use crate::AppCoreState;

const SIDECAR_REGISTRY_FILE: &str = "sidecars.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct SidecarRegistry {
    pub parent_pid: u32,
    pub web_pid: Option<u32>,
    pub aidt_pid: Option<u32>,
}

fn registry_path(data_dir: &Path) -> PathBuf {
    data_dir.join(SIDECAR_REGISTRY_FILE)
}

pub(crate) fn write_sidecar_registry(data_dir: &Path, web_pid: Option<u32>, aidt_pid: Option<u32>) {
    let _ = std::fs::create_dir_all(data_dir);
    let rec = SidecarRegistry {
        parent_pid: std::process::id(),
        web_pid,
        aidt_pid,
    };
    if let Ok(raw) = serde_json::to_string_pretty(&rec) {
        let _ = std::fs::write(registry_path(data_dir), raw);
    }
}

pub(crate) fn clear_sidecar_registry(data_dir: &Path) {
    let _ = std::fs::remove_file(registry_path(data_dir));
}

#[cfg(unix)]
fn pid_matches_expected_sidecar(pid: u32, expected_substr: &str) -> bool {
    let Ok(out) = std::process::Command::new("ps")
        .args(["-p", &pid.to_string(), "-o", "comm="])
        .output()
    else {
        return false;
    };
    if !out.status.success() {
        return false;
    }
    let comm = String::from_utf8_lossy(&out.stdout).to_ascii_lowercase();
    comm.contains(expected_substr)
        || (expected_substr == "node" && comm.contains("next-server"))
}

#[cfg(unix)]
fn pid_cwd_is_wsx_web_standalone(pid: u32) -> bool {
    let Ok(out) = std::process::Command::new("lsof")
        .args(["-a", "-p", &pid.to_string(), "-d", "cwd", "-Fn"])
        .output()
    else {
        return false;
    };
    if !out.status.success() {
        return false;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines().any(|line| {
        line.starts_with('n')
            && line.contains("WorkspaceX.app/")
            && line.contains("/web-standalone/")
    })
}

#[cfg(unix)]
fn kill_sidecar_group(pid: u32) {
    extern "C" {
        fn kill(pid: i32, sig: i32) -> i32;
    }
    let Ok(pid_i32) = i32::try_from(pid) else {
        return;
    };
    if pid_i32 <= 1 {
        return;
    }
    unsafe {
        if kill(-pid_i32, 15) != 0 {
            let _ = kill(pid_i32, 15);
        }
    }
    std::thread::sleep(Duration::from_millis(120));
    unsafe {
        let _ = kill(-pid_i32, 9);
        let _ = kill(pid_i32, 9);
    }
}

/// Reaps any stale `web-standalone` (`node`) or `aidt-engine` processes recorded by a prior
/// ungracefully terminated WorkspaceX instance, plus any `PPID == 1` (`launchd`-adopted) orphan
/// `WorkspaceX.app` sidecars left behind by crashes or older app versions (`<= v0.3.29`).
pub(crate) fn reap_stale_registered_sidecars(data_dir: &Path, isolated_mode: bool) {
    let my_pid = std::process::id();
    let path = registry_path(data_dir);
    if let Ok(raw) = std::fs::read_to_string(&path) {
        if let Ok(reg) = serde_json::from_str::<SidecarRegistry>(&raw) {
            if reg.parent_pid != my_pid {
                #[cfg(unix)]
                {
                    if let Some(wpid) = reg.web_pid {
                        if pid_matches_expected_sidecar(wpid, "node") {
                            eprintln!("[tauri-watchdog] reaping stale registered web-standalone pid={wpid}");
                            kill_sidecar_group(wpid);
                        }
                    }
                    if let Some(apid) = reg.aidt_pid {
                        if pid_matches_expected_sidecar(apid, "aidt-engine") {
                            eprintln!("[tauri-watchdog] reaping stale registered aidt-engine pid={apid}");
                            kill_sidecar_group(apid);
                        }
                    }
                }
            }
        }
        let _ = std::fs::remove_file(path);
    }

    #[cfg(unix)]
    if !isolated_mode {
        if let Ok(out) = std::process::Command::new("ps")
            .args(["-axo", "pid=,ppid=,command="])
            .output()
        {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                for line in text.lines() {
                    let mut parts = line.split_whitespace();
                    let Some(pid_s) = parts.next() else { continue };
                    let Some(ppid_s) = parts.next() else { continue };
                    let Ok(pid) = pid_s.parse::<u32>() else { continue };
                    let Ok(ppid) = ppid_s.parse::<u32>() else { continue };
                    if pid == my_pid || ppid != 1 {
                        continue;
                    }
                    let cmd_rest = parts.collect::<Vec<_>>().join(" ");
                    let is_wsx_bundle = cmd_rest.contains("WorkspaceX.app/");
                    let is_sidecar =
                        cmd_rest.contains("aidt-engine") || cmd_rest.contains("web-standalone/node");
                    let is_orphan_next_server = cmd_rest.starts_with("next-server")
                        && pid_cwd_is_wsx_web_standalone(pid);
                    if (is_wsx_bundle && is_sidecar) || is_orphan_next_server {
                        eprintln!("[tauri-watchdog] reaping PPID=1 orphan sidecar pid={pid} ({cmd_rest})");
                        kill_sidecar_group(pid);
                    }
                }
            }
        }
    }
}

/// Spawns the 3-second sidecar auto-heal loop and Unix `SIGTERM`/`SIGINT` clean-exit listener.
pub(crate) fn start_watchdog_and_signal_handlers(
    rt: &tokio::runtime::Runtime,
    app_handle: tauri::AppHandle,
    data_dir: PathBuf,
    shutting_down: Arc<AtomicBool>,
) {
    let watchdog_handle = app_handle.clone();
    let watchdog_shutdown = Arc::clone(&shutting_down);
    let watchdog_data_dir = data_dir.clone();

    rt.spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3));
        interval.tick().await; // initial immediate tick
        loop {
            interval.tick().await;
            if watchdog_shutdown.load(Ordering::SeqCst) {
                break;
            }
            let state = watchdog_handle.state::<AppCoreState>();
            let mut registry_dirty = false;

            // Check & heal web-standalone (`node server.js`)
            let web_restart = {
                let mut guard = state.web_process.lock().ok();
                if let Some(Some(ref mut proc)) = guard.as_deref_mut() {
                    let st = proc.status();
                    if !st.running {
                        Some(proc.name.clone())
                    } else {
                        None
                    }
                } else {
                    None
                }
            };
            if web_restart.is_some() && !watchdog_shutdown.load(Ordering::SeqCst) {
                // Take process briefly so we don't hold std::sync::Mutex across async backoff sleep
                let taken = state.web_process.lock().ok().and_then(|mut g| g.take());
                if let Some(mut proc) = taken {
                    match proc.ensure_running().await {
                        Ok(true) => {
                            eprintln!(
                                "[tauri-watchdog] restarted web-standalone (pid={:?})",
                                proc.id()
                            );
                            registry_dirty = true;
                        }
                        Ok(false) => {}
                        Err(err) => {
                            eprintln!("[tauri-watchdog] web-standalone restart failed: {err}");
                        }
                    }
                    if !watchdog_shutdown.load(Ordering::SeqCst) {
                        if let Ok(mut g) = state.web_process.lock() {
                            *g = Some(proc);
                        }
                    } else {
                        let _ = proc.stop().await;
                    }
                }
            }

            // Check & heal aidt-engine
            let aidt_restart = {
                let mut guard = state.aidt_process.lock().ok();
                if let Some(Some(ref mut proc)) = guard.as_deref_mut() {
                    let st = proc.status();
                    if !st.running {
                        Some(proc.name.clone())
                    } else {
                        None
                    }
                } else {
                    None
                }
            };
            if aidt_restart.is_some() && !watchdog_shutdown.load(Ordering::SeqCst) {
                let taken = state.aidt_process.lock().ok().and_then(|mut g| g.take());
                if let Some(mut proc) = taken {
                    match proc.ensure_running().await {
                        Ok(true) => {
                            eprintln!(
                                "[tauri-watchdog] restarted aidt-engine (pid={:?})",
                                proc.id()
                            );
                            registry_dirty = true;
                        }
                        Ok(false) => {}
                        Err(err) => {
                            eprintln!("[tauri-watchdog] aidt-engine restart failed: {err}");
                        }
                    }
                    if !watchdog_shutdown.load(Ordering::SeqCst) {
                        if let Ok(mut g) = state.aidt_process.lock() {
                            *g = Some(proc);
                        }
                    } else {
                        let _ = proc.stop().await;
                    }
                }
            }

            if registry_dirty && !watchdog_shutdown.load(Ordering::SeqCst) {
                let wpid = state
                    .web_process
                    .lock()
                    .ok()
                    .and_then(|g| g.as_ref().and_then(|p| p.id()));
                let apid = state
                    .aidt_process
                    .lock()
                    .ok()
                    .and_then(|g| g.as_ref().and_then(|p| p.id()));
                write_sidecar_registry(&watchdog_data_dir, wpid, apid);
            }
        }
    });

    #[cfg(unix)]
    {
        let sig_handle = app_handle;
        let sig_shutdown = shutting_down;
        rt.spawn(async move {
            use tokio::signal::unix::{signal, SignalKind};
            let mut sigterm = match signal(SignalKind::terminate()) {
                Ok(s) => s,
                Err(_) => return,
            };
            let mut sigint = match signal(SignalKind::interrupt()) {
                Ok(s) => s,
                Err(_) => return,
            };
            tokio::select! {
                _ = sigterm.recv() => {
                    eprintln!("[tauri-watchdog] received SIGTERM, shutting down sidecars cleanly");
                }
                _ = sigint.recv() => {
                    eprintln!("[tauri-watchdog] received SIGINT, shutting down sidecars cleanly");
                }
            }
            sig_shutdown.store(true, Ordering::SeqCst);
            sig_handle.exit(0);
        });
    }
}
