//! Deliver only the local vision weights to a same-origin inference worker.
//! The image stays in the webview. No upstream or model download is involved.
use super::{local_trial, GatewayState};
use crate::models::{
    find_catalog_item, pinned_pack_files_for, resolve_existing_model_dir_in_roots,
    resolve_pp_ocrv5_model_files,
};
use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, Request, StatusCode},
    response::Response,
};
use std::{fs, path::PathBuf, sync::Arc};
use tower_http::services::ServeFile;

fn allowed(headers: &HeaderMap, gateway: &str) -> bool {
    let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    let Some(port) = super::parse_strict_loopback_host_port(host) else {
        return false;
    };
    headers.get(local_trial::HEADER).is_some_and(|v| v == "1")
        && gateway == format!("http://127.0.0.1:{port}")
        && headers
            .get(header::ORIGIN)
            .is_some_and(|v| v == &format!("http://{host}"))
        && headers
            .get("sec-fetch-site")
            .is_none_or(|v| v == "same-origin")
}

fn resolve(root: &std::path::Path, isolated: bool, model: &str, part: &str) -> Option<PathBuf> {
    match (model, part) {
        ("u2netp" | "depth-anything-v2-small", "model")
        | ("pp-ocrv5-mobile", "det" | "rec" | "dict") => (),
        _ => return None,
    }
    let extra = if isolated {
        vec![]
    } else {
        crate::config::legacy_models_search_dirs(root)
    };
    let dir = resolve_existing_model_dir_in_roots(find_catalog_item(model)?, root, &extra)?;
    // Neither the model nor the part from the URL is interpreted as a file path.
    let file = match part {
        "model" => dir.join(
            pinned_pack_files_for(model)?
                .iter()
                .find(|f| f.local_rel_path.ends_with(".onnx"))?
                .local_rel_path,
        ),
        "det" => resolve_pp_ocrv5_model_files(&dir)?.det_onnx,
        "rec" => resolve_pp_ocrv5_model_files(&dir)?.rec_onnx,
        "dict" => resolve_pp_ocrv5_model_files(&dir)?.dict_txt,
        _ => return None,
    };
    // Reject a symlink at any level of the pack, including nested ONNX layouts.
    for path in file.ancestors().take_while(|p| p.starts_with(&dir)) {
        if fs::symlink_metadata(path).ok()?.is_symlink() {
            return None;
        }
    }
    let meta = fs::metadata(&file).ok()?;
    let max = if part == "dict" {
        256 * 1024
    } else {
        128 * 1024 * 1024
    };
    (meta.is_file() && (1..=max).contains(&meta.len())).then_some(file)
}

pub(super) async fn model_file(
    State(state): State<Arc<GatewayState>>,
    Path((model, part)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    if !allowed(&headers, &state.gateway_url) {
        return Err(StatusCode::FORBIDDEN);
    }
    let path = tokio::task::spawn_blocking(move || {
        resolve(&state.models_dir, state.is_isolated(), &model, &part)
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;

    // Stream without buffering the entire (up to 100 MB) model in the gateway.
    let mut response = ServeFile::new(path)
        .try_call(Request::new(Body::empty()))
        .await
        .map_err(|_| StatusCode::NOT_FOUND)?
        .map(Body::new);
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(local_trial::HEADER, HeaderValue::from_static("1"));
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_port_same_origin_and_explicit_trial_are_required() {
        let url = "http://127.0.0.1:47000";
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, "127.0.0.1:47000".parse().unwrap());
        headers.insert(header::ORIGIN, url.parse().unwrap());
        assert!(!allowed(&headers, url));
        headers.insert(local_trial::HEADER, "1".parse().unwrap());
        assert!(allowed(&headers, url));
        for (key, value) in [
            ("host", "localhost:47001"),
            ("origin", "http://127.0.0.1:47001"),
            ("origin", "null"),
            ("sec-fetch-site", "cross-site"),
            (local_trial::HEADER, "0"),
        ] {
            let mut bad = headers.clone();
            bad.insert(key, value.parse().unwrap());
            assert!(!allowed(&bad, url));
        }
    }

    #[test]
    fn only_complete_packs_and_fixed_parts_are_readable() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let get = |model: &str, part: &str| resolve(&dir, true, model, part);
        let u2 = dir.join("u2netp");
        let depth = dir.join("depth-anything-v2-small");
        let ocr = dir.join("pp-ocrv5-mobile");
        fs::create_dir_all(&u2).unwrap();
        fs::create_dir_all(depth.join("onnx")).unwrap();
        fs::create_dir_all(&ocr).unwrap();
        fs::write(u2.join("u2netp.onnx"), b"data").unwrap();
        assert_eq!(get("u2netp", "model"), None);
        fs::write(u2.join(".complete.json"), b"{}").unwrap();
        fs::write(depth.join(".complete.json"), b"{}").unwrap();
        fs::write(depth.join("onnx/model.onnx"), b"data").unwrap();
        assert_eq!(get("u2netp", "model"), Some(u2.join("u2netp.onnx")));
        assert_eq!(
            get("depth-anything-v2-small", "model"),
            Some(depth.join("onnx/model.onnx"))
        );
        for file in ["det.onnx", "rec.onnx", "dict.txt"] {
            fs::write(ocr.join(file), b"data").unwrap();
        }
        for part in ["det", "rec", "dict"] {
            assert!(get("pp-ocrv5-mobile", part).is_some());
        }
        assert_eq!(get("u2netp", "../.complete.json"), None);
        assert_eq!(get("u2netp", "dict"), None);
        assert_eq!(get("pp-ocrv5-mobile", "model"), None);
        assert_eq!(get("flux2-klein-4b", "model"), None);
        assert_eq!(get("../u2netp", "model"), None);
        fs::remove_file(ocr.join("dict.txt")).unwrap();
        assert_eq!(get("pp-ocrv5-mobile", "rec"), None);
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(u2.join("u2netp.onnx"), ocr.join("dict.txt")).unwrap();
            assert_eq!(get("pp-ocrv5-mobile", "dict"), None);
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
