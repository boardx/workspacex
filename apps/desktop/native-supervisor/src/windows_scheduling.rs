use std::{
    io,
    mem::{offset_of, size_of},
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    ptr, slice,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{ERROR_MORE_DATA, HANDLE},
    System::{
        JobObjects::{
            IsProcessInJob, JobObjectBasicProcessIdList, QueryInformationJobObject,
            JOBOBJECT_BASIC_PROCESS_ID_LIST,
        },
        Threading::{
            GetPriorityClass, OpenProcess, SetPriorityClass, BELOW_NORMAL_PRIORITY_CLASS,
            PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION,
        },
    },
};

const PROCESS_LIST_HEADER: usize = offset_of!(JOBOBJECT_BASIC_PROCESS_ID_LIST, ProcessIdList);
const SWEEP_INTERVAL: Duration = Duration::from_millis(250);

pub struct InferenceScheduling {
    buffer: Vec<usize>,
    next_sweep: Instant,
    reported_error: bool,
}

impl InferenceScheduling {
    pub fn new() -> Self {
        Self {
            buffer: vec![0; 32],
            next_sweep: Instant::now(),
            reported_error: false,
        }
    }

    pub fn maintain(&mut self, job: &OwnedHandle) {
        let now = Instant::now();
        if now < self.next_sweep {
            return;
        }
        self.next_sweep = now + SWEEP_INTERVAL;
        let job = job.as_raw_handle();
        let result = self.update_members(job);
        if let Err(error) = result {
            if !self.reported_error {
                eprintln!("WorkspaceX supervisor: inference priority update failed: {error}");
                self.reported_error = true;
            }
        }
    }

    fn update_members(&mut self, job: HANDLE) -> io::Result<()> {
        loop {
            // usize storage provides the alignment for the flexible ULONG_PTR array.
            let byte_len = self.buffer.len() * size_of::<usize>();
            let data = self.buffer.as_mut_ptr().cast::<u8>();
            let success = unsafe {
                QueryInformationJobObject(
                    job,
                    JobObjectBasicProcessIdList,
                    data.cast(),
                    byte_len as u32,
                    ptr::null_mut(),
                )
            };
            if success == 0 {
                let error = io::Error::last_os_error();
                if error.raw_os_error() == Some(ERROR_MORE_DATA as i32) && self.buffer.len() < 4096
                {
                    self.buffer.resize(self.buffer.len() * 2, 0);
                    continue;
                }
                return Err(error);
            }
            let count = unsafe {
                (*data.cast::<JOBOBJECT_BASIC_PROCESS_ID_LIST>()).NumberOfProcessIdsInList as usize
            };
            let capacity = (byte_len - PROCESS_LIST_HEADER) / size_of::<usize>();
            if count > capacity {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "invalid job process list",
                ));
            }
            let ids = unsafe {
                slice::from_raw_parts(data.add(PROCESS_LIST_HEADER).cast::<usize>(), count)
            };
            let mut first_error = None;
            for &id in ids {
                let Ok(pid) = u32::try_from(id) else { continue };
                if let Err(error) = lower_member_priority(job, pid) {
                    first_error.get_or_insert(error);
                }
            }
            return first_error.map_or(Ok(()), Err);
        }
    }
}

fn lower_member_priority(job: HANDLE, pid: u32) -> io::Result<()> {
    let handle = unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_INFORMATION,
            0,
            pid,
        )
    };
    if handle.is_null() {
        return Ok(()); // Job members can exit between the list snapshot and opening the handle.
    }
    let process = unsafe { OwnedHandle::from_raw_handle(handle) };
    let mut is_member = 0;
    // A PID can be reused after collection. Only touch a handle still owned by this job.
    if unsafe { IsProcessInJob(process.as_raw_handle(), job, &mut is_member) } == 0
        || is_member == 0
    {
        return Ok(());
    }
    let priority = unsafe { GetPriorityClass(process.as_raw_handle()) };
    if priority != 0
        && priority != BELOW_NORMAL_PRIORITY_CLASS
        && unsafe { SetPriorityClass(process.as_raw_handle(), BELOW_NORMAL_PRIORITY_CLASS) } == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}
