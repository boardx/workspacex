use std::fs;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;

#[cfg(not(target_os = "windows"))]
fn find_pdf_binary(root_dir: &Path) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(env_bin) = std::env::var("AIDT_PDF_BIN") {
        if !env_bin.trim().is_empty() {
            candidates.push(PathBuf::from(env_bin));
        }
    }
    candidates.push(root_dir.join("runtime").join("aidt-pdf"));
    if let Some(parent) = root_dir.parent() {
        candidates.push(parent.join("runtime").join("aidt-pdf"));
    }
    for c in candidates {
        if c.is_file() {
            return Ok(c);
        }
    }
    Err("未找到原生 PDF 渲染工具 aidt-pdf。".to_string())
}

#[cfg(target_os = "windows")]
fn find_windows_browser() -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        PathBuf::from(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
        PathBuf::from(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"),
    ];
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(local_app_data);
        candidates.push(base.join("Microsoft").join("Edge").join("Application").join("msedge.exe"));
        candidates.push(base.join("Google").join("Chrome").join("Application").join("chrome.exe"));
    }
    for c in candidates {
        if c.is_file() {
            return Ok(c);
        }
    }
    Err("未找到 Microsoft Edge 或 Google Chrome，无法导出 PDF。".to_string())
}

pub fn render_html_to_pdf_bytes(
    root_dir: &Path,
    html: &str,
    format: &str,
    base_url: &str,
) -> Result<Vec<u8>, String> {
    let id = Uuid::new_v4().simple().to_string();
    let tmp_dir = std::env::temp_dir();
    let html_path = tmp_dir.join(format!("aidt-pdf-{id}.html"));
    let pdf_path = tmp_dir.join(format!("aidt-pdf-{id}.pdf"));

    #[cfg(target_os = "windows")]
    let output = {
        let _ = (root_dir, format);
        let browser = find_windows_browser()?;
        let final_html = if !base_url.is_empty() && !html.contains("<base ") {
            if let Some(pos) = html.find("<head>") {
                let mut s = String::with_capacity(html.len() + base_url.len() + 32);
                s.push_str(&html[..pos + 6]);
                s.push_str(&format!("<base href=\"{base_url}\">"));
                s.push_str(&html[pos + 6..]);
                s
            } else {
                html.to_string()
            }
        } else {
            html.to_string()
        };
        fs::write(&html_path, final_html).map_err(|e| format!("写入临时 HTML 失败：{e}"))?;

        let file_url = format!(
            "file:///{}",
            html_path.to_string_lossy().replace('\\', "/")
        );
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new(&browser)
            .arg("--headless")
            .arg("--disable-gpu")
            .arg("--no-pdf-header-footer")
            .arg(format!("--print-to-pdf={}", pdf_path.display()))
            .arg(&file_url)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
    };

    #[cfg(not(target_os = "windows"))]
    let output = {
        let bin = find_pdf_binary(root_dir)?;
        fs::write(&html_path, html).map_err(|e| format!("写入临时 HTML 失败：{e}"))?;

        let fmt = match format {
            "a4-portrait" | "a1-landscape" | "a4-landscape" => format,
            _ => "a4-landscape",
        };

        Command::new(&bin)
            .arg("--in")
            .arg(&html_path)
            .arg("--out")
            .arg(&pdf_path)
            .arg("--base-url")
            .arg(base_url)
            .arg("--format")
            .arg(fmt)
            .output()
    };

    let _ = fs::remove_file(&html_path);

    let out = output.map_err(|e| {
        let _ = fs::remove_file(&pdf_path);
        format!("执行 PDF 渲染失败：{e}")
    })?;

    if !out.status.success() {
        let _ = fs::remove_file(&pdf_path);
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("PDF 渲染失败：{}", stderr.trim()));
    }

    let bytes = fs::read(&pdf_path).map_err(|e| format!("读取生成的 PDF 失败：{e}"))?;
    let _ = fs::remove_file(&pdf_path);

    if bytes.len() < 5 || &bytes[..5] != b"%PDF-" {
        return Err("生成的 PDF 文件头校验失败。".to_string());
    }
    Ok(bytes)
}
