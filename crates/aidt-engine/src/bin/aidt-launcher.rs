#![cfg_attr(windows, windows_subsystem = "windows")]

use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn port_listening(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn find_app_dir() -> PathBuf {
    let exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
    let dir = exe.parent().unwrap_or_else(|| Path::new(".")).to_path_buf();
    // If placed inside <app>/runtime/aidt-launcher.exe, walk up one level when runtime/aidt-server.exe exists in parent
    if dir.join("runtime").join("aidt-server.exe").exists() || dir.join("dist").exists() {
        dir
    } else if let Some(parent) = dir.parent() {
        if parent.join("runtime").join("aidt-server.exe").exists() {
            parent.to_path_buf()
        } else {
            dir
        }
    } else {
        dir
    }
}

fn open_browser(url: &str) {
    #[cfg(windows)]
    {
        let local_app = std::env::var("LOCALAPPDATA").unwrap_or_default();
        let candidates = [
            PathBuf::from(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
            PathBuf::from(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
            PathBuf::from(&local_app).join(r"Microsoft\Edge\Application\msedge.exe"),
            PathBuf::from(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
            PathBuf::from(r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"),
            PathBuf::from(&local_app).join(r"Google\Chrome\Application\chrome.exe"),
        ];
        for browser in &candidates {
            if browser.exists() {
                if Command::new(browser)
                    .arg(format!("--app={url}"))
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                    .is_ok()
                {
                    return;
                }
            }
        }
        let _ = Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("open").arg(url).spawn();
    }
}

fn main() {
    let port: u16 = 13456;
    let url = format!("http://127.0.0.1:{port}");
    let app_dir = find_app_dir();

    if !port_listening(port) {
        let server_exe = if cfg!(windows) {
            app_dir.join("runtime").join("aidt-server.exe")
        } else {
            app_dir.join("runtime").join("aidt-server")
        };

        if server_exe.exists() {
            let appdata = std::env::var("APPDATA")
                .or_else(|_| std::env::var("LOCALAPPDATA"))
                .or_else(|_| std::env::var("HOME"))
                .unwrap_or_else(|_| ".".to_string());
            let base_data = PathBuf::from(&appdata).join("AIDT");
            let data_dir = base_data.join("Workshops");
            let output_dir = base_data.join("Output");
            let models_dir = base_data.join("Models");
            let _ = std::fs::create_dir_all(&data_dir);
            let _ = std::fs::create_dir_all(&output_dir);
            let _ = std::fs::create_dir_all(&models_dir);

            let mut cmd = Command::new(&server_exe);
            cmd.current_dir(&app_dir)
                .env("AIDT_PORT", port.to_string())
                .env("AIDT_DATA_DIR", &data_dir)
                .env("AIDT_OUTPUT_DIR", &output_dir)
                .env("AIDT_MODELS_DIR", &models_dir)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());

            let py_dir = app_dir.join("python-runtime");
            let py_exe = py_dir.join("python.exe");
            if py_exe.exists() {
                cmd.env("AIDT_IMAGE_PYTHON", &py_exe);
                if let Ok(old_path) = std::env::var("PATH") {
                    cmd.env("PATH", format!("{};{}", py_dir.display(), old_path));
                }
            }
            let ollama_exe = app_dir.join("ollama-runtime").join("ollama.exe");
            if ollama_exe.exists() {
                cmd.env("AIDT_OLLAMA_BIN", &ollama_exe);
            }
            let stt_dir = app_dir.join("stt-runtime");
            if stt_dir.exists() {
                cmd.env("AIDT_STT_RUNTIME", &stt_dir);
            }
            let forma_exe = app_dir.join("runtime").join("forma.exe");
            if forma_exe.exists() {
                cmd.env("AIDT_FORMA_BIN", &forma_exe);
            }
            let sdcpp_dir = app_dir.join("sdcpp-runtime");
            if sdcpp_dir.exists() {
                cmd.env("AIDT_SDCPP_RUNTIME", &sdcpp_dir);
            }

            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            let _ = cmd.spawn();
        }
    }

    // Wait up to 25 seconds for local server to bind port 13456
    for _ in 0..100 {
        if port_listening(port) {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }

    open_browser(&url);
}
