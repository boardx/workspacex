use std::path::Path;

pub(super) fn is_executable(path: &Path) -> bool {
    let Ok(metadata) = path.metadata() else {
        return false;
    };
    if !metadata.is_file() || metadata.len() == 0 {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o111 == 0 {
            return false;
        }
    }
    true
}

pub(super) fn install_hint() -> &'static str {
    if crate::is_embedded_mode() {
        "请在「模型管理」中点击「安装绘图运行时」。"
    } else {
        "请检查 sdcpp-runtime 目录中的 sd-cli 和依赖库。"
    }
}

pub(super) fn missing_message() -> String {
    format!("未检测到可用的本地绘图运行时（sd-cli）。{}", install_hint())
}

// A successful process exit alone does not guarantee a complete image.
pub(super) fn read_output(path: &Path, label: &str) -> Result<Vec<u8>, String> {
    let bytes =
        std::fs::read(path).map_err(|e| format!("{label} 未能读取 sd-cli 输出图（{e}）"))?;
    let invalid = || format!("{label} 生图失败，sd-cli 未输出有效的 PNG 图片，请重新绘制。");
    let mut reader = png::Decoder::new(bytes.as_slice())
        .read_info()
        .map_err(|_| invalid())?;
    // The caller clamps both dimensions to 1024, including for image-to-image jobs.
    if reader.info().width > 1024 || reader.info().height > 1024 {
        return Err(invalid());
    }
    let mut pixels = vec![0; reader.output_buffer_size()];
    reader.next_frame(&mut pixels).map_err(|_| invalid())?;
    reader.finish().map_err(|_| invalid())?;
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::super::find_sdcpp_binary_with_roots;
    use std::path::Path;

    fn install_test_cli(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"stub").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    #[test]
    fn only_accepts_complete_png_output() {
        let path = std::env::temp_dir().join(format!("aidt-png-{}.png", uuid::Uuid::new_v4()));
        let mut png = Vec::new();
        {
            let encoder = png::Encoder::new(&mut png, 1, 1);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(&[123])
                .unwrap();
        }
        for invalid in [&[][..], b"error", &png[..png.len() - 12]] {
            std::fs::write(&path, invalid).unwrap();
            assert!(super::read_output(&path, "FLUX").is_err());
        }
        std::fs::write(&path, &png).unwrap();
        assert_eq!(super::read_output(&path, "FLUX").unwrap(), png);
        std::fs::remove_file(path).unwrap();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn embedded_flux_status_recovers_after_runtime_install() {
        if crate::isolation_guard::run_env_test_in_child().await {
            return;
        }
        let root = std::env::temp_dir().join(format!("aidt-sdcpp-test-{}", uuid::Uuid::new_v4()));
        let models = root.join("models");
        let flux = models.join("flux2-klein-4b");
        std::fs::create_dir_all(&flux).unwrap();
        std::env::set_var("AIDT_EMBEDDED_MODE", "1");
        std::env::set_var("AIDT_ISOLATED_MODE", "1");
        std::env::set_var("WORKSPACEX_DATA_DIR", &root);
        // Sparse files match the weight manifest without downloading models.
        for (_, _, name, size) in crate::models::FLUX2_KLEIN_PACK_FILES {
            std::fs::File::create(flux.join(name))
                .unwrap()
                .set_len(*size)
                .unwrap();
        }
        let status = || crate::image::check_image_engine_full(&root, &models, 8090);
        let missing = status().await;
        assert_eq!(missing["flux2WeightsReady"], true);
        assert_eq!(missing["sdcppReady"], false);
        assert_eq!(missing["flux2Ready"], false);
        let hint = missing["message"].as_str().unwrap();
        assert!(hint.contains("安装绘图运行时") && hint.contains("无需重复下载"));
        assert!(!hint.contains("更新安装包"));

        install_test_cli(&root.join("runtime/sd-cli"));
        let ready = status().await;
        assert_eq!(ready["flux2Ready"], true);
        assert_eq!(ready["sdcppReady"], true);
        assert_eq!(ready["activeBackend"], "flux2-klein-4b");

        std::env::remove_var("AIDT_EMBEDDED_MODE");
        assert!(super::missing_message().contains("sdcpp-runtime"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finds_sd_cli_in_workspacex_runtime_and_flux_model_dirs() {
        let base = std::env::temp_dir().join(format!("aidt-sdcpp-test-{}", uuid::Uuid::new_v4()));
        let root_dir = base.join("aidt-root");
        let wsx_dir = base.join("wsx-data");
        let home_dir = base.join("home");
        std::fs::create_dir_all(&root_dir).unwrap();
        std::fs::create_dir_all(&wsx_dir).unwrap();
        std::fs::create_dir_all(&home_dir).unwrap();

        let bin_name = if cfg!(windows) {
            "sd-cli.exe"
        } else {
            "sd-cli"
        };

        // 1. Empty dirs -> None
        assert!(find_sdcpp_binary_with_roots(
            &root_dir,
            Some(&wsx_dir),
            Some(&home_dir),
            false,
            false
        )
        .is_none());

        // Ignore interrupted installs and non-executable binaries, even in preferred directories.
        let stale = root_dir.join("sdcpp-runtime").join(bin_name);
        install_test_cli(&stale);
        std::fs::write(&stale, b"").unwrap();
        assert!(find_sdcpp_binary_with_roots(
            &root_dir,
            Some(&wsx_dir),
            Some(&home_dir),
            false,
            false
        )
        .is_none());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::write(&stale, b"stub").unwrap();
            std::fs::set_permissions(&stale, std::fs::Permissions::from_mode(0o644)).unwrap();
            assert!(find_sdcpp_binary_with_roots(
                &root_dir,
                Some(&wsx_dir),
                Some(&home_dir),
                false,
                false
            )
            .is_none());
        }

        // 2. ~/.workspacex/models/flux2-klein-4b/sdcpp-runtime/sd-cli
        let home_flux_bin = home_dir
            .join(".workspacex")
            .join("models")
            .join("flux2-klein-4b")
            .join("sdcpp-runtime")
            .join(bin_name);
        install_test_cli(&home_flux_bin);
        assert_eq!(
            find_sdcpp_binary_with_roots(&root_dir, Some(&wsx_dir), Some(&home_dir), false, false),
            Some(home_flux_bin.clone())
        );

        // 3. {WORKSPACEX_DATA_DIR}/models/flux2-klein-4b/sd-cli takes precedence over ~/.workspacex
        let wsx_flux_bin = wsx_dir.join("models").join("flux2-klein-4b").join(bin_name);
        install_test_cli(&wsx_flux_bin);
        assert_eq!(
            find_sdcpp_binary_with_roots(&root_dir, Some(&wsx_dir), Some(&home_dir), false, false),
            Some(wsx_flux_bin.clone())
        );

        // 4. {WORKSPACEX_DATA_DIR}/runtime/sd-cli takes highest precedence
        let wsx_runtime_bin = wsx_dir.join("runtime").join(bin_name);
        install_test_cli(&wsx_runtime_bin);
        assert_eq!(
            find_sdcpp_binary_with_roots(&root_dir, Some(&wsx_dir), Some(&home_dir), false, false),
            Some(wsx_runtime_bin)
        );

        let _ = std::fs::remove_dir_all(&base);
    }
}
