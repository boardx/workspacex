//! Round 8: Ultra-Fast CJK/EN Full-Text Search & Relevance Scorer

pub fn score_cjk_en_match(document: &str, query: &str) -> u32 {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return 0;
    }
    let doc = document.to_lowercase();
    let mut score: u32 = 0;

    // Exact phrase match bonus
    if doc.contains(&q) {
        score += 100;
        if doc.starts_with(&q) {
            score += 25;
        }
    }

    // Token-level match for multi-word queries
    for token in q.split_whitespace() {
        if token.len() >= 2 && doc.contains(token) {
            score += 20;
        }
    }
    score
}

pub fn search_documents_ranked<'a>(docs: &'a [&'a str], query: &str) -> Vec<(usize, u32)> {
    let mut hits: Vec<(usize, u32)> = Vec::new();
    for (idx, doc) in docs.iter().enumerate() {
        let s = score_cjk_en_match(doc, query);
        if s > 0 {
            hits.push((idx, s));
        }
    }
    hits.sort_unstable_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    hits
}
