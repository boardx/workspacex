//! Exercise real multipart dispatch with a mock local CLI and a loopback ASR canary.
#![cfg(unix)]
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};

use axum::{routing::post, Json, Router};
use serde_json::{json, Value};
use workspacex_core::{start_gateway, voice, CoreConfig};

struct Sandbox(PathBuf);
impl Drop for Sandbox {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

async fn upload(url: &str, flag: Option<&str>, complete: bool) -> Value {
    let mut body = b"--test\r\nContent-Disposition: form-data; name=\"file\"; filename=\"segment.wav\"\r\nContent-Type: audio/wav\r\n\r\n".to_vec();
    body.extend(voice::wrap_pcm16_16k_mono(&[0; 6400]));
    body.extend(b"\r\n--test\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\nen");
    if let Some(flag) = flag {
        body.extend(format!("\r\n--test\r\nContent-Disposition: form-data; name=\"local_dictation\"\r\n\r\n{flag}").bytes());
    }
    if complete {
        body.extend(b"\r\n--test--\r\n");
    }
    post_form(url, body).await
}

async fn prepare(url: &str) -> Value {
    post_form(
        url,
        concat!(
            "--test\r\nContent-Disposition: form-data; name=\"local_dictation\"\r\n\r\nprepare\r\n",
            "--test\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\nen\r\n--test--\r\n"
        )
        .as_bytes()
        .to_vec(),
    )
    .await
}

async fn post_form(url: &str, body: Vec<u8>) -> Value {
    reqwest::Client::new()
        .post(format!("{url}/_core/audio/transcribe"))
        .header("content-type", "multipart/form-data; boundary=test")
        .body(body)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap()
}

#[tokio::test]
async fn chat_dictation_never_forwards_audio_and_preserves_regular_transcription() {
    let root =
        Sandbox(std::env::temp_dir().join(format!("wsx-dictation-test-{}", uuid::Uuid::new_v4())));
    let models = root.0.join("models");
    let runtime = models.join(voice::STT_ENGINE_ID);
    fs::create_dir_all(&runtime).unwrap();
    // This integration test runs alone in its own process. Never resolve host model packs.
    std::env::set_var("WORKSPACEX_STT_RUNTIME", &runtime);
    std::env::set_var("WORKSPACEX_DATA_DIR", &root.0);
    std::env::remove_var("WORKSPACEX_ISOLATED_MODE");
    let cli = runtime.join(voice::sherpa_binary_name());
    fs::write(
        &cli,
        r#"#!/bin/sh
echo ran >> runs
case "$*" in
  *--sense-voice-language=en*) echo '{"text":"<|en|>local"}';;
  *--qwen3-asr-encoder=*) echo '{"text":"qwen"}';;
  *) exit 2;;
esac
"#,
    )
    .unwrap();
    fs::set_permissions(&cli, fs::Permissions::from_mode(0o700)).unwrap();
    fs::write(runtime.join("model.int8.onnx"), b"mock").unwrap();
    fs::write(runtime.join("tokens.txt"), b"mock").unwrap();

    let hits = Arc::new(AtomicUsize::new(0));
    let counter = Arc::clone(&hits);
    let app = Router::new().route(
        "/transcribe",
        post(move || async move {
            counter.fetch_add(1, Ordering::SeqCst);
            Json(json!({"text": "ordinary"}))
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let asr_base_url = Some(format!("http://{}", listener.local_addr().unwrap()));
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    let gateway = start_gateway(CoreConfig {
        bind_host: "127.0.0.1".into(),
        bind_port: 0,
        asr_base_url,
        models_dir: Some(models),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(root.0.join("policy.json")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();
    let ready = prepare(&gateway.url).await;
    assert_eq!(ready["ok"], true, "{ready}");
    assert_eq!(ready["text"], "");
    assert_eq!(ready["engine"], voice::STT_ENGINE_ID);
    assert_eq!(
        upload(&gateway.url, Some("prepare"), true).await["ok"],
        false
    );
    assert!(!runtime.join("runs").exists());
    let local = upload(&gateway.url, Some("1"), true).await;
    assert_eq!(local["text"], "local", "{local}");
    assert_eq!(local["engine"], voice::STT_ENGINE_ID);
    for name in [
        "conv_frontend.onnx",
        "encoder.int8.onnx",
        "decoder.int8.onnx",
    ] {
        fs::write(runtime.join(name), b"mock").unwrap();
    }
    fs::create_dir(runtime.join("tokenizer")).unwrap();
    fs::write(runtime.join("tokenizer/vocab.json"), b"{}").unwrap();
    assert_eq!(
        prepare(&gateway.url).await["engine"],
        voice::QWEN3_ASR_ENGINE_ID
    );
    let qwen = upload(&gateway.url, Some("1"), true).await;
    assert_eq!(qwen["text"], "qwen", "{qwen}");
    assert_eq!(qwen["engine"], voice::QWEN3_ASR_ENGINE_ID);
    gateway.set_isolated_mode(true);
    assert_eq!(prepare(&gateway.url).await["code"], "ISOLATED_MODE");
    assert_eq!(
        upload(&gateway.url, Some("1"), true).await["code"],
        "ISOLATED_MODE"
    );
    gateway.set_isolated_mode(false);
    assert_eq!(
        fs::read_to_string(runtime.join("runs")).unwrap(),
        "ran\nran\n"
    );
    fs::write(&cli, "#!/bin/sh\necho private-error >&2\nexit 1\n").unwrap();
    let failure = upload(&gateway.url, Some("1"), true).await;
    assert_eq!(failure["code"], "DICTATION_FAILED");
    assert!(!failure.to_string().contains("private-error"));
    assert_eq!(upload(&gateway.url, Some("1"), false).await["ok"], false);
    assert_eq!(upload(&gateway.url, Some("bad"), true).await["ok"], false);
    assert_eq!(hits.load(Ordering::SeqCst), 0);
    assert_eq!(upload(&gateway.url, None, true).await["text"], "ordinary");
    assert_eq!(hits.load(Ordering::SeqCst), 1);
    gateway.shutdown().await;
    server.abort();
}
