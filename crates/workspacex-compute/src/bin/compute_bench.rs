//! Stress benchmark binary for `workspacex-compute`.
//!
//! Measures real host throughput and latency for:
//! 1. 1,000 sequential & 1,000 concurrent Yrs whiteboard updates + merge latency (ms, ops/sec)
//! 2. 10,000-document x 384-dim hybrid vector + BM25 lexical top-10 search latency (p50/p95/p99 ms)

use serde_json::{json, Map as JsonMap, Value as JsonValue};
use std::hint::black_box;
use std::time::Instant;
use workspacex_compute::vector_search::{HybridSearchIndex, SearchDocument, SearchOptions};
use workspacex_compute::whiteboard_crdt::{merge_updates, WhiteboardDoc};

const CRDT_UPDATE_COUNT: usize = 1_000;
const SEARCH_DOC_COUNT: usize = 10_000;
const EMBEDDING_DIM: usize = 384;
const WARMUP_QUERIES: usize = 20;
const MEASURED_QUERIES: usize = 200;

const VOCAB: &[&str] = &[
    "whiteboard",
    "canvas",
    "fabric",
    "mermaid",
    "diagram",
    "architecture",
    "rust",
    "crdt",
    "yrs",
    "yjs",
    "merge",
    "vector",
    "embedding",
    "lexical",
    "bm25",
    "fusion",
    "rrf",
    "workspace",
    "project",
    "meeting",
    "transcript",
    "research",
    "interview",
    "survey",
    "artifact",
    "governance",
    "agent",
    "skill",
    "runtime",
    "mcp",
    "protocol",
    "gateway",
    "latency",
    "throughput",
    "benchmark",
    "snapshot",
    "collaboration",
    "sync",
    "delta",
    "offline",
    "local",
    "desktop",
    "tauri",
    "sqlite",
    "index",
    "query",
    "ranking",
    "knowledge",
];

struct SplitMix64(u64);

impl SplitMix64 {
    fn new(seed: u64) -> Self {
        Self(seed)
    }

    #[inline]
    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    #[inline]
    fn next_f32_signed(&mut self) -> f32 {
        let bits = (self.next_u64() >> 40) as u32;
        (bits as f32 / (1u32 << 24) as f32) * 2.0 - 1.0
    }

    #[inline]
    fn next_usize(&mut self, bound: usize) -> usize {
        (self.next_u64() as usize) % bound
    }
}

fn json_obj(val: JsonValue) -> JsonMap<String, JsonValue> {
    match val {
        JsonValue::Object(map) => map,
        _ => unreachable!(),
    }
}

fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn bench_yrs_whiteboard() {
    // 1A. Sequential: 1,000 incremental updates generated & applied to a replica.
    let mut writer = WhiteboardDoc::with_client_id(1);
    let mut replica = WhiteboardDoc::with_client_id(2);

    let seq_start = Instant::now();
    for i in 0..CRDT_UPDATE_COUNT {
        let update = writer.upsert_element(
            &format!("el-{i}"),
            &json_obj(json!({
                "type": "sticky_note",
                "x": (i * 17) % 2400,
                "y": (i * 31) % 1600,
                "text": format!("Note #{i}"),
                "color": "#FFE066"
            })),
        );
        replica
            .apply_update(&update)
            .expect("sequential apply_update");
    }
    let seq_elapsed = seq_start.elapsed();
    let seq_ms = seq_elapsed.as_secs_f64() * 1_000.0;
    let seq_ops_sec = CRDT_UPDATE_COUNT as f64 / seq_elapsed.as_secs_f64();
    assert_eq!(replica.element_count() as usize, CRDT_UPDATE_COUNT);

    // 1B. Concurrent: 1,000 concurrent peer updates merged via `merge_updates` and applied.
    let mut concurrent_updates: Vec<Vec<u8>> = Vec::with_capacity(CRDT_UPDATE_COUNT);
    for i in 0..CRDT_UPDATE_COUNT {
        let mut peer = WhiteboardDoc::with_client_id(1_000 + i as u64);
        let update = peer.upsert_element(
            &format!("peer-el-{i}"),
            &json_obj(json!({
                "type": "rectangle",
                "x": i * 10,
                "y": i * 5,
                "width": 160,
                "height": 90
            })),
        );
        concurrent_updates.push(update);
    }

    let update_slices: Vec<&[u8]> = concurrent_updates.iter().map(Vec::as_slice).collect();
    let merge_start = Instant::now();
    let merged_bin = merge_updates(&update_slices).expect("merge_updates");
    let merge_elapsed = merge_start.elapsed();

    let apply_start = Instant::now();
    let mut merged_doc = WhiteboardDoc::with_client_id(99_999);
    merged_doc
        .apply_update(&merged_bin)
        .expect("apply merged binary");
    let apply_elapsed = apply_start.elapsed();

    assert_eq!(merged_doc.element_count() as usize, CRDT_UPDATE_COUNT);
    black_box(merged_doc.state_vector());

    let merge_ms = merge_elapsed.as_secs_f64() * 1_000.0;
    let apply_ms = apply_elapsed.as_secs_f64() * 1_000.0;
    let total_concurrent_ms = merge_ms + apply_ms;
    let merge_ops_sec = CRDT_UPDATE_COUNT as f64 / merge_elapsed.as_secs_f64();

    println!("=== 1. Yrs (Yjs CRDT) Whiteboard Benchmark ({CRDT_UPDATE_COUNT} updates) ===");
    println!(
        "  Sequential generate+apply : {seq_ms:.2} ms ({seq_ops_sec:.0} ops/sec, {:.2} us/op)",
        (seq_ms * 1_000.0) / CRDT_UPDATE_COUNT as f64
    );
    println!(
        "  Concurrent merge_updates  : {merge_ms:.2} ms ({merge_ops_sec:.0} updates/sec, merged_bytes={})",
        merged_bin.len()
    );
    println!(
        "  Apply merged update       : {apply_ms:.2} ms (total merge+apply: {total_concurrent_ms:.2} ms, elements={})",
        merged_doc.element_count()
    );
}

fn bench_hybrid_vector_search() {
    let mut rng = SplitMix64::new(0x574F_524B_5350_4143);
    let mut index =
        HybridSearchIndex::with_capacity(EMBEDDING_DIM, SEARCH_DOC_COUNT).expect("init index");

    let build_start = Instant::now();
    for i in 0..SEARCH_DOC_COUNT {
        let mut emb = Vec::with_capacity(EMBEDDING_DIM);
        for _ in 0..EMBEDDING_DIM {
            emb.push(rng.next_f32_signed());
        }

        // Compose a realistic 16-token document snippet from domain vocabulary.
        let mut text = String::with_capacity(140);
        for w in 0..16 {
            if w > 0 {
                text.push(' ');
            }
            text.push_str(VOCAB[rng.next_usize(VOCAB.len())]);
        }

        index
            .upsert(SearchDocument {
                id: format!("doc-{i:05}"),
                text,
                embedding: emb,
                metadata: json!({ "workspace": format!("ws-{}", i % 16), "seq": i }),
            })
            .expect("upsert doc");
    }
    let build_ms = build_start.elapsed().as_secs_f64() * 1_000.0;

    // Pre-generate deterministic query embeddings & texts.
    let total_queries = WARMUP_QUERIES + MEASURED_QUERIES;
    let mut queries: Vec<(String, Vec<f32>)> = Vec::with_capacity(total_queries);
    for _ in 0..total_queries {
        let mut q_emb = Vec::with_capacity(EMBEDDING_DIM);
        for _ in 0..EMBEDDING_DIM {
            q_emb.push(rng.next_f32_signed());
        }
        let q_text = format!(
            "{} {} {}",
            VOCAB[rng.next_usize(VOCAB.len())],
            VOCAB[rng.next_usize(VOCAB.len())],
            VOCAB[rng.next_usize(VOCAB.len())]
        );
        queries.push((q_text, q_emb));
    }

    let opts = SearchOptions {
        top_k: 10,
        ..Default::default()
    };

    // Warm-up.
    for (q_text, q_emb) in queries.iter().take(WARMUP_QUERIES) {
        let hits = index
            .search(q_text, Some(q_emb.as_slice()), &opts)
            .expect("warmup search");
        black_box(hits);
    }

    // Measured queries.
    let mut latencies_ms: Vec<f64> = Vec::with_capacity(MEASURED_QUERIES);
    for (q_text, q_emb) in queries.iter().skip(WARMUP_QUERIES) {
        let t0 = Instant::now();
        let hits = index
            .search(q_text, Some(q_emb.as_slice()), &opts)
            .expect("measured search");
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1_000.0;
        assert_eq!(hits.len(), 10);
        black_box(hits);
        latencies_ms.push(elapsed_ms);
    }

    latencies_ms.sort_by(|a, b| a.total_cmp(b));
    let sum_ms: f64 = latencies_ms.iter().sum();
    let mean_ms = sum_ms / latencies_ms.len() as f64;
    let min_ms = latencies_ms[0];
    let p50_ms = percentile(&latencies_ms, 0.50);
    let p95_ms = percentile(&latencies_ms, 0.95);
    let p99_ms = percentile(&latencies_ms, 0.99);
    let max_ms = *latencies_ms.last().unwrap();
    let qps = 1_000.0 / mean_ms;

    println!();
    println!(
        "=== 2. Hybrid Vector + Lexical Search Benchmark ({SEARCH_DOC_COUNT} docs x {EMBEDDING_DIM}-dim, top-10, {MEASURED_QUERIES} queries) ==="
    );
    println!("  Index build time          : {build_ms:.2} ms ({SEARCH_DOC_COUNT} docs)");
    println!("  Query latency min / mean  : {min_ms:.3} ms / {mean_ms:.3} ms ({qps:.1} QPS)");
    println!("  Query latency p50 / p95   : {p50_ms:.3} ms / {p95_ms:.3} ms");
    println!("  Query latency p99 / max   : {p99_ms:.3} ms / {max_ms:.3} ms");
}

fn main() {
    println!("WorkspaceX Rust Compute Engine Stress Benchmark");
    println!("-----------------------------------------------");
    bench_yrs_whiteboard();
    bench_hybrid_vector_search();
}
