use std::{env, path::PathBuf, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=renderer");
    let status = Command::new(env::var_os("RUSTC").expect("Cargo rustc"))
        .args([
            "--target",
            "wasm32-unknown-unknown",
            "--edition=2021",
            "--crate-type=cdylib",
            "-O",
            "-C",
            "panic=abort",
            "-C",
            "strip=symbols",
            "renderer/lib.rs",
            "-o",
        ])
        .arg(PathBuf::from(env::var_os("OUT_DIR").expect("Cargo output")).join("space.wasm"))
        .status()
        .expect("run rustc");
    assert!(
        status.success(),
        "Install the browser renderer target with rustup target add wasm32-unknown-unknown"
    );
}
