use std::{
    env, io,
    process::{self, Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};

#[cfg(unix)]
mod unix;
#[cfg(unix)]
use unix as platform;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
mod windows_scheduling;
#[cfg(windows)]
use windows as platform;

static STOPPING: AtomicBool = AtomicBool::new(false);
const POLL: Duration = Duration::from_millis(25);

fn run() -> io::Result<i32> {
    let mut args = env::args_os().skip(1);
    #[cfg(windows)]
    let (child_mode, below_normal) = match args.next().as_deref().and_then(|s| s.to_str()) {
        Some("--") => (false, false),
        Some("--child") => (true, false),
        Some("--below-normal") if args.next().as_deref().and_then(|s| s.to_str()) == Some("--") => {
            (false, true)
        }
        _ => return Err(io::Error::new(io::ErrorKind::InvalidInput, "expected --")),
    };
    #[cfg(unix)]
    if args.next().as_deref().and_then(|s| s.to_str()) != Some("--") {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "expected --"));
    }
    let executable = args.next().ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidInput, "expected a service executable")
    })?;
    let mut command = Command::new(executable);
    command.args(args).stdin(Stdio::null());
    #[cfg(windows)]
    if child_mode {
        return windows::run_child(command);
    }

    // The desktop holds the write end. A crash or kill closes it at the OS boundary.
    thread::Builder::new()
        .name("desktop-lease".into())
        .spawn(|| {
            let _ = io::copy(&mut io::stdin().lock(), &mut io::sink());
            STOPPING.store(true, Ordering::Relaxed);
        })?;
    #[cfg(windows)]
    return platform::supervise(command, below_normal);
    #[cfg(unix)]
    platform::supervise(command)
}

fn main() {
    match run() {
        Ok(code) => process::exit(code),
        Err(error) => {
            eprintln!("WorkspaceX supervisor: {error}");
            process::exit(1);
        }
    }
}
