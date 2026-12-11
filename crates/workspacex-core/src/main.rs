use workspacex_core::{start_gateway, CoreConfig};

#[tokio::main]
async fn main() {
    let config = CoreConfig::from_env();
    match start_gateway(config).await {
        Ok(handle) => {
            println!(
                "[workspacex-core] listening on {} (desktop + browser gateway ready)",
                handle.url
            );
            let _ = tokio::signal::ctrl_c().await;
            println!("[workspacex-core] shutting down gracefully");
            handle.shutdown().await;
        }
        Err(err) => {
            eprintln!("[workspacex-core] failed to start gateway: {err}");
            std::process::exit(1);
        }
    }
}
