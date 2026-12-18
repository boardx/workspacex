use std::io;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::process::{Child, Command};

/// Default timeout for graceful shutdown before escalating to a forced kill.
pub const DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(5);

#[cfg(unix)]
const SIGTERM: i32 = 15;
#[cfg(unix)]
const SIGKILL: i32 = 9;

#[cfg(unix)]
extern "C" {
    fn kill(pid: i32, sig: i32) -> i32;
}

#[cfg(unix)]
fn send_unix_signal(pid: u32, sig: i32) -> bool {
    let pid_i32 = match i32::try_from(pid) {
        Ok(p) if p > 0 => p,
        _ => return false,
    };
    // Signal the child's process group first (spawned with process_group(0)) so
    // any grandchildren also terminate cleanly; fall back to direct PID if needed.
    let pg_res = unsafe { kill(-pid_i32, sig) };
    if pg_res == 0 {
        return true;
    }
    let direct_res = unsafe { kill(pid_i32, sig) };
    direct_res == 0
}

#[derive(Debug, Clone, Default)]
pub struct ProcessSpec {
    pub name: String,
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub env: Vec<(String, String)>,
    /// When `true`, clears all inherited parent environment variables via `Command::env_clear()`
    /// before injecting only a minimal allowlist (`PATH`, `LANG`) plus `self.env`.
    pub clear_inherited_env: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RestartPolicy {
    pub max_restarts: u32,
    pub initial_backoff: Duration,
    pub max_backoff: Duration,
}

impl Default for RestartPolicy {
    fn default() -> Self {
        Self {
            max_restarts: 3,
            initial_backoff: Duration::from_millis(250),
            max_backoff: Duration::from_secs(5),
        }
    }
}

impl RestartPolicy {
    pub fn disabled() -> Self {
        Self {
            max_restarts: 0,
            initial_backoff: Duration::ZERO,
            max_backoff: Duration::ZERO,
        }
    }

    /// Long-lived sidecar policy for embedded desktop services (`web-standalone`, `aidt-engine`).
    /// Combined with `ManagedProcess`'s 60s stable-uptime counter reset, sidecars survive days/weeks
    /// of macOS/Windows sleep-wake cycles without permanently exhausting restarts.
    pub fn resilient_daemon() -> Self {
        Self {
            max_restarts: 50,
            initial_backoff: Duration::from_millis(300),
            max_backoff: Duration::from_secs(5),
        }
    }

    pub fn backoff_for_attempt(&self, attempt: u32) -> Duration {
        if self.initial_backoff.is_zero() || self.max_backoff.is_zero() {
            return Duration::ZERO;
        }
        let shift = attempt.min(16);
        let multiplier = 1u32 << shift;
        self.initial_backoff
            .saturating_mul(multiplier)
            .min(self.max_backoff)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProcessStatus {
    pub name: String,
    pub pid: Option<u32>,
    pub running: bool,
    pub restart_count: u32,
    pub last_exit_code: Option<i32>,
}

fn spawn_child(spec: &ProcessSpec) -> io::Result<Child> {
    let mut cmd = Command::new(&spec.program);
    cmd.args(&spec.args)
        .stdin(Stdio::null())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .kill_on_drop(true);
    #[cfg(unix)]
    {
        cmd.process_group(0);
    }
    #[cfg(windows)]
    {
        // CREATE_NO_WINDOW prevents console-subsystem sidecars (aidt-engine.exe / node.exe)
        // from flashing black CMD windows on Windows desktop launches.
        cmd.creation_flags(0x0800_0000);
    }
    if let Some(cwd) = &spec.cwd {
        cmd.current_dir(cwd);
    }
    if spec.clear_inherited_env {
        cmd.env_clear();
        #[cfg(windows)]
        {
            cmd.env("PATH", r"C:\Windows\System32;C:\Windows");
            if let Ok(sys_root) = std::env::var("SystemRoot") {
                if !sys_root.trim().is_empty() {
                    cmd.env("SystemRoot", sys_root);
                }
            }
        }
        #[cfg(not(windows))]
        {
            cmd.env("PATH", "/usr/bin:/bin");
        }
        let lang = std::env::var("LANG")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| "en_US.UTF-8".to_string());
        cmd.env("LANG", lang);
    } else {
        #[cfg(target_os = "macos")]
        {
            // macOS GUI apps launched from Finder/Dock inherit minimal PATH (/usr/bin:/bin:/usr/sbin:/sbin).
            // Enrich with Homebrew paths so sidecars can invoke local ollama / pdftotext / tesseract.
            let base_path = std::env::var("PATH").unwrap_or_else(|_| "/usr/bin:/bin:/usr/sbin:/sbin".to_string());
            let mut extras = Vec::new();
            for candidate in ["/opt/homebrew/bin", "/usr/local/bin"] {
                if !base_path.split(':').any(|seg| seg == candidate) {
                    extras.push(candidate);
                }
            }
            if !extras.is_empty() {
                cmd.env("PATH", format!("{base_path}:{}", extras.join(":")));
            }
        }
    }
    for (k, v) in &spec.env {
        cmd.env(k, v);
    }
    cmd.spawn()
}

pub struct ManagedProcess {
    pub name: String,
    spec: ProcessSpec,
    child: Child,
    restart_policy: RestartPolicy,
    restart_count: u32,
    last_exit_code: Option<i32>,
    last_spawned_at: Instant,
    exited: bool,
}

impl ManagedProcess {
    pub fn spawn(spec: &ProcessSpec) -> io::Result<Self> {
        Self::spawn_with_policy(spec, RestartPolicy::default())
    }

    pub fn spawn_with_policy(
        spec: &ProcessSpec,
        restart_policy: RestartPolicy,
    ) -> io::Result<Self> {
        let child = spawn_child(spec)?;
        Ok(Self {
            name: spec.name.clone(),
            spec: spec.clone(),
            child,
            restart_policy,
            restart_count: 0,
            last_exit_code: None,
            last_spawned_at: Instant::now(),
            exited: false,
        })
    }

    pub fn id(&self) -> Option<u32> {
        if self.exited {
            None
        } else {
            self.child.id()
        }
    }

    pub fn restart_policy(&self) -> &RestartPolicy {
        &self.restart_policy
    }

    pub fn set_restart_policy(&mut self, policy: RestartPolicy) {
        self.restart_policy = policy;
    }

    pub fn status(&mut self) -> ProcessStatus {
        if !self.exited {
            if let Ok(Some(exit_status)) = self.child.try_wait() {
                self.exited = true;
                self.last_exit_code = exit_status.code();
            }
        }
        let pid = self.id();
        ProcessStatus {
            name: self.name.clone(),
            pid,
            running: !self.exited && pid.is_some(),
            restart_count: self.restart_count,
            last_exit_code: self.last_exit_code,
        }
    }

    pub async fn wait(&mut self) -> io::Result<std::process::ExitStatus> {
        let status = self.child.wait().await?;
        self.exited = true;
        self.last_exit_code = status.code();
        Ok(status)
    }

    /// Ensures the managed process is still running. If it has exited, restarts it
    /// according to `RestartPolicy` (bounded by `max_restarts` with exponential backoff).
    /// Returns `Ok(true)` if a restart occurred, `Ok(false)` if already running, or an
    /// error if `max_restarts` has been exceeded or respawning failed.
    pub async fn ensure_running(&mut self) -> io::Result<bool> {
        if !self.exited {
            match self.child.try_wait()? {
                None => return Ok(false),
                Some(status) => {
                    self.exited = true;
                    self.last_exit_code = status.code();
                    // Reset consecutive restart counter if the daemon ran stably for >= 60s.
                    if self.last_spawned_at.elapsed() >= Duration::from_secs(60) {
                        self.restart_count = 0;
                    }
                }
            }
        }

        if self.restart_count >= self.restart_policy.max_restarts {
            return Err(io::Error::new(
                io::ErrorKind::Other,
                format!(
                    "process '{}' exceeded max_restarts ({})",
                    self.name, self.restart_policy.max_restarts
                ),
            ));
        }

        let backoff = self.restart_policy.backoff_for_attempt(self.restart_count);
        if !backoff.is_zero() {
            tokio::time::sleep(backoff).await;
        }

        self.child = spawn_child(&self.spec)?;
        self.restart_count += 1;
        self.last_spawned_at = Instant::now();
        self.exited = false;
        Ok(true)
    }

    pub async fn stop(&mut self) -> io::Result<()> {
        self.stop_with_timeout(DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT)
            .await
    }

    /// Gracefully stops the process (`SIGTERM` on Unix / terminate on Windows), waiting up to
    /// `timeout` before escalating to a forced kill (`SIGKILL` / `start_kill`) so zero orphans remain.
    pub async fn stop_with_timeout(&mut self, timeout: Duration) -> io::Result<()> {
        if self.exited {
            return Ok(());
        }
        if let Ok(Some(status)) = self.child.try_wait() {
            self.exited = true;
            self.last_exit_code = status.code();
            return Ok(());
        }

        let pid = self.child.id();

        #[cfg(unix)]
        if let Some(pid) = pid {
            let _ = send_unix_signal(pid, SIGTERM);
        }
        #[cfg(not(unix))]
        {
            let _ = self.child.start_kill();
        }

        match tokio::time::timeout(timeout, self.child.wait()).await {
            Ok(Ok(status)) => {
                self.exited = true;
                self.last_exit_code = status.code();
                Ok(())
            }
            Ok(Err(err)) => {
                self.exited = true;
                Err(err)
            }
            Err(_elapsed) => {
                #[cfg(unix)]
                if let Some(pid) = pid {
                    let _ = send_unix_signal(pid, SIGKILL);
                }
                let _ = self.child.start_kill();
                match self.child.wait().await {
                    Ok(status) => {
                        self.exited = true;
                        self.last_exit_code = status.code();
                        Ok(())
                    }
                    Err(err) => {
                        self.exited = true;
                        Err(err)
                    }
                }
            }
        }
    }
}

impl Drop for ManagedProcess {
    fn drop(&mut self) {
        if self.exited {
            return;
        }
        // Only signal if the child has not yet been reaped so PID reuse is impossible.
        if let Ok(None) = self.child.try_wait() {
            #[cfg(unix)]
            if let Some(pid) = self.child.id() {
                let _ = send_unix_signal(pid, SIGKILL);
            }
            let _ = self.child.start_kill();
        }
    }
}

/// Polls an HTTP endpoint until it responds with a 2xx status or `timeout` elapses.
pub async fn wait_until_http_ready(
    url: &str,
    timeout: Duration,
    poll_interval: Duration,
) -> io::Result<()> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|e| io::Error::new(io::ErrorKind::Other, format!("http client init failed: {e}")))?;

    let deadline = Instant::now() + timeout;
    let effective_interval = if poll_interval.is_zero() {
        Duration::from_millis(50)
    } else {
        poll_interval
    };
    loop {
        let last_err = match client.get(url).send().await {
            Ok(resp) if resp.status().is_success() => return Ok(()),
            Ok(resp) => format!("HTTP {}", resp.status().as_u16()),
            Err(err) => err.to_string(),
        };

        let now = Instant::now();
        if now >= deadline {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                format!("timed out waiting for HTTP readiness at {url}: {last_err}"),
            ));
        }
        let remaining = deadline.saturating_duration_since(now);
        tokio::time::sleep(effective_interval.min(remaining)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::get, Router};
    use tokio::net::TcpListener;

    #[cfg(unix)]
    fn is_pid_alive(pid: u32) -> bool {
        let Ok(pid_i32) = i32::try_from(pid) else {
            return false;
        };
        // kill(pid, 0) returns 0 if process exists (and we can signal it).
        unsafe { kill(pid_i32, 0) == 0 }
    }

    #[tokio::test]
    async fn graceful_shutdown_terminates_child_cleanly_with_zero_orphans() {
        let spec = if cfg!(target_os = "windows") {
            ProcessSpec {
                name: "graceful-child".to_string(),
                program: "cmd".to_string(),
                args: vec!["/C".into(), "ping -n 30 127.0.0.1 >NUL".into()],
                cwd: None,
                env: vec![],
                clear_inherited_env: false,
            }
        } else {
            ProcessSpec {
                name: "graceful-child".to_string(),
                program: "sh".to_string(),
                args: vec!["-c".into(), "exec sleep 30".into()],
                cwd: None,
                env: vec![],
                clear_inherited_env: false,
            }
        };

        let mut proc = ManagedProcess::spawn(&spec).expect("spawn child");
        let pid = proc.id().expect("child must have a pid");

        let running_status = proc.status();
        assert_eq!(running_status.name, "graceful-child");
        assert_eq!(running_status.pid, Some(pid));
        assert!(running_status.running);
        assert_eq!(running_status.restart_count, 0);
        assert_eq!(running_status.last_exit_code, None);

        proc.stop_with_timeout(Duration::from_secs(2))
            .await
            .expect("graceful stop should succeed");

        let stopped_status = proc.status();
        assert!(!stopped_status.running);
        assert_eq!(stopped_status.pid, None);

        #[cfg(unix)]
        {
            assert!(
                !is_pid_alive(pid),
                "child pid {pid} should not remain alive after graceful stop"
            );
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn force_kill_fallback_terminates_child_ignoring_sigterm() {
        let spec = ProcessSpec {
            name: "stubborn-child".to_string(),
            program: "sh".to_string(),
            args: vec![
                "-c".into(),
                "trap '' TERM; while true; do sleep 1; done".into(),
            ],
            cwd: None,
            env: vec![],
            clear_inherited_env: false,
        };

        let mut proc = ManagedProcess::spawn(&spec).expect("spawn stubborn child");
        let pid = proc.id().expect("stubborn child must have a pid");
        // Give the shell a brief moment to install the SIGTERM trap.
        tokio::time::sleep(Duration::from_millis(120)).await;
        assert!(proc.status().running);

        let started = Instant::now();
        proc.stop_with_timeout(Duration::from_millis(250))
            .await
            .expect("force-kill fallback should succeed");
        let elapsed = started.elapsed();

        assert!(
            elapsed >= Duration::from_millis(200),
            "should have waited for graceful timeout before SIGKILL (elapsed={elapsed:?})"
        );
        assert!(
            elapsed < Duration::from_secs(3),
            "force-kill fallback should complete promptly (elapsed={elapsed:?})"
        );
        assert!(!proc.status().running);
        assert!(
            !is_pid_alive(pid),
            "stubborn pid {pid} should be dead after SIGKILL fallback"
        );
    }

    #[tokio::test]
    async fn status_and_bounded_restart_policy_track_lifecycle_accurately() {
        let spec = if cfg!(target_os = "windows") {
            ProcessSpec {
                name: "short-lived".to_string(),
                program: "cmd".to_string(),
                args: vec!["/C".into(), "exit 7".into()],
                cwd: None,
                env: vec![],
                clear_inherited_env: false,
            }
        } else {
            ProcessSpec {
                name: "short-lived".to_string(),
                program: "sh".to_string(),
                args: vec!["-c".into(), "exit 7".into()],
                cwd: None,
                env: vec![],
                clear_inherited_env: false,
            }
        };

        let policy = RestartPolicy {
            max_restarts: 2,
            initial_backoff: Duration::from_millis(10),
            max_backoff: Duration::from_millis(25),
        };
        assert_eq!(policy.backoff_for_attempt(0), Duration::from_millis(10));
        assert_eq!(policy.backoff_for_attempt(1), Duration::from_millis(20));
        assert_eq!(policy.backoff_for_attempt(2), Duration::from_millis(25));

        let mut proc = ManagedProcess::spawn_with_policy(&spec, policy).expect("spawn");
        let exit = proc.wait().await.expect("wait");
        assert_eq!(exit.code(), Some(7));

        let status = proc.status();
        assert!(!status.running);
        assert_eq!(status.pid, None);
        assert_eq!(status.restart_count, 0);
        assert_eq!(status.last_exit_code, Some(7));

        // Restart #1
        assert!(proc.ensure_running().await.expect("restart 1"));
        let _ = proc.wait().await.expect("wait 1");
        assert_eq!(proc.status().restart_count, 1);

        // Restart #2
        assert!(proc.ensure_running().await.expect("restart 2"));
        let _ = proc.wait().await.expect("wait 2");
        assert_eq!(proc.status().restart_count, 2);

        // Restart #3 should fail because max_restarts == 2
        let err = proc
            .ensure_running()
            .await
            .expect_err("should reject restart beyond max_restarts");
        assert!(err.to_string().contains("exceeded max_restarts"));
    }

    #[tokio::test]
    async fn wait_until_http_ready_succeeds_and_times_out_cleanly() {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("local_addr");
        let app = Router::new().route("/healthz", get(|| async { "ok" }));
        let server = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let ready_url = format!("http://{addr}/healthz");
        wait_until_http_ready(
            &ready_url,
            Duration::from_secs(2),
            Duration::from_millis(25),
        )
        .await
        .expect("healthz should become ready");

        server.abort();

        let missing_url = format!("http://{addr}/not-found");
        let err = wait_until_http_ready(
            &missing_url,
            Duration::from_millis(120),
            Duration::from_millis(30),
        )
        .await
        .expect_err("aborted server should time out");
        assert_eq!(err.kind(), io::ErrorKind::TimedOut);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn clear_inherited_env_strips_ollama_host_and_synthetic_secrets() {
        let prev_ollama = std::env::var("OLLAMA_HOST").ok();
        let prev_secret = std::env::var("WSX_TEST_SECRET").ok();
        std::env::set_var("OLLAMA_HOST", "http://127.0.0.1:11434");
        std::env::set_var("WSX_TEST_SECRET", "super-secret-token-value");

        let uniq = format!(
            "wsx-supervisor-env-clear-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let out_file = std::env::temp_dir().join(uniq);
        let out_path_str = out_file.to_string_lossy().to_string();

        let spec = ProcessSpec {
            name: "isolated-env-probe".to_string(),
            program: "/bin/sh".to_string(),
            args: vec![
                "-c".into(),
                format!("env > '{}'", out_path_str.replace('\'', "'\\''")),
            ],
            cwd: None,
            env: vec![("WSX_EXPLICIT_ALLOW".into(), "allowed-value".into())],
            clear_inherited_env: true,
        };

        let mut proc = ManagedProcess::spawn_with_policy(&spec, RestartPolicy::disabled())
            .expect("spawn isolated env probe");
        let status = proc.wait().await.expect("wait probe");

        // Restore parent env before assertions so cleanup always runs.
        match prev_ollama {
            Some(v) => std::env::set_var("OLLAMA_HOST", v),
            None => std::env::remove_var("OLLAMA_HOST"),
        }
        match prev_secret {
            Some(v) => std::env::set_var("WSX_TEST_SECRET", v),
            None => std::env::remove_var("WSX_TEST_SECRET"),
        }

        assert!(status.success(), "env probe exited with {status:?}");
        let dumped = std::fs::read_to_string(&out_file).expect("read dumped child env");
        let _ = std::fs::remove_file(&out_file);

        assert!(
            !dumped.contains("OLLAMA_HOST="),
            "OLLAMA_HOST must not leak into isolated child env: {dumped}"
        );
        assert!(
            !dumped.contains("WSX_TEST_SECRET="),
            "WSX_TEST_SECRET must not leak into isolated child env: {dumped}"
        );
        assert!(
            !dumped.contains("super-secret-token-value"),
            "secret value must not leak into isolated child env: {dumped}"
        );
        assert!(
            dumped.contains("PATH=/usr/bin:/bin"),
            "minimal PATH allowlist must be present: {dumped}"
        );
        assert!(
            dumped.contains("LANG="),
            "minimal LANG allowlist must be present: {dumped}"
        );
        assert!(
            dumped.contains("WSX_EXPLICIT_ALLOW=allowed-value"),
            "explicit spec.env entry must be present: {dumped}"
        );
    }
}
