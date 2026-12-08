use crate::{POLL, STOPPING};
use std::{
    io, mem,
    os::unix::process::{CommandExt, ExitStatusExt},
    process::Command,
    sync::atomic::Ordering,
    thread,
    time::{Duration, Instant},
};

extern "C" fn stop(_: libc::c_int) {
    STOPPING.store(true, Ordering::Relaxed);
}

fn install_signal_handler() -> io::Result<()> {
    // The child exec resets this caught signal to its default disposition.
    unsafe {
        let mut action: libc::sigaction = mem::zeroed();
        action.sa_sigaction = stop as *const () as usize;
        libc::sigemptyset(&mut action.sa_mask);
        if libc::sigaction(libc::SIGTERM, &action, std::ptr::null_mut()) == -1 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

fn exited(pid: libc::pid_t) -> io::Result<bool> {
    loop {
        // Keep the leader unreaped until the last group signal so its PID cannot be recycled.
        let mut info: libc::siginfo_t = unsafe { mem::zeroed() };
        let status = unsafe {
            libc::waitid(
                libc::P_PID,
                pid as libc::id_t,
                &mut info,
                libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
            )
        };
        if status == 0 {
            return Ok(unsafe { info.si_pid() } != 0);
        }
        let error = io::Error::last_os_error();
        if error.kind() != io::ErrorKind::Interrupted {
            return Err(error);
        }
    }
}

fn signal_group(pid: libc::pid_t, signal: libc::c_int) {
    // This is the process group created by our child and we still hold its unreaped leader.
    unsafe { libc::kill(-pid, signal) };
}

pub fn supervise(mut command: Command) -> io::Result<i32> {
    install_signal_handler()?;
    let mut child = command.process_group(0).spawn()?;
    let pid = child.id() as libc::pid_t;
    let result = (|| {
        while !exited(pid)? && !STOPPING.load(Ordering::Relaxed) {
            thread::sleep(POLL);
        }
        signal_group(pid, libc::SIGTERM);
        let deadline = Instant::now() + Duration::from_secs(4);
        while !exited(pid)? && Instant::now() < deadline {
            thread::sleep(POLL);
        }
        // Let descendants finish graceful shutdown even if their leader already exited.
        thread::sleep(Duration::from_millis(100));
        Ok::<(), io::Error>(())
    })();
    signal_group(pid, libc::SIGKILL);
    let status = child.wait()?;
    result?;
    Ok(status
        .code()
        .unwrap_or_else(|| 128 + status.signal().unwrap_or(0)))
}
