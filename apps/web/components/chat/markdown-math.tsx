"use client";
import * as React from "react";

export interface ExtractedMathEntry {
  readonly index: number;
  readonly latex: string;
  readonly display: boolean;
}

export interface MathExtractionResult {
  readonly text: string;
  readonly entries: readonly ExtractedMathEntry[];
  readonly sentinelPrefix: string;
}

const SENTINEL_END = "\uE001";
const MAX_PARSE_DEPTH = 32;

function countPrecedingBackslashes(src: string, idx: number): number {
  let count = 0;
  for (let i = idx - 1; i >= 0 && src[i] === "\\"; i -= 1) {
    count += 1;
  }
  return count;
}

function isEscaped(src: string, idx: number): boolean {
  return countPrecedingBackslashes(src, idx) % 2 === 1;
}

function makeSentinelPrefix(src: string): string {
  let prefix = "\uE000WSXMATH";
  while (src.includes(prefix)) {
    prefix += "_";
  }
  return prefix;
}

function isAsciiAlphaNum(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122)
  );
}

function isDigit(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

const CURRENCY_PROSE_AFTER_AMOUNT_RE =
  /^\d[\d,]*(?:\.\d+)?(?:[kKmMbB])?(?:\s+[A-Za-z]{2,}|[\u3000-\u303F\u4E00-\u9FFF\uFF00-\uFFEF]|[,;:]\s+[A-Za-z])/;

function hasUnbalancedParensOnLeadingNumber(inner: string): boolean {
  if (!isDigit(inner[0])) return false;
  let depth = 0;
  for (let idx = 0; idx < inner.length; idx += 1) {
    const ch = inner[idx]!;
    if (ch === "\\") {
      idx += 1;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

function isLikelyCurrencyProseSpan(inner: string): boolean {
  if (!isDigit(inner[0])) return false;
  if (CURRENCY_PROSE_AFTER_AMOUNT_RE.test(inner)) return true;
  if (hasUnbalancedParensOnLeadingNumber(inner)) return true;
  return false;
}

/**
 * Extract LaTeX math segments (`$$...$$`, `\[...\]`, `$...$`, `\(...\)`) outside
 * fenced code blocks and inline code spans, replacing them with collision-free
 * Private Use Area sentinels before CommonMark parses `_`, `*`, `\\`, `\[`, `\(`.
 *
 * Inline `$...$` follows Pandoc/KaTeX currency-safety rules:
 * - single-line, non-empty
 * - no whitespace right after opening `$` or right before closing `$`
 * - opening `$` not preceded by ASCII alphanumeric or `\`
 * - closing `$` not followed by a digit (rejects `$5 and $10`, `$10-$20`, `价格$100和$200`)
 */
export function extractMathExpressions(markdown: string): MathExtractionResult {
  if (!markdown.includes("$") && !markdown.includes("\\(") && !markdown.includes("\\[")) {
    return { text: markdown, entries: [], sentinelPrefix: "\uE000WSXMATH" };
  }

  const sentinelPrefix = makeSentinelPrefix(markdown);
  const entries: ExtractedMathEntry[] = [];
  const out: string[] = [];

  const pushMath = (latex: string, display: boolean) => {
    const index = entries.length;
    entries.push({ index, latex: latex.trim(), display });
    out.push(`${sentinelPrefix}${index}${SENTINEL_END}`);
  };

  let i = 0;
  const n = markdown.length;
  let atLineStart = true;

  while (i < n) {
    // 1. Fenced code block at start of line (up to 3 leading spaces, ``` or ~~~)
    if (atLineStart) {
      let sp = i;
      while (sp < n && sp - i < 3 && markdown[sp] === " ") sp += 1;
      const fenceChar = markdown[sp];
      if (fenceChar === "`" || fenceChar === "~") {
        let fenceEnd = sp;
        while (fenceEnd < n && markdown[fenceEnd] === fenceChar) fenceEnd += 1;
        const fenceLen = fenceEnd - sp;
        if (fenceLen >= 3) {
          const nl = markdown.indexOf("\n", fenceEnd);
          if (nl === -1) {
            out.push(markdown.slice(i));
            break;
          }
          let cursor = nl + 1;
          let closed = false;
          while (cursor < n) {
            const lineEnd = markdown.indexOf("\n", cursor);
            const nextLine = lineEnd === -1 ? n : lineEnd + 1;
            const line = markdown.slice(cursor, lineEnd === -1 ? n : lineEnd);
            const closeMatch = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/.exec(line);
            if (closeMatch && closeMatch[1]![0] === fenceChar && closeMatch[1]!.length >= fenceLen) {
              out.push(markdown.slice(i, nextLine));
              i = nextLine;
              atLineStart = true;
              closed = true;
              break;
            }
            cursor = nextLine;
          }
          if (!closed) {
            out.push(markdown.slice(i));
            break;
          }
          continue;
        }
      }
    }

    const ch = markdown[i]!;

    // 2. Inline code span (`...`)
    if (ch === "`") {
      let tickEnd = i;
      while (tickEnd < n && markdown[tickEnd] === "`") tickEnd += 1;
      const ticks = markdown.slice(i, tickEnd);
      let search = tickEnd;
      let closePos = -1;
      while (search < n) {
        const hit = markdown.indexOf(ticks, search);
        if (hit === -1) break;
        const beforeOk = hit === tickEnd || markdown[hit - 1] !== "`";
        const afterOk = hit + ticks.length >= n || markdown[hit + ticks.length] !== "`";
        if (beforeOk && afterOk) {
          closePos = hit + ticks.length;
          break;
        }
        search = hit + 1;
      }
      if (closePos !== -1) {
        const span = markdown.slice(i, closePos);
        out.push(span);
        atLineStart = span.endsWith("\n");
        i = closePos;
        continue;
      }
      out.push(ticks);
      i = tickEnd;
      atLineStart = false;
      continue;
    }

    // 3. Display math: \[ ... \]
    if (ch === "\\" && markdown[i + 1] === "[" && !isEscaped(markdown, i)) {
      let search = i + 2;
      let closePos = -1;
      while (search < n) {
        const hit = markdown.indexOf("\\]", search);
        if (hit === -1) break;
        if (!isEscaped(markdown, hit)) {
          closePos = hit;
          break;
        }
        search = hit + 2;
      }
      if (closePos !== -1) {
        const inner = markdown.slice(i + 2, closePos);
        if (inner.trim().length > 0) {
          pushMath(inner, true);
          i = closePos + 2;
          atLineStart = false;
          continue;
        }
      }
    }

    // 4. Inline math: \( ... \)
    if (ch === "\\" && markdown[i + 1] === "(" && !isEscaped(markdown, i)) {
      let search = i + 2;
      let closePos = -1;
      while (search < n) {
        const hit = markdown.indexOf("\\)", search);
        if (hit === -1) break;
        if (!isEscaped(markdown, hit)) {
          closePos = hit;
          break;
        }
        search = hit + 2;
      }
      if (closePos !== -1) {
        const inner = markdown.slice(i + 2, closePos);
        if (inner.trim().length > 0 && !inner.includes("\n\n")) {
          pushMath(inner, false);
          i = closePos + 2;
          atLineStart = false;
          continue;
        }
      }
    }

    // 5. Display math: $$ ... $$
    if (ch === "$" && markdown[i + 1] === "$" && !isEscaped(markdown, i)) {
      let search = i + 2;
      let closePos = -1;
      while (search < n) {
        const hit = markdown.indexOf("$$", search);
        if (hit === -1) break;
        if (!isEscaped(markdown, hit)) {
          closePos = hit;
          break;
        }
        search = hit + 2;
      }
      if (closePos !== -1) {
        const inner = markdown.slice(i + 2, closePos);
        if (inner.trim().length > 0) {
          pushMath(inner, true);
          i = closePos + 2;
          atLineStart = false;
          continue;
        }
      }
      out.push("$$");
      i += 2;
      atLineStart = false;
      continue;
    }

    // 6. Inline math: $ ... $
    if (
      ch === "$" &&
      markdown[i + 1] !== "$" &&
      !isEscaped(markdown, i) &&
      !isAsciiAlphaNum(markdown[i - 1])
    ) {
      const nextCh = markdown[i + 1];
      if (nextCh && nextCh !== " " && nextCh !== "\t" && nextCh !== "\n" && nextCh !== "\r") {
        let search = i + 1;
        let closePos = -1;
        while (search < n) {
          const c = markdown[search]!;
          if (c === "\n" || c === "\r") break;
          if (c === "`") break;
          if (c === "$" && !isEscaped(markdown, search)) {
            if (markdown[search + 1] === "$") {
              break;
            }
            const prevCh = markdown[search - 1];
            const afterCh = markdown[search + 1];
            if (
              prevCh !== " " &&
              prevCh !== "\t" &&
              !isAsciiAlphaNum(afterCh) &&
              afterCh !== "\\"
            ) {
              closePos = search;
            }
            // Single-$ inline math cannot span across another unescaped $.
            break;
          }
          search += 1;
        }
        if (closePos !== -1) {
          const inner = markdown.slice(i + 1, closePos);
          if (inner.trim().length > 0 && !isLikelyCurrencyProseSpan(inner)) {
            pushMath(inner, false);
            i = closePos + 1;
            atLineStart = false;
            continue;
          }
        }
      }
    }

    out.push(ch);
    atLineStart = ch === "\n";
    i += 1;
  }

  if (entries.length === 0) {
    return { text: markdown, entries: [], sentinelPrefix };
  }
  return { text: out.join(""), entries, sentinelPrefix };
}

/* ─────────── Post-sanitize rehype plugin (hast) ─────────── */

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export const MATH_INDEX_ATTR = "data-wsx-math-idx";
export const MATH_BLOCK_ATTR = "data-wsx-math-block";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Runs AFTER `rehypeSanitize` so stock HTML sanitization is never weakened.
 * Replaces collision-free math sentinels in hast `text` nodes with standard
 * `<span>` (or unwrapped block `<div>` when sole child of `<p>`).
 */
export function rehypeMathPlaceholders(
  entries: readonly ExtractedMathEntry[],
  sentinelPrefix: string,
) {
  const tokenRe = new RegExp(`${escapeRegExp(sentinelPrefix)}(\\d+)${SENTINEL_END}`, "g");

  const transformNode = (node: HastNode): void => {
    if (!node.children || node.tagName === "code" || node.tagName === "pre") return;

    const nextChildren: HastNode[] = [];
    for (const child of node.children) {
      if (child.type === "text" && typeof child.value === "string" && child.value.includes(sentinelPrefix)) {
        const value = child.value;
        let cursor = 0;
        for (const m of value.matchAll(tokenRe)) {
          const at = m.index ?? 0;
          const idx = Number(m[1]);
          if (idx < 0 || idx >= entries.length) continue;
          if (at > cursor) {
            nextChildren.push({ type: "text", value: value.slice(cursor, at) });
          }
          nextChildren.push({
            type: "element",
            tagName: "span",
            properties: { [MATH_INDEX_ATTR]: String(idx) },
            children: [],
          });
          cursor = at + m[0].length;
        }
        if (cursor === 0) {
          nextChildren.push(child);
        } else if (cursor < value.length) {
          nextChildren.push({ type: "text", value: value.slice(cursor) });
        }
        continue;
      }

      transformNode(child);

      // Unwrap `<p>` whose only meaningful child is a single display-math node
      // so display math renders as a block `<div>` without invalid `<div>` inside `<p>`.
      if (child.type === "element" && child.tagName === "p" && child.children) {
        const meaningful = child.children.filter(
          (c) => !(c.type === "text" && typeof c.value === "string" && c.value.trim() === ""),
        );
        if (meaningful.length === 1) {
          const sole = meaningful[0]!;
          const rawIdx = sole.properties?.[MATH_INDEX_ATTR];
          if (typeof rawIdx === "string") {
            const entry = entries[Number(rawIdx)];
            if (entry?.display) {
              nextChildren.push({
                type: "element",
                tagName: "div",
                properties: { [MATH_INDEX_ATTR]: rawIdx, [MATH_BLOCK_ATTR]: "true" },
                children: [],
              });
              continue;
            }
          }
        }
      }

      nextChildren.push(child);
    }
    node.children = nextChildren;
  };

  return () => (tree: HastNode) => {
    transformNode(tree);
  };
}

/* ─────────── Lightweight zero-dependency LaTeX -> React renderer ─────────── */

const LATEX_SYMBOLS: Record<string, string> = {
  // Arithmetic & binary operators
  times: "×",
  div: "÷",
  pm: "±",
  mp: "∓",
  cdot: "·",
  ast: "∗",
  star: "⋆",
  circ: "∘",
  bullet: "•",
  oplus: "⊕",
  otimes: "⊗",
  // Relations
  neq: "≠",
  ne: "≠",
  approx: "≈",
  equiv: "≡",
  sim: "∼",
  simeq: "≃",
  cong: "≅",
  propto: "∝",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ll: "≪",
  gg: "≫",
  // Sets & logic
  in: "∈",
  notin: "∉",
  ni: "∋",
  subset: "⊂",
  subseteq: "⊆",
  supset: "⊃",
  supseteq: "⊇",
  cup: "∪",
  cap: "∩",
  emptyset: "∅",
  varnothing: "∅",
  forall: "∀",
  exists: "∃",
  neg: "¬",
  lnot: "¬",
  land: "∧",
  wedge: "∧",
  lor: "∨",
  vee: "∨",
  therefore: "∴",
  because: "∵",
  // Arrows
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  leftrightarrow: "↔",
  Rightarrow: "⇒",
  implies: "⇒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  iff: "⇔",
  mapsto: "↦",
  uparrow: "↑",
  downarrow: "↓",
  // Calculus & big operators
  sum: "∑",
  prod: "∏",
  int: "∫",
  iint: "∬",
  iiint: "∭",
  oint: "∮",
  partial: "∂",
  nabla: "∇",
  infty: "∞",
  // Greek lowercase
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ϵ",
  varepsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  varpi: "ϖ",
  rho: "ρ",
  varrho: "ϱ",
  sigma: "σ",
  varsigma: "ς",
  tau: "τ",
  upsilon: "υ",
  phi: "ϕ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  // Greek uppercase
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Upsilon: "Υ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
  // Misc & ellipsis
  ldots: "…",
  dots: "…",
  cdots: "⋯",
  vdots: "⋮",
  ddots: "⋱",
  degree: "°",
  angle: "∠",
  perp: "⊥",
  parallel: "∥",
  prime: "′",
  hbar: "ℏ",
  ell: "ℓ",
  Re: "ℜ",
  Im: "ℑ",
  aleph: "ℵ",
  // Spacing
  quad: " ",
  qquad: "  ",
  ",": " ",
  ";": " ",
  ":": " ",
  " ": " ",
  "!": "",
  // Escaped literals
  "%": "%",
  $: "$",
  "{": "{",
  "}": "}",
  _: "_",
  "&": "&",
  "#": "#",
};

const NAMED_OPERATORS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc",
  "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
  "log", "ln", "lg", "exp", "lim", "limsup", "liminf",
  "max", "min", "sup", "inf", "arg", "det", "deg", "dim", "gcd", "ker", "Pr", "mod", "bmod", "pmod",
]);

const SKIP_COMMANDS = new Set([
  "left", "right", "middle", "big", "Big", "bigg", "Bigg",
  "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "Biggl", "Biggr",
  "displaystyle", "textstyle", "scriptstyle", "limits", "nolimits",
]);

const TEXT_WRAPPER_COMMANDS = new Set([
  "text", "textrm", "mathrm", "operatorname", "mathsf", "mathtt", "texttt",
]);

const BOLD_WRAPPER_COMMANDS = new Set(["mathbf", "boldsymbol", "textbf", "bm"]);
const ITALIC_WRAPPER_COMMANDS = new Set(["mathit", "textit", "emph"]);
const FRAC_COMMANDS = new Set(["frac", "dfrac", "tfrac", "cfrac"]);

interface ParseCursor {
  readonly src: string;
  pos: number;
  keyCounter: number;
}

function skipSpaces(cur: ParseCursor): void {
  while (cur.pos < cur.src.length && (cur.src[cur.pos] === " " || cur.src[cur.pos] === "\t")) {
    cur.pos += 1;
  }
}

function readBraced(cur: ParseCursor): string | null {
  skipSpaces(cur);
  if (cur.src[cur.pos] !== "{") return null;
  cur.pos += 1;
  const start = cur.pos;
  let depth = 1;
  while (cur.pos < cur.src.length && depth > 0) {
    const c = cur.src[cur.pos]!;
    if (c === "\\") {
      cur.pos += 2;
      continue;
    }
    if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    cur.pos += 1;
  }
  const end = depth === 0 ? cur.pos - 1 : cur.pos;
  return cur.src.slice(start, end);
}

function readBracketed(cur: ParseCursor): string | null {
  skipSpaces(cur);
  if (cur.src[cur.pos] !== "[") return null;
  cur.pos += 1;
  const start = cur.pos;
  let depth = 1;
  while (cur.pos < cur.src.length && depth > 0) {
    const c = cur.src[cur.pos]!;
    if (c === "\\") {
      cur.pos += 2;
      continue;
    }
    if (c === "[") depth += 1;
    else if (c === "]") depth -= 1;
    cur.pos += 1;
  }
  const end = depth === 0 ? cur.pos - 1 : cur.pos;
  return cur.src.slice(start, end);
}

function readCommandName(cur: ParseCursor): string {
  // Assumes cur.src[cur.pos] === "\\"
  cur.pos += 1;
  if (cur.pos >= cur.src.length) return "";
  const first = cur.src[cur.pos]!;
  if (!/[A-Za-z]/.test(first)) {
    cur.pos += 1;
    return first;
  }
  const start = cur.pos;
  while (cur.pos < cur.src.length && /[A-Za-z]/.test(cur.src[cur.pos]!)) {
    cur.pos += 1;
  }
  return cur.src.slice(start, cur.pos);
}

function readGroupOrAtom(cur: ParseCursor): string {
  skipSpaces(cur);
  if (cur.pos >= cur.src.length) return "";
  if (cur.src[cur.pos] === "{") {
    return readBraced(cur) ?? "";
  }
  if (cur.src[cur.pos] === "\\") {
    const start = cur.pos;
    readCommandName(cur);
    return cur.src.slice(start, cur.pos);
  }
  const ch = cur.src[cur.pos]!;
  cur.pos += 1;
  return ch;
}

function renderLatexNodes(latex: string, depth: number, keyPrefix: string): React.ReactNode[] {
  if (depth >= MAX_PARSE_DEPTH) return [latex];
  const cur: ParseCursor = { src: latex, pos: 0, keyCounter: 0 };
  const nodes: React.ReactNode[] = [];
  const nextKey = () => `${keyPrefix}-${cur.keyCounter++}`;

  const pushText = (text: string) => {
    if (!text) return;
    const prev = nodes[nodes.length - 1];
    if (typeof prev === "string") {
      nodes[nodes.length - 1] = prev + text;
    } else {
      nodes.push(text);
    }
  };

  while (cur.pos < cur.src.length) {
    const ch = cur.src[cur.pos]!;

    if (ch === "{" || ch === "}") {
      cur.pos += 1;
      continue;
    }

    if (ch === "&") {
      pushText(" ");
      cur.pos += 1;
      continue;
    }

    if (ch === "^" || ch === "_") {
      cur.pos += 1;
      const script = readGroupOrAtom(cur);
      const rendered = renderLatexNodes(script, depth + 1, nextKey());
      if (ch === "^") {
        nodes.push(<sup key={nextKey()} className="text-10 leading-none">{rendered}</sup>);
      } else {
        nodes.push(<sub key={nextKey()} className="text-10 leading-none">{rendered}</sub>);
      }
      continue;
    }

    if (ch === "\\") {
      const cmd = readCommandName(cur);
      if (cmd === "\\") {
        nodes.push(<br key={nextKey()} />);
        continue;
      }
      if (cmd === "begin" || cmd === "end") {
        readBraced(cur);
        continue;
      }
      if (SKIP_COMMANDS.has(cmd)) {
        skipSpaces(cur);
        if (cur.src[cur.pos] === ".") {
          cur.pos += 1;
        }
        continue;
      }
      if (FRAC_COMMANDS.has(cmd)) {
        const num = readGroupOrAtom(cur);
        const den = readGroupOrAtom(cur);
        nodes.push(
          <span
            key={nextKey()}
            className="mx-0.5 inline-flex flex-col items-center align-middle leading-tight"
          >
            <span className="border-b border-current px-1 text-11">
              {renderLatexNodes(num, depth + 1, nextKey())}
            </span>
            <span className="px-1 text-11">
              {renderLatexNodes(den, depth + 1, nextKey())}
            </span>
          </span>,
        );
        continue;
      }
      if (cmd === "sqrt") {
        const rootIndex = readBracketed(cur);
        const radicand = readGroupOrAtom(cur);
        nodes.push(
          <span key={nextKey()} className="inline-flex items-baseline">
            {rootIndex ? (
              <sup className="mr-0.5 text-9 leading-none">
                {renderLatexNodes(rootIndex, depth + 1, nextKey())}
              </sup>
            ) : null}
            <span aria-hidden="true">√</span>
            <span className="border-t border-current px-0.5">
              {renderLatexNodes(radicand, depth + 1, nextKey())}
            </span>
          </span>,
        );
        continue;
      }
      if (TEXT_WRAPPER_COMMANDS.has(cmd)) {
        const inner = readBraced(cur) ?? readGroupOrAtom(cur);
        nodes.push(<span key={nextKey()} className="font-sans not-italic">{inner}</span>);
        continue;
      }
      if (BOLD_WRAPPER_COMMANDS.has(cmd)) {
        const inner = readBraced(cur) ?? readGroupOrAtom(cur);
        nodes.push(
          <strong key={nextKey()} className="font-semibold">
            {renderLatexNodes(inner, depth + 1, nextKey())}
          </strong>,
        );
        continue;
      }
      if (ITALIC_WRAPPER_COMMANDS.has(cmd)) {
        const inner = readBraced(cur) ?? readGroupOrAtom(cur);
        nodes.push(
          <em key={nextKey()} className="italic">
            {renderLatexNodes(inner, depth + 1, nextKey())}
          </em>,
        );
        continue;
      }
      if (cmd === "boxed") {
        const inner = readBraced(cur) ?? readGroupOrAtom(cur);
        nodes.push(
          <span key={nextKey()} className="rounded-sm border border-border px-1 py-0.5">
            {renderLatexNodes(inner, depth + 1, nextKey())}
          </span>,
        );
        continue;
      }
      if (cmd in LATEX_SYMBOLS) {
        pushText(LATEX_SYMBOLS[cmd]!);
        continue;
      }
      if (NAMED_OPERATORS.has(cmd)) {
        nodes.push(<span key={nextKey()} className="mx-0.5 font-sans not-italic">{cmd}</span>);
        continue;
      }
      if (cmd.length > 0) {
        pushText(cmd);
      }
      continue;
    }

    if (ch === "\n" || ch === "\r") {
      pushText(" ");
      cur.pos += 1;
      continue;
    }

    pushText(ch);
    cur.pos += 1;
  }

  return nodes;
}

export function MathExpression({
  latex,
  display,
  asBlockDiv = false,
}: {
  latex: string;
  display: boolean;
  asBlockDiv?: boolean;
}): React.ReactElement {
  const rendered = React.useMemo(
    () => renderLatexNodes(latex, 0, display ? "mb" : "mi"),
    [latex, display],
  );

  if (display) {
    const className =
      "my-2 block overflow-x-auto rounded-md bg-muted px-3 py-2 text-center font-serif text-14 leading-relaxed text-card-foreground";
    if (asBlockDiv) {
      return (
        <div
          role="math"
          aria-label={latex}
          data-testid="chat-math-block"
          data-math-display="true"
          className={className}
        >
          {rendered}
        </div>
      );
    }
    return (
      <span
        role="math"
        aria-label={latex}
        data-testid="chat-math-block"
        data-math-display="true"
        className={className}
      >
        {rendered}
      </span>
    );
  }

  return (
    <span
      role="math"
      aria-label={latex}
      data-testid="chat-math-inline"
      data-math-display="false"
      className="font-serif text-card-foreground"
    >
      {rendered}
    </span>
  );
}
