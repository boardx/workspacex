//! Pure-Rust PDF (FlateDecode + ToUnicode CMap + BT/ET text extraction) and structured
//! text document parser + attachment prompt grounding for `workspacex-core` streaming chat.

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

pub const MAX_ATTACHMENT_CHARS: usize = 24_000;
const MAX_INFLATED_STREAM_BYTES: usize = 16 * 1024 * 1024;

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct ExtractedDocument {
    pub filename: String,
    pub mime: String,
    pub bytes: usize,
    pub page_count: Option<usize>,
    pub char_count: usize,
    pub truncated: bool,
    pub is_scanned_pdf: bool,
    pub extracted_text: String,
}

/* ── Pure-Rust RFC 1950 (zlib) + RFC 1951 (DEFLATE) Decompressor ── */

struct BitReader<'a> {
    data: &'a [u8],
    byte_pos: usize,
    bit_pos: u8,
}

impl<'a> BitReader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self {
            data,
            byte_pos: 0,
            bit_pos: 0,
        }
    }

    fn read_bit(&mut self) -> Option<u32> {
        if self.byte_pos >= self.data.len() {
            return None;
        }
        let bit = ((self.data[self.byte_pos] >> self.bit_pos) & 1) as u32;
        self.bit_pos += 1;
        if self.bit_pos == 8 {
            self.bit_pos = 0;
            self.byte_pos += 1;
        }
        Some(bit)
    }

    fn read_bits(&mut self, count: u8) -> Option<u32> {
        let mut val = 0u32;
        for i in 0..count {
            val |= self.read_bit()? << i;
        }
        Some(val)
    }

    fn align_to_byte(&mut self) {
        if self.bit_pos != 0 {
            self.bit_pos = 0;
            self.byte_pos += 1;
        }
    }

    fn read_u16_le(&mut self) -> Option<u16> {
        self.align_to_byte();
        if self.byte_pos + 2 > self.data.len() {
            return None;
        }
        let lo = self.data[self.byte_pos] as u16;
        let hi = self.data[self.byte_pos + 1] as u16;
        self.byte_pos += 2;
        Some(lo | (hi << 8))
    }

    fn read_exact_bytes(&mut self, len: usize) -> Option<&'a [u8]> {
        self.align_to_byte();
        if self.byte_pos + len > self.data.len() {
            return None;
        }
        let slice = &self.data[self.byte_pos..self.byte_pos + len];
        self.byte_pos += len;
        Some(slice)
    }
}

struct HuffmanTree {
    counts: [u16; 16],
    symbols: Vec<u16>,
    max_bits: u8,
}

impl HuffmanTree {
    fn from_lengths(lengths: &[u8]) -> Option<Self> {
        let mut counts = [0u16; 16];
        let mut max_bits = 0u8;
        let mut total_syms = 0usize;
        for &len in lengths {
            if len > 15 {
                return None;
            }
            if len > 0 {
                counts[len as usize] += 1;
                total_syms += 1;
                if len > max_bits {
                    max_bits = len;
                }
            }
        }
        let mut offsets = [0usize; 16];
        let mut acc = 0usize;
        for bits in 1..=15 {
            offsets[bits] = acc;
            acc += counts[bits] as usize;
        }
        let mut symbols = vec![0u16; total_syms];
        for (sym, &len) in lengths.iter().enumerate() {
            if len > 0 {
                let idx = offsets[len as usize];
                symbols[idx] = sym as u16;
                offsets[len as usize] += 1;
            }
        }
        Some(Self {
            counts,
            symbols,
            max_bits,
        })
    }

    fn decode(&self, reader: &mut BitReader<'_>) -> Option<u16> {
        let mut code = 0i32;
        let mut first = 0i32;
        let mut index = 0usize;
        for len in 1..=self.max_bits as usize {
            code |= reader.read_bit()? as i32;
            let count = self.counts[len] as i32;
            if code - count < first {
                let sym_idx = index + (code - first) as usize;
                return self.symbols.get(sym_idx).copied();
            }
            index += count as usize;
            first = (first + count) << 1;
            code <<= 1;
        }
        None
    }
}

fn fixed_huffman_trees() -> Option<(HuffmanTree, HuffmanTree)> {
    let mut lit_lengths = vec![0u8; 288];
    for l in &mut lit_lengths[0..=143] {
        *l = 8;
    }
    for l in &mut lit_lengths[144..=255] {
        *l = 9;
    }
    for l in &mut lit_lengths[256..=279] {
        *l = 7;
    }
    for l in &mut lit_lengths[280..=287] {
        *l = 8;
    }
    let dist_lengths = vec![5u8; 32];
    Some((
        HuffmanTree::from_lengths(&lit_lengths)?,
        HuffmanTree::from_lengths(&dist_lengths)?,
    ))
}

fn dynamic_huffman_trees(reader: &mut BitReader<'_>) -> Option<(HuffmanTree, HuffmanTree)> {
    let hlit = reader.read_bits(5)? as usize + 257;
    let hdist = reader.read_bits(5)? as usize + 1;
    let hclen = reader.read_bits(4)? as usize + 4;
    const ORDER: [usize; 19] = [
        16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
    ];
    let mut cl_lengths = [0u8; 19];
    for i in 0..hclen {
        cl_lengths[ORDER[i]] = reader.read_bits(3)? as u8;
    }
    let cl_tree = HuffmanTree::from_lengths(&cl_lengths)?;
    let total = hlit + hdist;
    let mut lengths = Vec::with_capacity(total);
    while lengths.len() < total {
        let sym = cl_tree.decode(reader)?;
        match sym {
            0..=15 => lengths.push(sym as u8),
            16 => {
                let prev = *lengths.last()?;
                let repeat = reader.read_bits(2)? as usize + 3;
                for _ in 0..repeat {
                    if lengths.len() < total {
                        lengths.push(prev);
                    }
                }
            }
            17 => {
                let repeat = reader.read_bits(3)? as usize + 3;
                for _ in 0..repeat {
                    if lengths.len() < total {
                        lengths.push(0);
                    }
                }
            }
            18 => {
                let repeat = reader.read_bits(7)? as usize + 11;
                for _ in 0..repeat {
                    if lengths.len() < total {
                        lengths.push(0);
                    }
                }
            }
            _ => return None,
        }
    }
    let lit_tree = HuffmanTree::from_lengths(&lengths[..hlit])?;
    let dist_tree = HuffmanTree::from_lengths(&lengths[hlit..])?;
    Some((lit_tree, dist_tree))
}

pub fn inflate_raw_deflate(input: &[u8]) -> Option<Vec<u8>> {
    const LEN_BASE: [usize; 29] = [
        3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115,
        131, 163, 195, 227, 258,
    ];
    const LEN_EXTRA: [u8; 29] = [
        0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
    ];
    const DIST_BASE: [usize; 30] = [
        1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
        2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
    ];
    const DIST_EXTRA: [u8; 30] = [
        0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12,
        13, 13,
    ];

    let mut reader = BitReader::new(input);
    let mut out = Vec::<u8>::new();
    loop {
        let bfinal = reader.read_bit()?;
        let btype = reader.read_bits(2)?;
        match btype {
            0 => {
                let len = reader.read_u16_le()?;
                let nlen = reader.read_u16_le()?;
                if len != !nlen {
                    return None;
                }
                let bytes = reader.read_exact_bytes(len as usize)?;
                if out.len() + bytes.len() > MAX_INFLATED_STREAM_BYTES {
                    return None;
                }
                out.extend_from_slice(bytes);
            }
            1 | 2 => {
                let (lit_tree, dist_tree) = if btype == 1 {
                    fixed_huffman_trees()?
                } else {
                    dynamic_huffman_trees(&mut reader)?
                };
                loop {
                    let sym = lit_tree.decode(&mut reader)?;
                    if sym < 256 {
                        if out.len() >= MAX_INFLATED_STREAM_BYTES {
                            return None;
                        }
                        out.push(sym as u8);
                    } else if sym == 256 {
                        break;
                    } else {
                        let len_idx = (sym as usize).checked_sub(257)?;
                        if len_idx >= LEN_BASE.len() {
                            return None;
                        }
                        let length =
                            LEN_BASE[len_idx] + reader.read_bits(LEN_EXTRA[len_idx])? as usize;
                        let dist_sym = dist_tree.decode(&mut reader)? as usize;
                        if dist_sym >= DIST_BASE.len() {
                            return None;
                        }
                        let distance = DIST_BASE[dist_sym]
                            + reader.read_bits(DIST_EXTRA[dist_sym])? as usize;
                        if distance == 0
                            || distance > out.len()
                            || out.len() + length > MAX_INFLATED_STREAM_BYTES
                        {
                            return None;
                        }
                        for _ in 0..length {
                            let b = out[out.len() - distance];
                            out.push(b);
                        }
                    }
                }
            }
            _ => return None,
        }
        if bfinal == 1 {
            break;
        }
    }
    Some(out)
}

pub fn inflate_zlib_or_raw(input: &[u8]) -> Option<Vec<u8>> {
    if input.len() >= 2 {
        let cmf = input[0] as u16;
        let flg = input[1] as u16;
        if (cmf & 0x0f) == 8 && ((cmf << 8) + flg) % 31 == 0 {
            let start = if (flg & 0x20) != 0 { 6 } else { 2 };
            if start < input.len() {
                if let Some(decoded) = inflate_raw_deflate(&input[start..]) {
                    return Some(decoded);
                }
            }
        }
    }
    inflate_raw_deflate(input)
}

/* ── PDF ToUnicode CMap & Content Stream Parser ── */

#[derive(Default, Clone)]
struct PdfCMap {
    one_byte: HashMap<u8, String>,
    two_byte: HashMap<u16, String>,
}

impl PdfCMap {
    fn is_empty(&self) -> bool {
        self.one_byte.is_empty() && self.two_byte.is_empty()
    }
}

fn hex_to_bytes(raw: &str) -> Vec<u8> {
    let mut nibbles = Vec::<u8>::with_capacity(raw.len());
    for b in raw.bytes() {
        let val = match b {
            b'0'..=b'9' => b - b'0',
            b'a'..=b'f' => b - b'a' + 10,
            b'A'..=b'F' => b - b'A' + 10,
            _ => continue,
        };
        nibbles.push(val);
    }
    if nibbles.is_empty() {
        return Vec::new();
    }
    if nibbles.len() % 2 == 1 {
        nibbles.push(0);
    }
    nibbles.chunks(2).map(|pair| (pair[0] << 4) | pair[1]).collect()
}

fn decode_utf16be(bytes: &[u8]) -> String {
    let units: Vec<u16> = bytes
        .chunks_exact(2)
        .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
        .filter(|&u| u != 0)
        .collect();
    String::from_utf16_lossy(&units)
}

fn decode_cmap_target_hex(hex_raw: &str) -> String {
    let bytes = hex_to_bytes(hex_raw);
    if bytes.is_empty() {
        String::new()
    } else if bytes.len() == 1 {
        if bytes[0] == 0 {
            String::new()
        } else {
            (bytes[0] as char).to_string()
        }
    } else {
        decode_utf16be(&bytes)
    }
}

fn extract_hex_tokens_in_slice(mut s: &str) -> Vec<&str> {
    let mut out = Vec::new();
    while let Some(lt) = s.find('<') {
        let rest = &s[lt + 1..];
        if let Some(gt) = rest.find('>') {
            out.push(&rest[..gt]);
            s = &rest[gt + 1..];
        } else {
            break;
        }
    }
    out
}

fn parse_to_unicode_cmap(text: &str) -> Option<PdfCMap> {
    if !text.contains("beginbfchar") && !text.contains("beginbfrange") {
        return None;
    }
    let mut cmap = PdfCMap::default();
    let put = |cmap: &mut PdfCMap, code_hex: &str, target: String| {
        if target.is_empty() {
            return;
        }
        let clean: String = code_hex.chars().filter(|c| c.is_ascii_hexdigit()).collect();
        if clean.is_empty() {
            return;
        }
        if clean.len() <= 2 {
            if let Ok(v) = u8::from_str_radix(&clean, 16) {
                cmap.one_byte.insert(v, target);
            }
        } else if clean.len() <= 4 {
            if let Ok(v) = u16::from_str_radix(&clean, 16) {
                cmap.two_byte.insert(v, target);
            }
        }
    };

    let mut cursor = text;
    while let Some(start) = cursor.find("beginbfchar") {
        let after = &cursor[start + "beginbfchar".len()..];
        let Some(end) = after.find("endbfchar") else {
            break;
        };
        let block = &after[..end];
        let hexes = extract_hex_tokens_in_slice(block);
        for pair in hexes.chunks_exact(2) {
            put(&mut cmap, pair[0], decode_cmap_target_hex(pair[1]));
        }
        cursor = &after[end + "endbfchar".len()..];
    }

    let mut cursor = text;
    while let Some(start) = cursor.find("beginbfrange") {
        let after = &cursor[start + "beginbfrange".len()..];
        let Some(end) = after.find("endbfrange") else {
            break;
        };
        let mut block = &after[..end];
        while let Some(lt1) = block.find('<') {
            let r1 = &block[lt1 + 1..];
            let Some(gt1) = r1.find('>') else { break };
            let start_hex = &r1[..gt1];
            let r2_outer = &r1[gt1 + 1..];
            let Some(lt2) = r2_outer.find('<') else { break };
            let r2 = &r2_outer[lt2 + 1..];
            let Some(gt2) = r2.find('>') else { break };
            let end_hex = &r2[..gt2];
            let tail = r2[gt2 + 1..].trim_start();

            let width = start_hex.trim().len();
            let Ok(start_code) = u32::from_str_radix(start_hex.trim(), 16) else {
                block = tail;
                continue;
            };
            let Ok(end_code) = u32::from_str_radix(end_hex.trim(), 16) else {
                block = tail;
                continue;
            };
            let span = end_code.saturating_sub(start_code).min(4096);

            if let Some(after_bracket) = tail.strip_prefix('[') {
                let Some(close_b) = after_bracket.find(']') else {
                    break;
                };
                let items = extract_hex_tokens_in_slice(&after_bracket[..close_b]);
                for (offset, item_hex) in items.into_iter().enumerate() {
                    if offset as u32 > span {
                        break;
                    }
                    let code_str = format!("{:0width$X}", start_code + offset as u32, width = width);
                    put(&mut cmap, &code_str, decode_cmap_target_hex(item_hex));
                }
                block = &after_bracket[close_b + 1..];
            } else if let Some(after_lt) = tail.strip_prefix('<') {
                let Some(gt3) = after_lt.find('>') else {
                    break;
                };
                let dst_hex = &after_lt[..gt3];
                let dst_bytes = hex_to_bytes(dst_hex);
                let base_cp = if dst_bytes.len() >= 2 {
                    u16::from_be_bytes([dst_bytes[0], dst_bytes[1]]) as u32
                } else {
                    dst_bytes.first().copied().unwrap_or(0) as u32
                };
                for offset in 0..=span {
                    if let Some(ch) = char::from_u32(base_cp + offset) {
                        let code_str = format!("{:0width$X}", start_code + offset, width = width);
                        put(&mut cmap, &code_str, ch.to_string());
                    }
                }
                block = &after_lt[gt3 + 1..];
            } else {
                break;
            }
        }
        cursor = &after[end + "endbfrange".len()..];
    }

    if cmap.is_empty() {
        None
    } else {
        Some(cmap)
    }
}

fn decode_pdf_string_bytes(raw: &[u8], cmap: Option<&PdfCMap>, was_hex: bool) -> String {
    if raw.is_empty() {
        return String::new();
    }
    if raw.len() >= 2 && raw[0] == 0xfe && raw[1] == 0xff {
        return decode_utf16be(&raw[2..]);
    }
    if let Some(cm) = cmap {
        if !cm.two_byte.is_empty() && raw.len() >= 2 && raw.len() % 2 == 0 {
            let mut out = String::new();
            let mut hits = 0usize;
            for pair in raw.chunks_exact(2) {
                let code = u16::from_be_bytes([pair[0], pair[1]]);
                if let Some(mapped) = cm.two_byte.get(&code) {
                    out.push_str(mapped);
                    hits += 1;
                } else if (0x20..=0x7e).contains(&code) {
                    out.push(code as u8 as char);
                }
            }
            if hits > 0 {
                return out;
            }
        }
        if !cm.one_byte.is_empty() {
            let mut out = String::new();
            let mut hits = 0usize;
            for &b in raw {
                if let Some(mapped) = cm.one_byte.get(&b) {
                    out.push_str(mapped);
                    hits += 1;
                } else if (0x20..=0x7e).contains(&b) {
                    out.push(b as char);
                }
            }
            if hits > 0 {
                return out;
            }
        }
    }
    if was_hex && raw.len() >= 2 && raw.len() % 2 == 0 {
        let looks_utf16 = raw.chunks_exact(2).any(|p| {
            (p[0] == 0 && (0x20..=0x7e).contains(&p[1])) || (0x30..=0x9f).contains(&p[0])
        });
        if looks_utf16 {
            return decode_utf16be(raw);
        }
    }
    if let Ok(utf8) = std::str::from_utf8(raw) {
        return utf8.to_string();
    }
    raw.iter()
        .filter(|&&b| b >= 0x20 || b == b'\t' || b == b'\n')
        .map(|&b| b as char)
        .collect()
}

fn read_literal_pdf_string(bytes: &[u8], start: usize) -> (Vec<u8>, usize) {
    let mut out = Vec::new();
    let mut depth = 1i32;
    let mut i = start + 1;
    while i < bytes.len() && depth > 0 {
        let b = bytes[i];
        if b == b'\\' {
            i += 1;
            if i >= bytes.len() {
                break;
            }
            match bytes[i] {
                b'n' => {
                    out.push(b'\n');
                    i += 1;
                }
                b'r' => {
                    out.push(b'\r');
                    i += 1;
                }
                b't' => {
                    out.push(b'\t');
                    i += 1;
                }
                b'\r' => {
                    i += 1;
                    if i < bytes.len() && bytes[i] == b'\n' {
                        i += 1;
                    }
                }
                b'\n' => {
                    i += 1;
                }
                b'0'..=b'7' => {
                    let mut val = (bytes[i] - b'0') as u16;
                    i += 1;
                    for _ in 0..2 {
                        if i < bytes.len() && (b'0'..=b'7').contains(&bytes[i]) {
                            val = (val << 3) | ((bytes[i] - b'0') as u16);
                            i += 1;
                        } else {
                            break;
                        }
                    }
                    out.push((val & 0xff) as u8);
                }
                other => {
                    out.push(other);
                    i += 1;
                }
            }
        } else if b == b'(' {
            depth += 1;
            out.push(b);
            i += 1;
        } else if b == b')' {
            depth -= 1;
            if depth > 0 {
                out.push(b);
            }
            i += 1;
        } else {
            out.push(b);
            i += 1;
        }
    }
    (out, i)
}

#[derive(Clone)]
enum ContentTok {
    Str(Vec<u8>, bool),
    Num(f64),
    Arr(Vec<ContentTok>),
    Op(String),
}

fn tokenize_pdf_content(stream: &[u8]) -> Vec<ContentTok> {
    let mut out = Vec::new();
    let mut arr_stack: Vec<Vec<ContentTok>> = Vec::new();
    let push = |tok: ContentTok, stack: &mut Vec<Vec<ContentTok>>, root: &mut Vec<ContentTok>| {
        if let Some(top) = stack.last_mut() {
            top.push(tok);
        } else {
            root.push(tok);
        }
    };

    let mut i = 0usize;
    while i < stream.len() {
        let b = stream[i];
        if b <= b' ' {
            i += 1;
            continue;
        }
        if b == b'%' {
            while i < stream.len() && stream[i] != b'\n' && stream[i] != b'\r' {
                i += 1;
            }
            continue;
        }
        if b == b'(' {
            let (s, next) = read_literal_pdf_string(stream, i);
            push(ContentTok::Str(s, false), &mut arr_stack, &mut out);
            i = next;
            continue;
        }
        if b == b'<' {
            if i + 1 < stream.len() && stream[i + 1] == b'<' {
                let mut depth = 1i32;
                i += 2;
                while i < stream.len() && depth > 0 {
                    if i + 1 < stream.len() && stream[i] == b'<' && stream[i + 1] == b'<' {
                        depth += 1;
                        i += 2;
                    } else if i + 1 < stream.len() && stream[i] == b'>' && stream[i + 1] == b'>' {
                        depth -= 1;
                        i += 2;
                    } else if stream[i] == b'(' {
                        i = read_literal_pdf_string(stream, i).1;
                    } else {
                        i += 1;
                    }
                }
                continue;
            }
            let start = i + 1;
            let mut close = start;
            while close < stream.len() && stream[close] != b'>' {
                close += 1;
            }
            let hex_str = String::from_utf8_lossy(&stream[start..close]);
            push(
                ContentTok::Str(hex_to_bytes(&hex_str), true),
                &mut arr_stack,
                &mut out,
            );
            i = (close + 1).min(stream.len());
            continue;
        }
        if b == b'>' {
            i += 1;
            continue;
        }
        if b == b'[' {
            arr_stack.push(Vec::new());
            i += 1;
            continue;
        }
        if b == b']' {
            if let Some(items) = arr_stack.pop() {
                push(ContentTok::Arr(items), &mut arr_stack, &mut out);
            }
            i += 1;
            continue;
        }
        let start = i;
        i += 1;
        while i < stream.len() && stream[i] > b' ' && !b"()<>[]{}/%".contains(&stream[i]) {
            i += 1;
        }
        let word = String::from_utf8_lossy(&stream[start..i]).to_string();
        if let Ok(num) = word.parse::<f64>() {
            push(ContentTok::Num(num), &mut arr_stack, &mut out);
        } else {
            push(ContentTok::Op(word), &mut arr_stack, &mut out);
        }
    }
    out
}

fn extract_content_stream_text(stream: &[u8], global_cmap: Option<&PdfCMap>) -> String {
    let as_latin1 = String::from_utf8_lossy(stream);
    if !as_latin1.contains("BT")
        || (!as_latin1.contains("Tj") && !as_latin1.contains("TJ") && !as_latin1.contains('\''))
    {
        return String::new();
    }
    let tokens = tokenize_pdf_content(stream);
    let mut args = Vec::<ContentTok>::new();
    let mut out = String::new();
    let push_nl = |buf: &mut String| {
        if !buf.is_empty() && !buf.ends_with('\n') {
            buf.push('\n');
        }
    };

    for tok in tokens {
        match tok {
            ContentTok::Op(op) => {
                match op.as_str() {
                    "BT" | "ET" | "T*" => push_nl(&mut out),
                    "Td" | "TD" => {
                        if args.len() >= 2 {
                            if let ContentTok::Num(ty) = args[args.len() - 1] {
                                if ty.abs() > 0.5 {
                                    push_nl(&mut out);
                                }
                            }
                        }
                    }
                    "Tj" => {
                        if let Some(ContentTok::Str(bytes, was_hex)) = args.last() {
                            out.push_str(&decode_pdf_string_bytes(bytes, global_cmap, *was_hex));
                        }
                    }
                    "'" | "\"" => {
                        push_nl(&mut out);
                        if let Some(ContentTok::Str(bytes, was_hex)) = args.last() {
                            out.push_str(&decode_pdf_string_bytes(bytes, global_cmap, *was_hex));
                        }
                    }
                    "TJ" => {
                        if let Some(ContentTok::Arr(items)) = args.last() {
                            for item in items {
                                match item {
                                    ContentTok::Str(bytes, was_hex) => {
                                        out.push_str(&decode_pdf_string_bytes(
                                            bytes,
                                            global_cmap,
                                            *was_hex,
                                        ));
                                    }
                                    ContentTok::Num(n) if *n < -120.0 => {
                                        if out
                                            .chars()
                                            .last()
                                            .is_some_and(|c| c.is_ascii_alphanumeric())
                                        {
                                            out.push(' ');
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                    _ => {}
                }
                args.clear();
            }
            other => args.push(other),
        }
    }
    out
}

fn find_subslice(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if haystack.len() < needle.len() || from > haystack.len() - needle.len() {
        return None;
    }
    haystack[from..]
        .windows(needle.len())
        .position(|w| w == needle)
        .map(|rel| from + rel)
}

fn format_size_brief(bytes: usize) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

pub fn extract_document_text_from_bytes(
    filename: &str,
    mime: &str,
    bytes: &[u8],
) -> ExtractedDocument {
    let lower_name = filename.trim().to_ascii_lowercase();
    let lower_mime = mime.trim().to_ascii_lowercase();
    let is_pdf = lower_mime.starts_with("application/pdf")
        || lower_name.ends_with(".pdf")
        || bytes.starts_with(b"%PDF-");

    if is_pdf {
        let latin1: String = bytes.iter().map(|&b| b as char).collect();
        let mut page_count = 0usize;
        let mut search_from = 0usize;
        while let Some(pos) = latin1[search_from..].find("/Type") {
            let after = latin1[search_from + pos + 5..].trim_start();
            if let Some(after_page) = after.strip_prefix("/Page") {
                if !after_page.starts_with('s') {
                    page_count += 1;
                }
            }
            search_from += pos + 5;
        }
        if page_count == 0 {
            page_count = 1;
        }

        let mut decoded_streams = Vec::<(String, Vec<u8>)>::new();
        let mut cursor = 0usize;
        while let Some(s_idx) = find_subslice(bytes, b"stream", cursor) {
            if s_idx >= 3 && &bytes[s_idx - 3..s_idx] == b"end" {
                cursor = s_idx + 6;
                continue;
            }
            let mut data_start = s_idx + 6;
            while data_start < bytes.len() && (bytes[data_start] == b' ' || bytes[data_start] == b'\t') {
                data_start += 1;
            }
            if data_start < bytes.len() && bytes[data_start] == b'\r' {
                data_start += 1;
                if data_start < bytes.len() && bytes[data_start] == b'\n' {
                    data_start += 1;
                }
            } else if data_start < bytes.len() && bytes[data_start] == b'\n' {
                data_start += 1;
            } else {
                cursor = s_idx + 6;
                continue;
            }

            let Some(e_idx) = find_subslice(bytes, b"endstream", data_start) else {
                break;
            };
            let mut data_end = e_idx;
            while data_end > data_start && (bytes[data_end - 1] == b'\n' || bytes[data_end - 1] == b'\r') {
                data_end -= 1;
            }

            let dict_start = s_idx.saturating_sub(1536);
            let dict_text = String::from_utf8_lossy(&bytes[dict_start..s_idx]).to_string();
            let raw_slice = &bytes[data_start..data_end];
            if !dict_text.contains("/Image") && !dict_text.contains("/XRef") {
                if dict_text.contains("/FlateDecode") || dict_text.contains("/Fl") {
                    if let Some(inflated) = inflate_zlib_or_raw(raw_slice) {
                        decoded_streams.push((dict_text, inflated));
                    }
                } else if !dict_text.contains("/DCTDecode") && !dict_text.contains("/JPXDecode") {
                    decoded_streams.push((dict_text, raw_slice.to_vec()));
                }
            }
            cursor = e_idx + 9;
        }

        let mut merged_cmap = PdfCMap::default();
        for (_, stm) in &decoded_streams {
            let text = String::from_utf8_lossy(stm);
            if let Some(cm) = parse_to_unicode_cmap(&text) {
                for (k, v) in cm.one_byte {
                    merged_cmap.one_byte.entry(k).or_insert(v);
                }
                for (k, v) in cm.two_byte {
                    merged_cmap.two_byte.entry(k).or_insert(v);
                }
            }
        }
        let cmap_opt = if merged_cmap.is_empty() {
            None
        } else {
            Some(&merged_cmap)
        };

        let mut sections = Vec::<String>::new();
        for (dict, stm) in &decoded_streams {
            if dict.contains("/XML") {
                continue;
            }
            let text_probe = String::from_utf8_lossy(stm);
            if text_probe.contains("beginbfchar") || text_probe.contains("beginbfrange") {
                continue;
            }
            let extracted = extract_content_stream_text(stm, cmap_opt);
            let trimmed = extracted.trim();
            if !trimmed.is_empty() {
                sections.push(trimmed.to_string());
            }
        }

        let combined = sections.join("\n\n").trim().to_string();
        if combined.is_empty() {
            let note = format!(
                "[PDF 扫描件/无内嵌文字层: {}, 共 {} 页, {}]",
                filename,
                page_count,
                format_size_brief(bytes.len())
            );
            return ExtractedDocument {
                filename: filename.to_string(),
                mime: "application/pdf".to_string(),
                bytes: bytes.len(),
                page_count: Some(page_count),
                char_count: 0,
                truncated: false,
                is_scanned_pdf: true,
                extracted_text: note,
            };
        }

        let total_chars = combined.chars().count();
        let (final_text, truncated) = if total_chars > MAX_ATTACHMENT_CHARS {
            let prefix: String = combined.chars().take(MAX_ATTACHMENT_CHARS).collect();
            (
                format!("{prefix}\n…（已截取前 {MAX_ATTACHMENT_CHARS} 字，全文共 {total_chars} 字）"),
                true,
            )
        } else {
            (combined, false)
        };
        return ExtractedDocument {
            filename: filename.to_string(),
            mime: "application/pdf".to_string(),
            bytes: bytes.len(),
            page_count: Some(page_count),
            char_count: total_chars,
            truncated,
            is_scanned_pdf: false,
            extracted_text: final_text,
        };
    }

    let raw_text = String::from_utf8_lossy(bytes)
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .trim()
        .to_string();
    let total_chars = raw_text.chars().count();
    let (final_text, truncated) = if total_chars > MAX_ATTACHMENT_CHARS {
        let prefix: String = raw_text.chars().take(MAX_ATTACHMENT_CHARS).collect();
        (
            format!("{prefix}\n…（已截取前 {MAX_ATTACHMENT_CHARS} 字，全文共 {total_chars} 字）"),
            true,
        )
    } else {
        (raw_text, false)
    };

    ExtractedDocument {
        filename: filename.to_string(),
        mime: if lower_mime.is_empty() {
            "text/plain".to_string()
        } else {
            mime.to_string()
        },
        bytes: bytes.len(),
        page_count: None,
        char_count: total_chars,
        truncated,
        is_scanned_pdf: false,
        extracted_text: final_text,
    }
}

pub fn augment_messages_with_attachments(
    messages: &[Value],
    forwarded: &Map<String, Value>,
    top_attachments: Option<&Value>,
) -> (Vec<Value>, bool) {
    let raw_list = forwarded
        .get("attachments")
        .and_then(|v| v.as_array())
        .or_else(|| top_attachments.and_then(|v| v.as_array()));
    let Some(items) = raw_list else {
        return (messages.to_vec(), false);
    };
    if items.is_empty() {
        return (messages.to_vec(), false);
    }

    let mut grounding_blocks = Vec::<String>::new();
    for item in items.iter().take(10) {
        let Some(obj) = item.as_object() else { continue };
        let filename = obj
            .get("filename")
            .or_else(|| obj.get("name"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("attachment");
        let mime = obj
            .get("mime")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("application/octet-stream");
        let size_bytes = obj
            .get("bytes")
            .and_then(|v| v.as_u64())
            .unwrap_or(0) as usize;
        let page_count = obj
            .get("pageCount")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize);
        let is_scanned = obj
            .get("isScannedPdf")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        if let Some(pre_extracted) = obj
            .get("extractedText")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty() || is_scanned)
        {
            let bounded: String = pre_extracted
                .chars()
                .take(MAX_ATTACHMENT_CHARS + 256)
                .collect();
            let mut meta = vec![mime.to_string()];
            if let Some(p) = page_count.filter(|&p| p > 0) {
                meta.push(format!("{p} 页"));
            }
            if size_bytes > 0 {
                meta.push(format_size_brief(size_bytes));
            }
            grounding_blocks.push(format!(
                "【附件内容：{filename}（{}）】\n{bounded}",
                meta.join(" · ")
            ));
            continue;
        }

        if let Some(b64) = obj
            .get("contentBase64")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let clean_b64 = b64.split(',').next_back().unwrap_or(b64).trim();
            if let Ok(decoded_bytes) = BASE64_STANDARD.decode(clean_b64) {
                let doc = extract_document_text_from_bytes(filename, mime, &decoded_bytes);
                let mut meta = vec![doc.mime.clone()];
                if let Some(p) = doc.page_count.filter(|&p| p > 0) {
                    meta.push(format!("{p} 页"));
                }
                meta.push(format_size_brief(doc.bytes));
                grounding_blocks.push(format!(
                    "【附件内容：{filename}（{}）】\n{}",
                    meta.join(" · "),
                    doc.extracted_text
                ));
            }
        }
    }

    if grounding_blocks.is_empty() {
        return (messages.to_vec(), false);
    }

    let grounding = grounding_blocks.join("\n\n");
    let mut updated = messages.to_vec();
    if let Some(last_user) = updated
        .iter_mut()
        .rev()
        .find(|m| m.get("role").and_then(|r| r.as_str()) == Some("user"))
    {
        let prev = last_user
            .get("content")
            .and_then(|c| c.as_str())
            .unwrap_or("");
        if !prev.contains("【附件内容：") {
            *last_user = json!({
                "role": "user",
                "content": format!("{prev}\n\n{grounding}"),
            });
        }
    } else {
        updated.push(json!({
            "role": "user",
            "content": grounding,
        }));
    }
    (updated, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_chinese_tounicode_cmap_and_ascii_pdf_streams() {
        // Minimal valid PDF with uncompressed ToUnicode CMap (<0001>..<0004> -> "营收增长") and content stream
        let pdf = concat!(
            "%PDF-1.4\n",
            "1 0 obj << /Type /Page /Parent 2 0 R /Contents 3 0 R >> endobj\n",
            "4 0 obj << /Length 162 >>\nstream\n",
            "/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n",
            "1 begincodespacerange <0000> <FFFF> endcodespacerange\n",
            "4 beginbfchar\n",
            "<0001> <8425>\n",
            "<0002> <6536>\n",
            "<0003> <589E>\n",
            "<0004> <957F>\n",
            "endbfchar\n",
            "endcmap\nendstream\nendobj\n",
            "3 0 obj << /Length 58 >>\nstream\n",
            "BT /F1 12 Tf <0001000200030004> Tj ( 42%) Tj ET\n",
            "endstream\nendobj\n%%EOF\n"
        );
        let doc = extract_document_text_from_bytes("文字文稿1.pdf", "application/pdf", pdf.as_bytes());
        assert_eq!(doc.filename, "文字文稿1.pdf");
        assert!(!doc.is_scanned_pdf);
        assert!(!doc.truncated);
        assert!(doc.char_count >= 6);
        assert_eq!(doc.page_count, Some(1));
        assert!(
            doc.extracted_text.contains("营收增长 42%"),
            "expected '营收增长 42%', got: {}",
            doc.extracted_text
        );
    }

    #[test]
    fn scanned_pdf_without_text_layer_returns_structured_metadata_note() {
        let scanned_pdf = "%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Type /Page >> endobj\n%%EOF\n";
        let doc = extract_document_text_from_bytes("scan.pdf", "application/pdf", scanned_pdf.as_bytes());
        assert!(doc.is_scanned_pdf);
        assert_eq!(doc.page_count, Some(2));
        assert!(doc.extracted_text.contains("PDF 扫描件/无内嵌文字层: scan.pdf"));
        assert!(doc.extracted_text.contains("共 2 页"));
    }

    #[test]
    fn augments_last_user_message_with_attachment_grounding() {
        let msgs = vec![json!({ "role": "user", "content": "分析附件的数据" })];
        let mut forwarded = Map::new();
        forwarded.insert(
            "attachments".to_string(),
            json!([{
                "id": "local_file_1",
                "filename": "文字文稿1.pdf",
                "mime": "application/pdf",
                "bytes": 241459,
                "pageCount": 2,
                "extractedText": "Q4 营收增长 42%，净利润率 18.5%。"
            }]),
        );
        let (augmented, had_att) = augment_messages_with_attachments(&msgs, &forwarded, None);
        assert!(had_att);
        let content = augmented[0]["content"].as_str().unwrap();
        assert!(content.starts_with("分析附件的数据"));
        assert!(content.contains("【附件内容：文字文稿1.pdf"));
        assert!(content.contains("Q4 营收增长 42%"));
    }

    #[tokio::test]
    async fn copilotkit_injects_attachment_grounding_and_parses_object_model_routing_policy() {
        use crate::config::CoreConfig;
        use crate::gateway::start_gateway;
        use axum::body::Body;
        use axum::http::{header, StatusCode};
        use axum::response::Response;
        use axum::routing::post;
        use axum::Router;
        use std::sync::Arc;
        use uuid::Uuid;

        let captured_messages = Arc::new(tokio::sync::Mutex::new(Vec::<Value>::new()));
        let captured_clone = Arc::clone(&captured_messages);
        let cloud_app = Router::new().route(
            "/v1/chat/completions",
            post(move |axum::Json(body): axum::Json<Value>| {
                let cap = Arc::clone(&captured_clone);
                async move {
                    if let Some(arr) = body.get("messages").and_then(|v| v.as_array()) {
                        *cap.lock().await = arr.clone();
                    }
                    Response::builder()
                        .status(StatusCode::OK)
                        .header(header::CONTENT_TYPE, "text/event-stream")
                        .body(Body::from(
                            "data: {\"choices\":[{\"delta\":{\"content\":\"营收增长 42%\"}}]}\n\ndata: [DONE]\n\n",
                        ))
                        .unwrap()
                }
            }),
        );
        let cloud_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cloud_port = cloud_listener.local_addr().unwrap().port();
        let cloud_task = tokio::spawn(async move {
            let _ = axum::serve(cloud_listener, cloud_app).await;
        });

        let policy_path =
            std::env::temp_dir().join(format!("wsx-att-grounding-{}.json", Uuid::new_v4().simple()));
        let gw = start_gateway(CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: String::new(),
            cloud_base_url: Some(format!("http://127.0.0.1:{cloud_port}/v1")),
            knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
            policy_path: Some(policy_path.clone()),
            ..CoreConfig::default()
        })
        .await
        .unwrap();

        let resp = reqwest::Client::new()
            .post(format!("{}/api/copilotkit", gw.url))
            .json(&json!({
                "threadId": "thr-pdf-plan-b",
                "runId": "run-pdf-plan-b",
                "messages": [{ "role": "user", "content": "分析附件的数据" }],
                "forwardedProps": {
                    "modelRoutingPolicy": {
                        "preset": "hybrid-cn",
                        "primaryModel": "qwen-plus",
                        "useCloudServer": true,
                        "byokEnabled": false
                    },
                    "attachments": [{
                        "id": "local_file_1",
                        "filename": "文字文稿1.pdf",
                        "mime": "application/pdf",
                        "bytes": 241459,
                        "pageCount": 2,
                        "extractedText": "2026 Q4 核心财务数据：营收增长 42%"
                    }]
                }
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let raw_sse = resp.text().await.unwrap();
        let events: Vec<Value> = raw_sse
            .lines()
            .filter_map(|line| line.trim().strip_prefix("data:"))
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "[DONE]")
            .filter_map(|s| serde_json::from_str::<Value>(s).ok())
            .collect();
        let text: String = events
            .iter()
            .filter(|e| e["type"] == "TEXT_MESSAGE_CONTENT")
            .filter_map(|e| e["delta"].as_str())
            .collect();
        assert_eq!(text, "营收增长 42%");

        let sent = captured_messages.lock().await;
        let user_msg = sent.last().and_then(|m| m["content"].as_str()).unwrap_or("");
        assert!(user_msg.contains("分析附件的数据"));
        assert!(user_msg.contains("【附件内容：文字文稿1.pdf"));
        assert!(user_msg.contains("营收增长 42%"));

        gw.shutdown().await;
        cloud_task.abort();
        let _ = std::fs::remove_file(&policy_path);
    }
}
