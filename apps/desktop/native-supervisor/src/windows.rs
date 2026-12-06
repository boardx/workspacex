use crate::{windows_scheduling::InferenceScheduling, POLL, STOPPING};
use std::{
    env,
    io::{self, Read, Write},
    mem::{self, size_of},
    os::windows::{
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::CommandExt,
    },
    process::{Command, Stdio},
    ptr,
    sync::atomic::Ordering,
    thread,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows_sys::Win32::System::Threading::BELOW_NORMAL_PRIORITY_CLASS;

fn job() -> io::Result<OwnedHandle> {
    let handle = unsafe { CreateJobObjectW(ptr::null(), ptr::null()) };
    if handle.is_null() {
        return Err(io::Error::last_os_error());
    }
    let job = unsafe { OwnedHandle::from_raw_handle(handle) };
    let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { mem::zeroed() };
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    let result = unsafe {
        SetInformationJobObject(
            handle,
            JobObjectExtendedLimitInformation,
            ptr::from_ref(&limits).cast(),
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        )
    };
    if result == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(job)
}

pub fn run_child(mut command: Command) -> io::Result<i32> {
    let mut permission = [0];
    io::stdin().read_exact(&mut permission)?;
    if permission != [1] {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid job startup handshake",
        ));
    }
    Ok(command.status()?.code().unwrap_or(1))
}

pub fn supervise(command: Command, below_normal: bool) -> io::Result<i32> {
    let job = job()?;
    let handle = job.as_raw_handle();
    // The trampoline cannot start the service until it belongs to the job. In particular,
    // an early-exiting service cannot create descendants outside the job during startup.
    let mut trampoline = Command::new(env::current_exe()?);
    // Windows inherits below-normal priority when a descendant does not
    // request another class. Applying it at creation also covers new runners.
    if below_normal {
        trampoline.creation_flags(BELOW_NORMAL_PRIORITY_CLASS);
    }
    let mut child = trampoline
        .arg("--child")
        .arg(command.get_program())
        .args(command.get_args())
        .stdin(Stdio::piped())
        .spawn()?;
    let mut gate = child.stdin.take().expect("piped child stdin");
    if unsafe { AssignProcessToJobObject(handle, child.as_raw_handle()) } == 0 {
        let error = io::Error::last_os_error();
        drop(gate);
        let _ = child.wait();
        return Err(error);
    }
    gate.write_all(&[1])?;
    drop(gate);
    let mut scheduling = below_normal.then(InferenceScheduling::new);
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(status.code().unwrap_or(1));
        }
        if STOPPING.load(Ordering::Relaxed) {
            if unsafe { TerminateJobObject(handle, 0) } == 0 {
                return Err(io::Error::last_os_error());
            }
            return Ok(child.wait()?.code().unwrap_or(1));
        }
        if let Some(scheduling) = &mut scheduling {
            scheduling.maintain(&job);
        }
        thread::sleep(POLL);
    }
}
