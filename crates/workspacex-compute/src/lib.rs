//! WorkspaceX Rust Compute Engine (`workspacex-compute`).
//!
//! Unifies two local compute primitives for WorkspaceX:
//! - [`whiteboard_crdt`]: Yrs (Yjs v1 CRDT) whiteboard document & concurrent merge engine.
//! - [`vector_search`]: Pre-normalized batch cosine similarity + Okapi BM25 lexical search
//!   with Reciprocal Rank Fusion (RRF) and bounded top-k selection.

pub mod vector_search;
pub mod whiteboard_crdt;
