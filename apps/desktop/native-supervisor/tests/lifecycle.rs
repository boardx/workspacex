use std::{
    env, fs,
    net::{SocketAddr, TcpListener, TcpStream},
    path::PathBuf,
    process::{self, Command, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

fn fixture_command() -> Command {
    let mut command = Command::new(env::current_exe().unwrap());
    command.args(["--ignored", "--exact", "service_fixture"]);
    command
}

#[test]
#[ignore = "invoked as a subprocess by the lifecycle tests"]
fn service_fixture() {
    match env::var("WSX_SUPERVISOR_FIXTURE").as_deref() {
        Ok("exit") => process::exit(37),
        Ok("owner") => {
            let mut supervisor = supervisor("service").spawn().unwrap();
            let _lease = supervisor.stdin.take().unwrap();
            supervisor.wait().unwrap();
        }
        Ok("service") => {
            let status = fixture_command()
                .env("WSX_SUPERVISOR_FIXTURE", "worker")
                .status()
                .unwrap();
            assert!(status.success());
        }
        #[cfg(windows)]
        Ok("priority-service") => {
            use std::os::windows::process::CommandExt;
            use windows_sys::Win32::System::Threading::NORMAL_PRIORITY_CLASS;
            assert_below_normal_priority();
            let status = fixture_command()
                .env("WSX_SUPERVISOR_FIXTURE", "priority-worker")
                .creation_flags(NORMAL_PRIORITY_CLASS)
                .status()
                .unwrap();
            assert!(status.success());
        }
        #[cfg(windows)]
        Ok("priority-worker") => {
            let deadline = Instant::now() + Duration::from_secs(5);
            while !has_below_normal_priority() {
                assert!(
                    Instant::now() < deadline,
                    "worker priority was not restored"
                );
                thread::sleep(Duration::from_millis(25));
            }
        }
        Ok("worker") => {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let address = listener.local_addr().unwrap();
            let port_file = PathBuf::from(env::var_os("WSX_SUPERVISOR_PORT_FILE").unwrap());
            let partial = port_file.with_extension("part");
            fs::write(&partial, address.to_string()).unwrap();
            fs::rename(partial, port_file).unwrap();
            for connection in listener.incoming() {
                drop(connection.unwrap());
            }
        }
        _ => panic!("missing subprocess fixture mode"),
    }
}

fn supervisor(fixture: &str) -> Command {
    supervisor_with_options(fixture, &[])
}

fn supervisor_with_options(fixture: &str, options: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_workspacex-supervisor"));
    command
        .args(options)
        .args(["--"])
        .arg(env::current_exe().unwrap())
        .args(["--ignored", "--exact", "service_fixture"])
        .env("WSX_SUPERVISOR_FIXTURE", fixture)
        .stdin(Stdio::piped())
        .stdout(Stdio::null());
    command
}

#[cfg(windows)]
fn assert_below_normal_priority() {
    assert!(has_below_normal_priority());
}

#[cfg(windows)]
fn has_below_normal_priority() -> bool {
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcess, GetPriorityClass, BELOW_NORMAL_PRIORITY_CLASS,
    };
    let priority = unsafe { GetPriorityClass(GetCurrentProcess()) };
    priority == BELOW_NORMAL_PRIORITY_CLASS
}

#[cfg(windows)]
#[test]
fn lowers_the_service_and_restores_a_workers_priority_override() {
    let mut child = supervisor_with_options("priority-service", &["--below-normal"])
        .spawn()
        .unwrap();
    let lease = child.stdin.take().unwrap();
    assert!(child.wait().unwrap().success());
    drop(lease);
}

#[test]
fn reports_the_service_exit_code() {
    let mut child = supervisor("exit").spawn().unwrap();
    let lease = child.stdin.take().unwrap();
    assert_eq!(child.wait().unwrap().code(), Some(37));
    drop(lease);
}

fn port_file() -> PathBuf {
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
    env::temp_dir().join(format!(
        "wsx-supervisor-{}-{}.port",
        process::id(),
        stamp.as_nanos()
    ))
}

fn await_port(port_file: PathBuf) -> SocketAddr {
    let deadline = Instant::now() + Duration::from_secs(10);
    let address = loop {
        if let Ok(value) = fs::read_to_string(&port_file) {
            break value.parse().unwrap();
        }
        assert!(Instant::now() < deadline, "fixture never opened a port");
        thread::sleep(Duration::from_millis(25));
    };
    fs::remove_file(port_file).unwrap();
    assert!(TcpStream::connect_timeout(&address, Duration::from_secs(1)).is_ok());
    address
}

#[test]
fn closing_the_desktop_lease_releases_ports_owned_by_grandchildren() {
    let port_file = port_file();
    let mut child = supervisor("service")
        .env("WSX_SUPERVISOR_PORT_FILE", &port_file)
        .spawn()
        .unwrap();
    let lease = child.stdin.take().unwrap();
    let address = await_port(port_file);
    drop(lease);
    let deadline = Instant::now() + Duration::from_secs(10);
    while child.try_wait().unwrap().is_none() {
        assert!(
            Instant::now() < deadline,
            "supervisor did not stop the service"
        );
        thread::sleep(Duration::from_millis(25));
    }
    assert!(TcpStream::connect_timeout(&address, Duration::from_secs(1)).is_err());
}

#[test]
fn killing_the_lease_owner_releases_ports_owned_by_grandchildren() {
    let port_file = port_file();
    let mut owner = fixture_command()
        .env("WSX_SUPERVISOR_FIXTURE", "owner")
        .env("WSX_SUPERVISOR_PORT_FILE", &port_file)
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    let address = await_port(port_file);
    owner.kill().unwrap();
    owner.wait().unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    while TcpStream::connect_timeout(&address, Duration::from_secs(1)).is_ok() {
        assert!(
            Instant::now() < deadline,
            "an orphan still owns the listener"
        );
        thread::sleep(Duration::from_millis(25));
    }
}
