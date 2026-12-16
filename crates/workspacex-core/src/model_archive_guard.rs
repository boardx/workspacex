//! Archive & Target-File Path Boundary Guards for Model Downloads
//!
//! Pure-Rust lexical, canonical-containment, symlink-escape, `.zip` Central Directory,
//! and `.tar` entry path validators extracted from `model_downloader.rs` to keep every
//! module well under the `< 2,000`-line file-size budget (`AGENTS.md`).

use crate::model_downloader::ModelDownloadError;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};

fn nearest_existing_dir(path: &Path) -> Option<PathBuf> {
    let mut cur = Some(path);
    while let Some(p) = cur {
        if p.exists() {
            return Some(if p.is_dir() {
                p.to_path_buf()
            } else {
                p.parent().unwrap_or(p).to_path_buf()
            });
        }
        cur = p.parent();
    }
    None
}

fn check_single_path_lexical_and_leaf(path: &Path, label: &str) -> Result<(), ModelDownloadError> {
    let raw = path.to_string_lossy();
    if raw.is_empty() || raw.contains('\0') {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "empty or NUL-containing {label} path rejected"
        )));
    }
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "path traversal ('..') rejected in {label}: {}",
                path.display()
            )));
        }
    }
    if path.file_name().is_none() {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "{label} must point to a file: {}",
            path.display()
        )));
    }
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() {
                return Err(ModelDownloadError::invalid_model_path(format!(
                    "symlink rejected at {label}: {}",
                    path.display()
                )));
            }
            if meta.is_dir() {
                return Err(ModelDownloadError::invalid_model_path(format!(
                    "directory rejected at {label}: {}",
                    path.display()
                )));
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => {
            return Err(ModelDownloadError::io(format!(
                "failed to stat {label} {}: {e}",
                path.display()
            )));
        }
    }
    Ok(())
}

fn check_path_under_allowed_root(
    path: &Path,
    allowed_root: &Path,
    label: &str,
) -> Result<(), ModelDownloadError> {
    let parent = path.parent().ok_or_else(|| {
        ModelDownloadError::invalid_model_path(format!(
            "{label} has no parent directory: {}",
            path.display()
        ))
    })?;

    if !allowed_root.exists() {
        // Root does not exist yet: require lexical containment and check no existing ancestor
        // between `allowed_root` and `path` is a symlink.
        let rel = path.strip_prefix(allowed_root).map_err(|_| {
            ModelDownloadError::invalid_model_path(format!(
                "{label} {} is outside allowed_root_dir {}",
                path.display(),
                allowed_root.display()
            ))
        })?;
        let mut cur = allowed_root.to_path_buf();
        for comp in rel.components() {
            cur.push(comp);
            if let Ok(meta) = fs::symlink_metadata(&cur) {
                if meta.file_type().is_symlink() {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "symlink rejected along {label} path: {}",
                        cur.display()
                    )));
                }
            }
        }
        return Ok(());
    }

    let canon_root = fs::canonicalize(allowed_root).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to canonicalize allowed_root_dir {}: {e}",
            allowed_root.display()
        ))
    })?;

    // Check every intermediate component strictly under `allowed_root` (or `canon_root`) for symlinks.
    if let Ok(rel) = path.strip_prefix(allowed_root) {
        let mut cur = allowed_root.to_path_buf();
        for comp in rel.components() {
            cur.push(comp);
            if let Ok(meta) = fs::symlink_metadata(&cur) {
                if meta.file_type().is_symlink() {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "symlink rejected in intermediate path component for {label}: {}",
                        cur.display()
                    )));
                }
            }
        }
    } else if let Ok(rel) = path.strip_prefix(&canon_root) {
        let mut cur = canon_root.clone();
        for comp in rel.components() {
            cur.push(comp);
            if let Ok(meta) = fs::symlink_metadata(&cur) {
                if meta.file_type().is_symlink() {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "symlink rejected in intermediate path component for {label}: {}",
                        cur.display()
                    )));
                }
            }
        }
    } else {
        // Walk upward from `path` until reaching `canon_root`; reject any symlink before `canon_root`.
        let mut cursor = Some(path);
        let mut reached_root = false;
        while let Some(cur) = cursor {
            if let Ok(meta) = fs::symlink_metadata(cur) {
                if meta.file_type().is_symlink() {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "symlink rejected along {label}: {}",
                        cur.display()
                    )));
                }
            }
            if let Ok(canon_cur) = fs::canonicalize(cur) {
                if canon_cur == canon_root {
                    reached_root = true;
                    break;
                }
                if !canon_cur.starts_with(&canon_root) {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "{label} {} escapes allowed_root_dir {}",
                        path.display(),
                        canon_root.display()
                    )));
                }
            }
            cursor = cur.parent();
        }
        if !reached_root {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "{label} {} is outside allowed_root_dir {}",
                path.display(),
                canon_root.display()
            )));
        }
    }

    // Verify the deepest existing ancestor of `parent` (or `parent` itself when it exists)
    // canonicalizes strictly inside `canon_root`.
    let existing_parent = nearest_existing_dir(parent).ok_or_else(|| {
        ModelDownloadError::invalid_model_path(format!(
            "{label} parent {} has no existing ancestor",
            parent.display()
        ))
    })?;
    let canon_existing_parent = fs::canonicalize(&existing_parent).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to canonicalize parent {} for {label}: {e}",
            existing_parent.display()
        ))
    })?;
    if !canon_existing_parent.starts_with(&canon_root) {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "{label} parent {} escapes allowed_root_dir {}",
            canon_existing_parent.display(),
            canon_root.display()
        )));
    }

    Ok(())
}

/// Validates a model catalog `local_subdir` name against empty segments, `..`, slashes, and NUL bytes.
pub fn validate_safe_subdir_name(subdir: &str) -> Result<(), ModelDownloadError> {
    if subdir.is_empty()
        || subdir.contains("..")
        || subdir.contains('/')
        || subdir.contains('\\')
        || subdir.contains('\0')
    {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "invalid model local_subdir: {subdir}"
        )));
    }
    Ok(())
}

/// Recursively verifies that no symlink inside `dir` is dangling or resolves outside `canon_root`.
pub fn ensure_no_escaping_symlinks(dir: &Path, canon_root: &Path) -> Result<(), ModelDownloadError> {
    let entries = fs::read_dir(dir)
        .map_err(|e| ModelDownloadError::io(format!("failed to inspect {}: {e}", dir.display())))?;
    for entry in entries {
        let entry = entry.map_err(|e| ModelDownloadError::io(e.to_string()))?;
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)
            .map_err(|e| ModelDownloadError::io(format!("failed to stat {}: {e}", path.display())))?;
        if meta.file_type().is_symlink() {
            // Reject any symlink inside model dir that escapes `canon_root` (or is dangling).
            let resolved = fs::canonicalize(&path).map_err(|_| {
                ModelDownloadError::invalid_model_path(format!(
                    "symlink escape or dangling symlink rejected: {}",
                    path.display()
                ))
            })?;
            if !resolved.starts_with(canon_root) {
                return Err(ModelDownloadError::invalid_model_path(format!(
                    "symlink escape rejected: {} -> {}",
                    path.display(),
                    resolved.display()
                )));
            }
        } else if meta.is_dir() {
            ensure_no_escaping_symlinks(&path, canon_root)?;
        }
    }
    Ok(())
}

/// Validates both `final_path` and `part_path` BEFORE any read/write/rename:
/// - Rejects `..` components lexically;
/// - Rejects symlinks (and directories) at `final_path`, `part_path`, and every intermediate
///   path component under `allowed_root_dir`;
/// - Verifies canonicalized parent directory is strictly inside canonicalized `allowed_root_dir`.
pub fn validate_target_file_boundary(
    final_path: &Path,
    part_path: &Path,
    allowed_root_dir: Option<&Path>,
) -> Result<(), ModelDownloadError> {
    check_single_path_lexical_and_leaf(final_path, "final_path")?;
    check_single_path_lexical_and_leaf(part_path, "part_path")?;

    if let Some(root) = allowed_root_dir {
        check_path_under_allowed_root(final_path, root, "final_path")?;
        check_path_under_allowed_root(part_path, root, "part_path")?;
    }
    Ok(())
}

/// Safely writes `.complete.json` inside `target_dir` after validating both `.complete.json`
/// and its staging `.complete.json.part` against `allowed_root_dir` via `validate_target_file_boundary`.
pub fn write_complete_marker_safe(
    target_dir: &Path,
    allowed_root_dir: &Path,
    payload: &str,
) -> Result<PathBuf, ModelDownloadError> {
    let marker_path = target_dir.join(".complete.json");
    let marker_part = target_dir.join(".complete.json.part");
    validate_target_file_boundary(&marker_path, &marker_part, Some(allowed_root_dir))?;
    fs::write(&marker_part, payload).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to write staging marker {}: {e}",
            marker_part.display()
        ))
    })?;
    if let Err(e) = validate_target_file_boundary(&marker_path, &marker_part, Some(allowed_root_dir))
    {
        let _ = fs::remove_file(&marker_part);
        return Err(e);
    }
    fs::rename(&marker_part, &marker_path).map_err(|e| {
        let _ = fs::remove_file(&marker_part);
        ModelDownloadError::io(format!(
            "failed to finalize marker {}: {e}",
            marker_path.display()
        ))
    })?;
    Ok(marker_path)
}

/// Pure-Rust archive entry path boundary validator (zip-slip / tar-slip defense).
/// Rejects empty names, NUL bytes, backslashes, absolute paths, Windows drive prefixes,
/// and `..` parent traversal segments.
pub fn validate_archive_entry_paths(entries: &[&str]) -> Result<(), ModelDownloadError> {
    for &raw_entry in entries {
        if raw_entry.is_empty() {
            return Err(ModelDownloadError::invalid_model_path(
                "empty archive entry path rejected",
            ));
        }
        if raw_entry.contains('\0') {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "NUL byte rejected in archive entry path: {raw_entry:?}"
            )));
        }
        if raw_entry.contains('\\') {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "backslash rejected in archive entry path: {raw_entry}"
            )));
        }
        if raw_entry.starts_with('/') {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "absolute archive entry path rejected: {raw_entry}"
            )));
        }
        let bytes = raw_entry.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "Windows drive prefix rejected in archive entry path: {raw_entry}"
            )));
        }
        for segment in raw_entry.split('/') {
            if segment == ".." {
                return Err(ModelDownloadError::invalid_model_path(format!(
                    "parent traversal ('..') rejected in archive entry path: {raw_entry}"
                )));
            }
        }
        let p = Path::new(raw_entry);
        if p.is_absolute() {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "absolute archive entry path rejected: {raw_entry}"
            )));
        }
        for comp in p.components() {
            match comp {
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "unsafe path component rejected in archive entry path: {raw_entry}"
                    )));
                }
                Component::Normal(_) | Component::CurDir => {}
            }
        }
    }
    Ok(())
}

/// Pure-Rust `.zip` Central Directory inspector (reads EOCD + CDFH entries without extracting).
pub fn inspect_zip_central_directory_entries(
    zip_path: &Path,
) -> Result<Vec<String>, ModelDownloadError> {
    const EOCD_SIG: [u8; 4] = [0x50, 0x4b, 0x05, 0x06];
    const CDFH_SIG: [u8; 4] = [0x50, 0x4b, 0x01, 0x02];

    let mut file = fs::File::open(zip_path).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to open zip archive {} for inspection: {e}",
            zip_path.display()
        ))
    })?;
    let file_len = file
        .metadata()
        .map_err(|e| ModelDownloadError::io(format!("failed to stat zip archive: {e}")))?
        .len();
    if file_len < 22 {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "invalid zip archive (too small: {file_len} bytes): {}",
            zip_path.display()
        )));
    }

    let search_len = file_len.min(22 + 65_535) as usize;
    let search_start = file_len - (search_len as u64);
    file.seek(SeekFrom::Start(search_start))
        .map_err(|e| ModelDownloadError::io(format!("failed to seek zip EOCD: {e}")))?;
    let mut tail = vec![0u8; search_len];
    file.read_exact(&mut tail)
        .map_err(|e| ModelDownloadError::io(format!("failed to read zip EOCD window: {e}")))?;

    let mut eocd_pos: Option<usize> = None;
    for i in (0..=search_len - 22).rev() {
        if tail[i..i + 4] == EOCD_SIG {
            let comment_len = u16::from_le_bytes([tail[i + 20], tail[i + 21]]) as usize;
            if i + 22 + comment_len == search_len {
                eocd_pos = Some(i);
                break;
            }
        }
    }
    let eocd = eocd_pos.ok_or_else(|| {
        ModelDownloadError::invalid_model_path(format!(
            "zip End of Central Directory not found: {}",
            zip_path.display()
        ))
    })?;

    let total_entries = u16::from_le_bytes([tail[eocd + 10], tail[eocd + 11]]);
    let cd_size = u32::from_le_bytes([
        tail[eocd + 12],
        tail[eocd + 13],
        tail[eocd + 14],
        tail[eocd + 15],
    ]) as u64;
    let cd_offset = u32::from_le_bytes([
        tail[eocd + 16],
        tail[eocd + 17],
        tail[eocd + 18],
        tail[eocd + 19],
    ]) as u64;

    if total_entries == u16::MAX || cd_size == u32::MAX as u64 || cd_offset == u32::MAX as u64 {
        return Err(ModelDownloadError::invalid_model_path(
            "ZIP64 central directory is not supported by archive boundary validator",
        ));
    }
    let cd_end = cd_offset.checked_add(cd_size).ok_or_else(|| {
        ModelDownloadError::invalid_model_path("zip central directory bounds overflow")
    })?;
    if cd_end > file_len {
        return Err(ModelDownloadError::invalid_model_path(
            "zip central directory exceeds archive file length",
        ));
    }

    file.seek(SeekFrom::Start(cd_offset))
        .map_err(|e| ModelDownloadError::io(format!("failed to seek zip central directory: {e}")))?;
    let mut cd_buf = vec![0u8; cd_size as usize];
    file.read_exact(&mut cd_buf)
        .map_err(|e| ModelDownloadError::io(format!("failed to read zip central directory: {e}")))?;

    let mut entries = Vec::with_capacity(total_entries as usize);
    let mut pos = 0usize;
    for _ in 0..total_entries {
        if pos + 46 > cd_buf.len() || cd_buf[pos..pos + 4] != CDFH_SIG {
            return Err(ModelDownloadError::invalid_model_path(
                "corrupted or truncated zip central directory file header",
            ));
        }
        let version_made_by = cd_buf[pos + 5];
        let name_len = u16::from_le_bytes([cd_buf[pos + 28], cd_buf[pos + 29]]) as usize;
        let extra_len = u16::from_le_bytes([cd_buf[pos + 30], cd_buf[pos + 31]]) as usize;
        let comment_len = u16::from_le_bytes([cd_buf[pos + 32], cd_buf[pos + 33]]) as usize;
        let ext_attr = u32::from_le_bytes([
            cd_buf[pos + 38],
            cd_buf[pos + 39],
            cd_buf[pos + 40],
            cd_buf[pos + 41],
        ]);
        let next_pos = pos
            .checked_add(46)
            .and_then(|v| v.checked_add(name_len))
            .and_then(|v| v.checked_add(extra_len))
            .and_then(|v| v.checked_add(comment_len))
            .ok_or_else(|| ModelDownloadError::invalid_model_path("zip entry length overflow"))?;
        if next_pos > cd_buf.len() {
            return Err(ModelDownloadError::invalid_model_path(
                "zip central directory entry exceeds central directory bounds",
            ));
        }
        let name_bytes = &cd_buf[pos + 46..pos + 46 + name_len];
        if name_bytes.contains(&0) {
            return Err(ModelDownloadError::invalid_model_path(
                "NUL byte rejected in zip archive entry name",
            ));
        }
        if version_made_by == 3 && ((ext_attr >> 16) & 0o170000) == 0o120000 {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "symlink entry rejected in zip archive: {}",
                String::from_utf8_lossy(name_bytes)
            )));
        }
        entries.push(String::from_utf8_lossy(name_bytes).into_owned());
        pos = next_pos;
    }

    Ok(entries)
}

/// Inspects a `.zip` archive's Central Directory and validates all entry paths BEFORE extraction.
pub fn validate_zip_archive_entries(zip_path: &Path) -> Result<Vec<String>, ModelDownloadError> {
    let entries = inspect_zip_central_directory_entries(zip_path)?;
    let refs: Vec<&str> = entries.iter().map(String::as_str).collect();
    validate_archive_entry_paths(&refs)?;
    Ok(entries)
}

/// Lists entries inside a `.tar` / `.tar.bz2` / `.tar.gz` archive via `tar -tf` without extracting.
pub fn inspect_tar_archive_entries(
    archive_path: &Path,
) -> Result<Vec<String>, ModelDownloadError> {
    let tar_cmd = if cfg!(target_os = "windows") {
        "tar.exe"
    } else {
        "tar"
    };
    let mut cmd = std::process::Command::new(tar_cmd);
    cmd.args(["-tf"]).arg(archive_path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to inspect tar archive {} with {tar_cmd} -tf: {e}",
            archive_path.display()
        ))
    })?;
    if !output.status.success() {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "failed to list tar archive {} (exit status {}): {}",
            archive_path.display(),
            output.status,
            String::from_utf8_lossy(&output.stderr).trim()
        )));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let entries: Vec<String> = stdout
        .lines()
        .map(|l| l.trim_end_matches('\r'))
        .filter(|l| !l.is_empty())
        .map(ToString::to_string)
        .collect();
    Ok(entries)
}

/// Lists and validates all entry paths in a `.tar` / `.tar.bz2` / `.tar.gz` archive BEFORE extraction.
pub fn validate_tar_archive_entries(
    archive_path: &Path,
) -> Result<Vec<String>, ModelDownloadError> {
    let entries = inspect_tar_archive_entries(archive_path)?;
    let refs: Vec<&str> = entries.iter().map(String::as_str).collect();
    validate_archive_entry_paths(&refs)?;
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model_downloader::ERR_INVALID_MODEL_PATH;

    #[test]
    fn model_downloader_and_archive_guard_stay_under_2000_line_budget() {
        let src_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src");
        for file_name in ["model_downloader.rs", "model_archive_guard.rs"] {
            let path = src_dir.join(file_name);
            let content = fs::read_to_string(&path)
                .unwrap_or_else(|e| panic!("failed to read {}: {e}", path.display()));
            let lines = content.lines().count();
            assert!(
                lines < 1800,
                "{file_name} must stay strictly < 1,800 lines (< 2,000 budget), got {lines} lines"
            );
        }
    }

    #[test]
    fn validate_target_file_boundary_rejects_traversal_outside_root_and_symlinks() {
        let tmp = std::env::temp_dir().join(format!(
            "wsx-boundary-unit-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let root = tmp.join("models");
        let outside = tmp.join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();

        // Lexical `..` rejected
        let traversal = root.join("..").join("outside").join("evil.bin");
        let traversal_part = PathBuf::from(format!("{}.part", traversal.display()));
        let err = validate_target_file_boundary(&traversal, &traversal_part, Some(&root))
            .expect_err("lexical traversal must be rejected");
        assert_eq!(err.code, ERR_INVALID_MODEL_PATH);

        // Outside root rejected
        let out_file = outside.join("evil.bin");
        let out_part = PathBuf::from(format!("{}.part", out_file.display()));
        let err = validate_target_file_boundary(&out_file, &out_part, Some(&root))
            .expect_err("path outside allowed_root_dir must be rejected");
        assert_eq!(err.code, ERR_INVALID_MODEL_PATH);

        // Inside root accepted
        let ok_file = root.join("sub").join("model.gguf");
        let ok_part = PathBuf::from(format!("{}.part", ok_file.display()));
        validate_target_file_boundary(&ok_file, &ok_part, Some(&root))
            .expect("valid path inside allowed_root_dir must be accepted");

        // Intermediate symlink rejected
        #[cfg(unix)]
        {
            let link_dir = root.join("sym_sub");
            std::os::unix::fs::symlink(&outside, &link_dir).unwrap();
            let via_sym = link_dir.join("model.gguf");
            let via_sym_part = PathBuf::from(format!("{}.part", via_sym.display()));
            let err = validate_target_file_boundary(&via_sym, &via_sym_part, Some(&root))
                .expect_err("intermediate symlink must be rejected");
            assert_eq!(err.code, ERR_INVALID_MODEL_PATH);
        }

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn validate_archive_entry_paths_rejects_zip_slip_tar_slip_and_unsafe_paths() {
        validate_archive_entry_paths(&[
            "bin/sherpa-onnx-offline",
            "models/model.int8.onnx",
            "./tokens.txt",
        ])
        .expect("safe relative archive entries must be accepted");

        let bad_cases: &[&str] = &[
            "../../evil.sh",
            "sub/../../../etc/cron.d/pwn",
            "/etc/passwd",
            "C:/Windows/System32/evil.dll",
            "C:evil.dll",
            r"dir\..\evil.sh",
            r"nested\file.bin",
            "good/name\0evil",
            "",
        ];
        for bad in bad_cases {
            let err = validate_archive_entry_paths(&[*bad])
                .expect_err(&format!("unsafe archive entry {bad:?} must be rejected"));
            assert_eq!(err.code, ERR_INVALID_MODEL_PATH);
        }
    }

    #[test]
    fn inspect_and_validate_zip_central_directory_accepts_safe_and_rejects_traversal_or_symlink() {
        fn build_minimal_zip(name: &[u8], version_made_by: u8, ext_attr: u32) -> Vec<u8> {
            let mut buf = Vec::new();
            // Local file header (30 bytes + name)
            buf.extend_from_slice(&[0x50, 0x4b, 0x03, 0x04]);
            buf.extend_from_slice(&[20, 0]); // version needed
            buf.extend_from_slice(&[0; 12]); // flags, method, time, date, crc32
            buf.extend_from_slice(&0u32.to_le_bytes()); // comp size
            buf.extend_from_slice(&0u32.to_le_bytes()); // uncomp size
            buf.extend_from_slice(&(name.len() as u16).to_le_bytes());
            buf.extend_from_slice(&0u16.to_le_bytes()); // extra len
            buf.extend_from_slice(name);

            let cd_offset = buf.len() as u32;
            // Central Directory File Header (46 bytes + name)
            buf.extend_from_slice(&[0x50, 0x4b, 0x01, 0x02]);
            buf.push(20); // version spec
            buf.push(version_made_by);
            buf.extend_from_slice(&[20, 0]); // version needed
            buf.extend_from_slice(&[0; 20]); // flags..uncomp size
            buf.extend_from_slice(&(name.len() as u16).to_le_bytes());
            buf.extend_from_slice(&0u16.to_le_bytes()); // extra len
            buf.extend_from_slice(&0u16.to_le_bytes()); // comment len
            buf.extend_from_slice(&0u16.to_le_bytes()); // disk start
            buf.extend_from_slice(&0u16.to_le_bytes()); // int attr
            buf.extend_from_slice(&ext_attr.to_le_bytes());
            buf.extend_from_slice(&0u32.to_le_bytes()); // local header offset
            buf.extend_from_slice(name);
            let cd_size = (buf.len() as u32) - cd_offset;

            // EOCD (22 bytes)
            buf.extend_from_slice(&[0x50, 0x4b, 0x05, 0x06]);
            buf.extend_from_slice(&[0; 4]); // disk numbers
            buf.extend_from_slice(&1u16.to_le_bytes());
            buf.extend_from_slice(&1u16.to_le_bytes());
            buf.extend_from_slice(&cd_size.to_le_bytes());
            buf.extend_from_slice(&cd_offset.to_le_bytes());
            buf.extend_from_slice(&0u16.to_le_bytes());
            buf
        }

        let tmp = std::env::temp_dir().join(format!(
            "wsx-zip-guard-unit-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&tmp).unwrap();

        let safe_zip = tmp.join("safe.zip");
        fs::write(&safe_zip, build_minimal_zip(b"speech/bin/speech", 3, 0o100755 << 16)).unwrap();
        assert_eq!(
            validate_zip_archive_entries(&safe_zip).unwrap(),
            vec!["speech/bin/speech".to_string()]
        );

        let slip_zip = tmp.join("slip.zip");
        fs::write(&slip_zip, build_minimal_zip(b"../../evil.sh", 0, 0)).unwrap();
        assert_eq!(
            validate_zip_archive_entries(&slip_zip).unwrap_err().code,
            ERR_INVALID_MODEL_PATH
        );

        let sym_zip = tmp.join("sym.zip");
        fs::write(&sym_zip, build_minimal_zip(b"speech/link", 3, 0o120777 << 16)).unwrap();
        assert_eq!(
            validate_zip_archive_entries(&sym_zip).unwrap_err().code,
            ERR_INVALID_MODEL_PATH
        );

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn write_complete_marker_safe_writes_atomically_and_rejects_symlink_escape() {
        let tmp = std::env::temp_dir().join(format!(
            "wsx-marker-unit-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let root = tmp.join("models");
        let target_dir = root.join("qwen3-asr-0.6b-int8");
        let outside = tmp.join("outside");
        fs::create_dir_all(&target_dir).unwrap();
        fs::create_dir_all(&outside).unwrap();

        let written = write_complete_marker_safe(&target_dir, &root, r#"{"completed":true}"#)
            .expect("safe marker write should succeed");
        assert_eq!(
            fs::read_to_string(&written).unwrap(),
            r#"{"completed":true}"#
        );

        #[cfg(unix)]
        {
            let _ = fs::remove_file(&written);
            let outside_secret = outside.join("secret.txt");
            fs::write(&outside_secret, b"keep-me").unwrap();
            std::os::unix::fs::symlink(&outside_secret, &written).unwrap();
            let err = write_complete_marker_safe(&target_dir, &root, r#"{"pwned":true}"#)
                .expect_err("symlink at .complete.json must fail closed");
            assert_eq!(err.code, ERR_INVALID_MODEL_PATH);
            assert_eq!(fs::read(&outside_secret).unwrap(), b"keep-me");
        }

        let _ = fs::remove_dir_all(&tmp);
    }
}
