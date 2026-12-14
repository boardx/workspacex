//! Local Hybrid Vector + Lexical Search Engine.
//!
//! Combines:
//! - Pre-normalized contiguous `f32` batch cosine similarity (auto-vectorized dot product)
//! - Okapi BM25 lexical scoring over an in-memory inverted index
//! - Reciprocal Rank Fusion (RRF) combining vector & lexical rankings
//! - Bounded top-k selection using a min-heap (`BinaryHeap`)

use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};
use thiserror::Error;

const BM25_K1: f32 = 1.5;
const BM25_B: f32 = 0.75;

/// Errors returned by [`HybridSearchIndex`].
#[derive(Debug, Error, PartialEq, Eq)]
pub enum SearchError {
    /// Index was initialized with zero embedding dimensions.
    #[error("embedding dimension must be greater than 0")]
    InvalidDimension,

    /// A document or query embedding did not match the index's configured dimension.
    #[error("embedding dimension mismatch: expected {expected}, got {actual}")]
    DimensionMismatch { expected: usize, actual: usize },
}

/// Input document for [`HybridSearchIndex::upsert`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchDocument {
    pub id: String,
    pub text: String,
    pub embedding: Vec<f32>,
    #[serde(default)]
    pub metadata: JsonValue,
}

/// Options controlling hybrid vector + lexical search and RRF fusion.
#[derive(Debug, Clone)]
pub struct SearchOptions {
    /// Maximum number of results to return.
    pub top_k: usize,
    /// Reciprocal Rank Fusion smoothing constant (standard default: `60.0`).
    pub rrf_k: f32,
    /// Weight applied to the vector similarity RRF term.
    pub vector_weight: f32,
    /// Weight applied to the lexical BM25 RRF term.
    pub lexical_weight: f32,
    /// Per-modality candidate pool multiplier (`pool = max(top_k * candidate_multiplier, 100)`).
    pub candidate_multiplier: usize,
}

impl Default for SearchOptions {
    fn default() -> Self {
        Self {
            top_k: 10,
            rrf_k: 60.0,
            vector_weight: 1.0,
            lexical_weight: 1.0,
            candidate_multiplier: 10,
        }
    }
}

/// A single ranked hybrid search result.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub id: String,
    /// Final fused Reciprocal Rank Fusion score.
    pub score: f32,
    /// Raw cosine similarity in `[-1.0, 1.0]`.
    pub vector_score: f32,
    /// Raw Okapi BM25 lexical score (`>= 0.0`).
    pub lexical_score: f32,
    pub metadata: JsonValue,
}

#[derive(Debug, Clone)]
struct StoredDoc {
    uid: u32,
    id: String,
    text: String,
    metadata: JsonValue,
    doc_len: u32,
    term_freqs: HashMap<String, u32>,
}

/// In-memory hybrid vector + BM25 lexical search index with O(1) swap-remove deletion
/// and cache-friendly contiguous pre-normalized embedding storage.
pub struct HybridSearchIndex {
    dim: usize,
    next_uid: u32,
    /// Dense array of active documents; slot `i` owns `embeddings[i*dim..(i+1)*dim]`.
    docs: Vec<StoredDoc>,
    /// Contiguous flat array of L2-normalized document embeddings.
    embeddings: Vec<f32>,
    /// External document ID -> dense slot index.
    id_to_slot: HashMap<String, usize>,
    /// Monotonic internal `uid` -> current dense slot index (`None` if deleted).
    uid_to_slot: Vec<Option<usize>>,
    /// Inverted index: term -> (`doc_uid` -> term frequency).
    postings: HashMap<String, HashMap<u32, u32>>,
    /// Sum of token lengths across all active documents (for BM25 `avgdl`).
    total_doc_len: u64,
}

impl HybridSearchIndex {
    /// Create a new empty hybrid search index for vectors of dimension `dim`.
    pub fn new(dim: usize) -> Result<Self, SearchError> {
        if dim == 0 {
            return Err(SearchError::InvalidDimension);
        }
        Ok(Self {
            dim,
            next_uid: 0,
            docs: Vec::new(),
            embeddings: Vec::new(),
            id_to_slot: HashMap::new(),
            uid_to_slot: Vec::new(),
            postings: HashMap::new(),
            total_doc_len: 0,
        })
    }

    /// Create a new empty index with pre-allocated capacity for `capacity` documents.
    pub fn with_capacity(dim: usize, capacity: usize) -> Result<Self, SearchError> {
        if dim == 0 {
            return Err(SearchError::InvalidDimension);
        }
        Ok(Self {
            dim,
            next_uid: 0,
            docs: Vec::with_capacity(capacity),
            embeddings: Vec::with_capacity(capacity * dim),
            id_to_slot: HashMap::with_capacity(capacity),
            uid_to_slot: Vec::with_capacity(capacity),
            postings: HashMap::new(),
            total_doc_len: 0,
        })
    }

    /// Configured vector embedding dimension.
    pub fn dim(&self) -> usize {
        self.dim
    }

    /// Number of active documents currently stored in the index.
    pub fn len(&self) -> usize {
        self.docs.len()
    }

    /// Returns `true` if the index contains no documents.
    pub fn is_empty(&self) -> bool {
        self.docs.is_empty()
    }

    /// Look up a document's text and metadata by ID.
    pub fn get(&self, id: &str) -> Option<(&str, &JsonValue)> {
        let &slot = self.id_to_slot.get(id)?;
        let doc = &self.docs[slot];
        Some((doc.text.as_str(), &doc.metadata))
    }

    /// Insert a new document or update an existing document with the same `id`.
    ///
    /// Embeddings are pre-normalized to unit L2 length on ingestion.
    pub fn upsert(&mut self, doc: SearchDocument) -> Result<(), SearchError> {
        if doc.embedding.len() != self.dim {
            return Err(SearchError::DimensionMismatch {
                expected: self.dim,
                actual: doc.embedding.len(),
            });
        }

        let normalized = normalize_l2(&doc.embedding);
        let (term_freqs, doc_len) = tokenize_and_count(&doc.text);

        if let Some(&slot) = self.id_to_slot.get(&doc.id) {
            // Remove old lexical postings and adjust total_doc_len.
            let old_uid = self.docs[slot].uid;
            let old_len = self.docs[slot].doc_len;
            let old_terms: Vec<String> = self.docs[slot].term_freqs.keys().cloned().collect();
            for term in old_terms {
                self.remove_posting(&term, old_uid);
            }
            self.total_doc_len = self.total_doc_len.saturating_sub(u64::from(old_len));

            // Add new postings under the same uid.
            for (term, &tf) in &term_freqs {
                self.postings
                    .entry(term.clone())
                    .or_default()
                    .insert(old_uid, tf);
            }
            self.total_doc_len += u64::from(doc_len);

            // Overwrite contiguous embedding slice in place.
            let offset = slot * self.dim;
            self.embeddings[offset..offset + self.dim].copy_from_slice(&normalized);

            self.docs[slot] = StoredDoc {
                uid: old_uid,
                id: doc.id,
                text: doc.text,
                metadata: doc.metadata,
                doc_len,
                term_freqs,
            };
        } else {
            let uid = self.next_uid;
            self.next_uid += 1;
            let slot = self.docs.len();

            for (term, &tf) in &term_freqs {
                self.postings
                    .entry(term.clone())
                    .or_default()
                    .insert(uid, tf);
            }
            self.total_doc_len += u64::from(doc_len);
            self.embeddings.extend_from_slice(&normalized);
            self.id_to_slot.insert(doc.id.clone(), slot);
            self.uid_to_slot.push(Some(slot));
            self.docs.push(StoredDoc {
                uid,
                id: doc.id,
                text: doc.text,
                metadata: doc.metadata,
                doc_len,
                term_freqs,
            });
        }

        Ok(())
    }

    /// Delete a document by `id`. Returns `true` if the document existed and was removed.
    pub fn delete(&mut self, id: &str) -> bool {
        let Some(slot) = self.id_to_slot.remove(id) else {
            return false;
        };

        let removed = self.docs.swap_remove(slot);
        self.uid_to_slot[removed.uid as usize] = None;
        self.total_doc_len = self.total_doc_len.saturating_sub(u64::from(removed.doc_len));
        for term in removed.term_freqs.keys() {
            self.remove_posting(term, removed.uid);
        }

        // Swap-remove the contiguous embedding block.
        let last_slot = self.docs.len(); // already decremented by swap_remove
        if slot < last_slot {
            let dst_start = slot * self.dim;
            let src_start = last_slot * self.dim;
            self.embeddings
                .copy_within(src_start..src_start + self.dim, dst_start);

            let moved_doc = &self.docs[slot];
            self.id_to_slot.insert(moved_doc.id.clone(), slot);
            self.uid_to_slot[moved_doc.uid as usize] = Some(slot);
        }
        self.embeddings.truncate(last_slot * self.dim);

        true
    }

    fn remove_posting(&mut self, term: &str, uid: u32) {
        if let Some(map) = self.postings.get_mut(term) {
            map.remove(&uid);
            if map.is_empty() {
                self.postings.remove(term);
            }
        }
    }

    /// Execute a hybrid vector + BM25 lexical search fused via Reciprocal Rank Fusion (RRF)
    /// with bounded top-k selection.
    pub fn search(
        &self,
        query_text: &str,
        query_embedding: Option<&[f32]>,
        options: &SearchOptions,
    ) -> Result<Vec<SearchHit>, SearchError> {
        if let Some(q_emb) = query_embedding {
            if q_emb.len() != self.dim {
                return Err(SearchError::DimensionMismatch {
                    expected: self.dim,
                    actual: q_emb.len(),
                });
            }
        }

        if self.docs.is_empty() || options.top_k == 0 {
            return Ok(Vec::new());
        }

        let pool_size = options
            .top_k
            .saturating_mul(options.candidate_multiplier.max(1))
            .max(100)
            .min(self.docs.len());

        // 1. Vector top-M via pre-normalized contiguous batch dot product + bounded min-heap.
        let vector_ranked: Vec<(usize, f32)> =
            if let (Some(q_emb), true) = (query_embedding, options.vector_weight > 0.0) {
                let q_norm = normalize_l2(q_emb);
                self.top_m_vector(&q_norm, pool_size)
            } else {
                Vec::new()
            };

        // 2. Lexical top-M via Okapi BM25 over inverted index + bounded min-heap.
        let lexical_ranked: Vec<(usize, f32)> =
            if !query_text.trim().is_empty() && options.lexical_weight > 0.0 {
                self.top_m_bm25(query_text, pool_size)
            } else {
                Vec::new()
            };

        // 3. Reciprocal Rank Fusion (RRF) over union of candidate sets.
        let mut fused: HashMap<usize, (f32, f32, f32)> =
            HashMap::with_capacity(vector_ranked.len() + lexical_ranked.len());

        for (rank_zero_based, &(slot, vec_score)) in vector_ranked.iter().enumerate() {
            let rrf_contrib = options.vector_weight / (options.rrf_k + (rank_zero_based + 1) as f32);
            let entry = fused.entry(slot).or_insert((0.0, 0.0, 0.0));
            entry.0 += rrf_contrib;
            entry.1 = vec_score;
        }

        for (rank_zero_based, &(slot, lex_score)) in lexical_ranked.iter().enumerate() {
            let rrf_contrib =
                options.lexical_weight / (options.rrf_k + (rank_zero_based + 1) as f32);
            let entry = fused.entry(slot).or_insert((0.0, 0.0, 0.0));
            entry.0 += rrf_contrib;
            entry.2 = lex_score;
        }

        // 4. Bounded top-k selection using a min-heap.
        let mut heap: BinaryHeap<FusedHeapItem<'_>> = BinaryHeap::with_capacity(options.top_k + 1);
        for (slot, (rrf_score, vec_score, lex_score)) in fused {
            let item = FusedHeapItem {
                rrf_score,
                vec_score,
                lex_score,
                id: self.docs[slot].id.as_str(),
                slot,
            };
            if heap.len() < options.top_k {
                heap.push(item);
            } else if let Some(worst) = heap.peek() {
                // Min-heap: `item` is better than `worst` when `item < worst` in min-heap order.
                if item < *worst {
                    heap.pop();
                    heap.push(item);
                }
            }
        }

        // Drain and sort best-first (descending score, deterministic tie-break by id ASC).
        let mut top_items: Vec<FusedHeapItem<'_>> = heap.into_vec();
        top_items.sort_unstable_by(|a, b| {
            cmp_f32_desc(a.rrf_score, b.rrf_score)
                .then_with(|| cmp_f32_desc(a.vec_score, b.vec_score))
                .then_with(|| cmp_f32_desc(a.lex_score, b.lex_score))
                .then_with(|| a.id.cmp(b.id))
        });

        Ok(top_items
            .into_iter()
            .map(|item| SearchHit {
                id: self.docs[item.slot].id.clone(),
                score: item.rrf_score,
                vector_score: item.vec_score,
                lexical_score: item.lex_score,
                metadata: self.docs[item.slot].metadata.clone(),
            })
            .collect())
    }

    fn top_m_vector(&self, q_norm: &[f32], m: usize) -> Vec<(usize, f32)> {
        let mut heap: BinaryHeap<SlotScoreMin> = BinaryHeap::with_capacity(m + 1);
        for (slot, doc_emb) in self.embeddings.chunks_exact(self.dim).enumerate() {
            let score = dot_product_unrolled(q_norm, doc_emb);
            let candidate = SlotScoreMin { slot, score };
            if heap.len() < m {
                heap.push(candidate);
            } else if let Some(worst) = heap.peek() {
                if candidate < *worst {
                    heap.pop();
                    heap.push(candidate);
                }
            }
        }
        let mut out: Vec<(usize, f32)> = heap.into_iter().map(|x| (x.slot, x.score)).collect();
        out.sort_unstable_by(|a, b| cmp_f32_desc(a.1, b.1).then_with(|| a.0.cmp(&b.0)));
        out
    }

    fn top_m_bm25(&self, query_text: &str, m: usize) -> Vec<(usize, f32)> {
        let (query_terms, _) = tokenize_and_count(query_text);
        if query_terms.is_empty() {
            return Vec::new();
        }

        let n = self.docs.len() as f32;
        let avg_dl = (self.total_doc_len as f32 / n).max(1.0);

        let mut scores = vec![0.0f32; self.docs.len()];
        let mut touched_slots: Vec<usize> = Vec::new();
        for (term, q_tf) in query_terms {
            let Some(posting_map) = self.postings.get(&term) else {
                continue;
            };
            let df = posting_map.len() as f32;
            let idf = (((n - df + 0.5) / (df + 0.5)) + 1.0).ln();
            let q_weight = q_tf as f32;

            for (&uid, &tf) in posting_map {
                let Some(slot) = self.uid_to_slot[uid as usize] else {
                    continue;
                };
                let doc_len = self.docs[slot].doc_len as f32;
                let tf_f = tf as f32;
                let denom = tf_f + BM25_K1 * (1.0 - BM25_B + BM25_B * (doc_len / avg_dl));
                let term_score = q_weight * idf * (tf_f * (BM25_K1 + 1.0)) / denom;
                if scores[slot] == 0.0 && term_score > 0.0 {
                    touched_slots.push(slot);
                }
                scores[slot] += term_score;
            }
        }

        let mut heap: BinaryHeap<SlotScoreMin> = BinaryHeap::with_capacity(m + 1);
        for slot in touched_slots {
            let score = scores[slot];
            let candidate = SlotScoreMin { slot, score };
            if heap.len() < m {
                heap.push(candidate);
            } else if let Some(worst) = heap.peek() {
                if candidate < *worst {
                    heap.pop();
                    heap.push(candidate);
                }
            }
        }
        let mut out: Vec<(usize, f32)> = heap.into_iter().map(|x| (x.slot, x.score)).collect();
        out.sort_unstable_by(|a, b| cmp_f32_desc(a.1, b.1).then_with(|| a.0.cmp(&b.0)));
        out
    }
}

/// Normalize a vector to unit L2 length. Zero vectors remain zero.
pub fn normalize_l2(v: &[f32]) -> Vec<f32> {
    let norm_sq: f32 = dot_product_unrolled(v, v);
    if norm_sq <= f32::EPSILON {
        return vec![0.0; v.len()];
    }
    let inv_norm = norm_sq.sqrt().recip();
    v.iter().map(|&x| x * inv_norm).collect()
}

/// 8-way unrolled dot product encouraging LLVM SIMD auto-vectorization (NEON / AVX2).
#[inline]
pub fn dot_product_unrolled(a: &[f32], b: &[f32]) -> f32 {
    debug_assert_eq!(a.len(), b.len());
    let mut s0 = 0.0f32;
    let mut s1 = 0.0f32;
    let mut s2 = 0.0f32;
    let mut s3 = 0.0f32;
    let mut s4 = 0.0f32;
    let mut s5 = 0.0f32;
    let mut s6 = 0.0f32;
    let mut s7 = 0.0f32;

    let (chunks_a, rem_a) = a.as_chunks::<8>();
    let (chunks_b, rem_b) = b.as_chunks::<8>();
    for (ca, cb) in chunks_a.iter().zip(chunks_b.iter()) {
        s0 += ca[0] * cb[0];
        s1 += ca[1] * cb[1];
        s2 += ca[2] * cb[2];
        s3 += ca[3] * cb[3];
        s4 += ca[4] * cb[4];
        s5 += ca[5] * cb[5];
        s6 += ca[6] * cb[6];
        s7 += ca[7] * cb[7];
    }

    let mut rem = 0.0f32;
    for (&xa, &xb) in rem_a.iter().zip(rem_b.iter()) {
        rem += xa * xb;
    }

    ((s0 + s1) + (s2 + s3)) + ((s4 + s5) + (s6 + s7)) + rem
}

fn tokenize_and_count(text: &str) -> (HashMap<String, u32>, u32) {
    let mut freqs: HashMap<String, u32> = HashMap::new();
    let mut total = 0u32;
    for raw in text.split(|c: char| !c.is_alphanumeric()) {
        if raw.is_empty() {
            continue;
        }
        let token = raw.to_lowercase();
        *freqs.entry(token).or_insert(0) += 1;
        total += 1;
    }
    (freqs, total)
}

#[inline]
fn cmp_f32_desc(a: f32, b: f32) -> Ordering {
    b.total_cmp(&a)
}

/// Min-heap wrapper: the *lowest* score sits at the top of `BinaryHeap` so it can be
/// evicted in O(log k) when a better candidate arrives.
#[derive(Copy, Clone, Debug)]
struct SlotScoreMin {
    slot: usize,
    score: f32,
}

impl PartialEq for SlotScoreMin {
    fn eq(&self, other: &Self) -> bool {
        self.slot == other.slot && self.score.to_bits() == other.score.to_bits()
    }
}
impl Eq for SlotScoreMin {}

impl PartialOrd for SlotScoreMin {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for SlotScoreMin {
    fn cmp(&self, other: &Self) -> Ordering {
        // Reversed ordering so `BinaryHeap` (a max-heap) pops the worst (smallest score) item.
        other
            .score
            .total_cmp(&self.score)
            .then_with(|| self.slot.cmp(&other.slot))
    }
}

#[derive(Copy, Clone, Debug)]
struct FusedHeapItem<'a> {
    rrf_score: f32,
    vec_score: f32,
    lex_score: f32,
    id: &'a str,
    slot: usize,
}

impl PartialEq for FusedHeapItem<'_> {
    fn eq(&self, other: &Self) -> bool {
        self.slot == other.slot
            && self.rrf_score.to_bits() == other.rrf_score.to_bits()
            && self.vec_score.to_bits() == other.vec_score.to_bits()
            && self.lex_score.to_bits() == other.lex_score.to_bits()
            && self.id == other.id
    }
}
impl Eq for FusedHeapItem<'_> {}

impl PartialOrd for FusedHeapItem<'_> {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for FusedHeapItem<'_> {
    fn cmp(&self, other: &Self) -> Ordering {
        // Reversed ordering: worst item (smallest rrf_score) is "greatest" in BinaryHeap.
        other
            .rrf_score
            .total_cmp(&self.rrf_score)
            .then_with(|| other.vec_score.total_cmp(&self.vec_score))
            .then_with(|| other.lex_score.total_cmp(&self.lex_score))
            .then_with(|| self.id.cmp(other.id))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn crud_upsert_update_delete_lifecycle() {
        let mut idx = HybridSearchIndex::new(4).expect("valid dim");
        idx.upsert(SearchDocument {
            id: "doc-1".into(),
            text: "rust crdt whiteboard engine".into(),
            embedding: vec![1.0, 0.0, 0.0, 0.0],
            metadata: json!({"kind": "note"}),
        })
        .expect("insert doc-1");
        idx.upsert(SearchDocument {
            id: "doc-2".into(),
            text: "typescript react frontend".into(),
            embedding: vec![0.0, 1.0, 0.0, 0.0],
            metadata: json!({"kind": "spec"}),
        })
        .expect("insert doc-2");

        assert_eq!(idx.len(), 2);
        assert_eq!(idx.get("doc-1").unwrap().1, &json!({"kind": "note"}));

        // Update doc-1 in place.
        idx.upsert(SearchDocument {
            id: "doc-1".into(),
            text: "updated rust vector search".into(),
            embedding: vec![0.0, 0.0, 1.0, 0.0],
            metadata: json!({"kind": "updated"}),
        })
        .expect("update doc-1");
        assert_eq!(idx.len(), 2);
        assert_eq!(idx.get("doc-1").unwrap().1, &json!({"kind": "updated"}));

        // Delete doc-1 and confirm swap-remove keeps doc-2 searchable.
        assert!(idx.delete("doc-1"));
        assert!(!idx.delete("doc-1"));
        assert_eq!(idx.len(), 1);
        assert!(idx.get("doc-1").is_none());

        let hits = idx
            .search(
                "typescript",
                Some(&[0.0, 1.0, 0.0, 0.0]),
                &SearchOptions::default(),
            )
            .expect("search");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "doc-2");
    }

    #[test]
    fn hybrid_rrf_beats_single_modality_matches() {
        let mut idx = HybridSearchIndex::new(4).expect("valid dim");
        // Doc A: strong vector match, weak lexical match.
        idx.upsert(SearchDocument {
            id: "vec-only".into(),
            text: "completely unrelated culinary recipe".into(),
            embedding: vec![0.99, 0.1, 0.0, 0.0],
            metadata: json!({"tag": "vec"}),
        })
        .unwrap();
        // Doc B: strong lexical match, orthogonal vector.
        idx.upsert(SearchDocument {
            id: "lex-only".into(),
            text: "whiteboard crdt merge latency benchmark".into(),
            embedding: vec![0.0, 0.0, 1.0, 0.0],
            metadata: json!({"tag": "lex"}),
        })
        .unwrap();
        // Doc C: strong in BOTH vector and lexical -> RRF must rank it #1.
        idx.upsert(SearchDocument {
            id: "hybrid-winner".into(),
            text: "whiteboard crdt merge engine".into(),
            embedding: vec![0.95, 0.15, 0.0, 0.0],
            metadata: json!({"tag": "both"}),
        })
        .unwrap();

        let hits = idx
            .search(
                "whiteboard crdt merge",
                Some(&[1.0, 0.0, 0.0, 0.0]),
                &SearchOptions {
                    top_k: 3,
                    ..Default::default()
                },
            )
            .expect("hybrid search");

        assert_eq!(hits.len(), 3);
        assert_eq!(hits[0].id, "hybrid-winner");
        assert!(hits[0].vector_score > 0.9);
        assert!(hits[0].lexical_score > 0.0);
        assert!(hits[0].score > hits[1].score);
    }

    #[test]
    fn bounded_top_k_and_dimension_mismatch_checks() {
        let mut idx = HybridSearchIndex::new(3).expect("valid dim");
        assert_eq!(
            idx.upsert(SearchDocument {
                id: "bad".into(),
                text: "bad dim".into(),
                embedding: vec![1.0, 2.0],
                metadata: JsonValue::Null,
            }),
            Err(SearchError::DimensionMismatch {
                expected: 3,
                actual: 2
            })
        );

        for i in 0..50 {
            idx.upsert(SearchDocument {
                id: format!("d-{i:02}"),
                text: format!("workspace document number {i} search"),
                embedding: vec![(i as f32 + 1.0), 1.0, 0.5],
                metadata: json!({"idx": i}),
            })
            .unwrap();
        }

        let hits = idx
            .search(
                "workspace search",
                Some(&[1.0, 0.0, 0.0]),
                &SearchOptions {
                    top_k: 5,
                    ..Default::default()
                },
            )
            .expect("top-5 search");
        assert_eq!(hits.len(), 5);
        for pair in hits.windows(2) {
            assert!(pair[0].score >= pair[1].score);
        }
    }
}
