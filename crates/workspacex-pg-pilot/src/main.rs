//! Entrypoint for `workspacex-pg-pilot` read-only Rust service.
//!
//! Environment variables:
//! - `DATABASE_URL`: PostgreSQL connection string (required)
//! - `PORT`: TCP port to listen on (default `4101`)
//! - `PG_LOCAL_ROLE`: optional PostgreSQL role for `SET LOCAL ROLE` (e.g. `app_rw`)

use std::net::SocketAddr;
use std::sync::Arc;

use sqlx::postgres::PgPoolOptions;
use tokio::net::TcpListener;
use workspacex_pg_pilot::http::{router, AppState, DevTokenResolver};
use workspacex_pg_pilot::pg_repo::PgTemplateRepo;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let database_url =
        std::env::var("DATABASE_URL").expect("DATABASE_URL environment variable is required");
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4101);
    let local_role = std::env::var("PG_LOCAL_ROLE").ok().filter(|s| !s.is_empty());

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&database_url)
        .await?;

    let repo = match local_role {
        Some(role) => PgTemplateRepo::with_local_role(pool, role),
        None => PgTemplateRepo::new(pool),
    };

    let state = AppState {
        repo: Arc::new(repo),
        resolver: Arc::new(DevTokenResolver),
    };

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = TcpListener::bind(addr).await?;
    eprintln!("workspacex-pg-pilot listening on http://{addr}");
    axum::serve(listener, router(state)).await?;
    Ok(())
}
