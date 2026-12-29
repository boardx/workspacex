//! Only the renderer shipped alongside the resolved engine belongs to the preview.
use std::path::Path;

pub(super) fn configure(env: &mut Vec<(String, String)>, engine: &Path, isolated: bool) {
    let runtime = engine.join("runtime");
    let pdf = runtime.join("aidt-pdf");
    if !pdf.is_file() || (!isolated && std::env::var_os("AIDT_PDF_BIN").is_some()) {
        return;
    }
    if isolated {
        // The engine's cwd is aidt-studio. Its sibling runtime isn't under that root.
        // Never expand access to all of Resources or follow a redirected runtime.
        let Ok(dir) = engine.canonicalize() else {
            return;
        };
        let root = dir.join("runtime");
        let expected = root.join("aidt-pdf");
        if runtime.canonicalize().as_ref().ok() != Some(&root)
            || pdf.canonicalize().as_ref().ok() != Some(&expected)
        {
            return;
        }
        env.push((
            "AIDT_BUNDLED_RESOURCES_DIR".into(),
            root.to_string_lossy().into_owned(),
        ));
        env.push((
            "AIDT_PDF_BIN".into(),
            expected.to_string_lossy().into_owned(),
        ));
    } else {
        env.push(("AIDT_PDF_BIN".into(), pdf.to_string_lossy().into_owned()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_grants_the_packaged_runtime_for_a_present_renderer() {
        let root = std::env::temp_dir().join(format!("aidt-pdf-{}", uuid::Uuid::new_v4()));
        let engine = root.join("aidt-engine");
        let runtime = engine.join("runtime");
        std::fs::create_dir_all(&runtime).unwrap();
        let mut env = vec![];
        configure(&mut env, &engine, true);
        assert!(env.is_empty());
        let tool = runtime.join("aidt-pdf");
        std::fs::write(&tool, b"test").unwrap();
        configure(&mut env, &engine, true);
        assert_eq!(
            env,
            vec![
                (
                    "AIDT_BUNDLED_RESOURCES_DIR".into(),
                    runtime
                        .canonicalize()
                        .unwrap()
                        .to_string_lossy()
                        .to_string()
                ),
                (
                    "AIDT_PDF_BIN".into(),
                    tool.canonicalize().unwrap().to_string_lossy().to_string()
                )
            ]
        );
        #[cfg(unix)]
        {
            std::fs::rename(&runtime, root.join("other")).unwrap();
            std::os::unix::fs::symlink(root.join("other"), &runtime).unwrap();
            env.clear();
            configure(&mut env, &engine, true);
            assert!(env.is_empty());
            std::fs::remove_file(&runtime).unwrap();
            std::fs::create_dir(&runtime).unwrap();
            std::os::unix::fs::symlink(root.join("other/aidt-pdf"), &tool).unwrap();
            configure(&mut env, &engine, true);
            assert!(env.is_empty());
        }
        std::fs::remove_dir_all(root).unwrap();
    }
}
