#!/usr/bin/env node
/**
 * scripts/lint-i18n-parity.mjs
 *
 * Mechanical bilingual dictionary & CJK-leakage audit gate:
 * 1. Dynamically evaluates `apps/web/lib/i18n/messages/zh-CN.ts` and `en.ts`
 *    to verify 1:1 key parity, zero empty translations, matching `{placeholder}`
 *    tokens across every key, and zero CJK characters inside `shellRuntimeBilingualEn`.
 * 2. Scans target directories (`--check-dir <dir>`) or `apps/web/components/shell`
 *    (`--strict-shell`) using the TypeScript TSX AST for non-comment hardcoded CJK
 *    characters (`[\u4e00-\u9fff]`) in `.tsx` files, exempting only native language
 *    self-names (`"简体中文"`, `"中文"`) inside language switcher controls.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const webRoot = path.join(repoRoot, "apps", "web");
const require = createRequire(import.meta.url);

const ts = require(
  fs.existsSync(path.join(webRoot, "node_modules", "typescript"))
    ? path.join(webRoot, "node_modules", "typescript")
    : "typescript",
);

const CJK_RE = /[\u4e00-\u9fff]/;
const NATIVE_SELF_NAMES = new Set(["简体中文", "中文"]);
const LANGUAGE_SWITCHER_BASENAMES = new Set(["language-switcher.tsx", "personal-menu.tsx"]);
// Intentional zero-width grammatical separator in zh-CN where English requires a space (" ").
const ALLOWED_EMPTY_ZH_SEPARATORS = new Set(["workflowGrants.neededSeparator"]);

function parseArgs(argv) {
  const checkDirs = [];
  let strict = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--strict-shell") {
      strict = true;
      checkDirs.push("apps/web/components/shell");
    } else if (arg === "--strict") {
      strict = true;
    } else if (arg === "--check-dir") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("--check-dir requires a directory or file path argument");
      }
      checkDirs.push(next);
      i += 1;
    } else if (arg.startsWith("--check-dir=")) {
      checkDirs.push(arg.slice("--check-dir=".length));
    }
  }
  if (strict && checkDirs.length === 0) {
    checkDirs.push("apps/web/components/shell");
  }
  return {
    strict,
    checkDirs: [...new Set(checkDirs)],
  };
}

function hoistImports(src, filePath) {
  const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, src, ts.ScriptTarget.Latest, true, kind);
  const imports = [];
  const others = [];
  for (const st of sf.statements) {
    const slice = src.slice(st.pos, st.end);
    if (ts.isImportDeclaration(st)) {
      imports.push(slice);
    } else {
      others.push(slice);
    }
  }
  return `${imports.join("\n")}\n${others.join("\n")}`;
}

function resolveTsPath(specifier, fromDir) {
  let base;
  if (specifier.startsWith("@/")) {
    base = path.join(webRoot, specifier.slice(2));
  } else if (specifier === "@repo/contracts") {
    base = path.join(repoRoot, "packages", "contracts", "src", "index.ts");
  } else if (specifier.startsWith("@repo/contracts/")) {
    base = path.join(
      repoRoot,
      "packages",
      "contracts",
      "src",
      specifier.slice("@repo/contracts/".length),
    );
  } else if (specifier.startsWith(".")) {
    base = path.resolve(fromDir, specifier);
  } else {
    return require.resolve(specifier, { paths: [fromDir, webRoot, repoRoot] });
  }

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return cand;
    }
  }
  throw new Error(`Cannot resolve "${specifier}" from "${fromDir}"`);
}

const moduleCache = new Map();

function loadTsModule(filePath) {
  if (!filePath.endsWith(".ts") && !filePath.endsWith(".tsx")) {
    return require(filePath);
  }
  if (moduleCache.has(filePath)) {
    return moduleCache.get(filePath).exports;
  }
  const mod = { exports: {} };
  moduleCache.set(filePath, mod);
  const rawSrc = fs.readFileSync(filePath, "utf8");
  const hoisted = hoistImports(rawSrc, filePath);
  const transpiled = ts.transpileModule(hoisted, {
    fileName: filePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  const dir = path.dirname(filePath);
  const localRequire = (spec) => loadTsModule(resolveTsPath(spec, dir));
  const wrapper = vm.runInThisContext(
    `(function(exports, require, module, __filename, __dirname) { ${transpiled.outputText}\n})`,
    { filename: filePath },
  );
  wrapper(mod.exports, localRequire, mod, filePath, dir);
  return mod.exports;
}

function extractPlaceholders(message) {
  return [...new Set([...String(message).matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
}

function collectTsxFiles(targetPath) {
  const abs = path.resolve(repoRoot, targetPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Target path does not exist: ${targetPath}`);
  }
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    return abs.endsWith(".tsx") ? [abs] : [];
  }
  const results = [];
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "__fixtures__") {
        continue;
      }
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
        results.push(full);
      }
    }
  }
  walk(abs);
  return results.sort();
}

function scanTsxFileForCjk(filePath) {
  const src = fs.readFileSync(filePath, "utf8");
  const sf = ts.createSourceFile(filePath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const basename = path.basename(filePath);
  const isLanguageSwitcherFile = LANGUAGE_SWITCHER_BASENAMES.has(basename);
  const leaks = [];

  function visit(node) {
    // Skip TypeScript type-only nodes (non-runtime)
    if (ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
      return;
    }
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      const rawText = node.text;
      const trimmed = rawText.trim();
      if (CJK_RE.test(trimmed)) {
        if (!(isLanguageSwitcherFile && NATIVE_SELF_NAMES.has(trimmed))) {
          const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          leaks.push({
            file: path.relative(repoRoot, filePath),
            line: pos.line + 1,
            column: pos.character + 1,
            text: trimmed,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return leaks;
}

function main() {
  const { strict, checkDirs } = parseArgs(process.argv.slice(2));

  const { zhCN } = loadTsModule(path.join(webRoot, "lib", "i18n", "messages", "zh-CN.ts"));
  const { en } = loadTsModule(path.join(webRoot, "lib", "i18n", "messages", "en.ts"));
  const { shellRuntimeBilingualEn } = loadTsModule(
    path.join(webRoot, "lib", "i18n", "namespaces", "shell-runtime-bilingual.ts"),
  );

  const zhKeys = new Set(Object.keys(zhCN));
  const enKeys = new Set(Object.keys(en));

  const missingInEn = [...zhKeys].filter((k) => !enKeys.has(k));
  const missingInZh = [...enKeys].filter((k) => !zhKeys.has(k));

  const emptyZh = [...zhKeys].filter(
    (k) =>
      typeof zhCN[k] !== "string" ||
      (zhCN[k].length === 0 && !ALLOWED_EMPTY_ZH_SEPARATORS.has(k)),
  );
  const emptyEn = [...enKeys].filter((k) => typeof en[k] !== "string" || en[k].length === 0);

  const placeholderMismatches = [];
  for (const key of zhKeys) {
    if (!enKeys.has(key)) continue;
    const zhTokens = extractPlaceholders(zhCN[key]);
    const enTokens = extractPlaceholders(en[key]);
    if (zhTokens.join(",") !== enTokens.join(",")) {
      placeholderMismatches.push({
        key,
        zhTokens,
        enTokens,
      });
    }
  }

  const shellEnCjkKeys = Object.entries(shellRuntimeBilingualEn)
    .filter(([, value]) => CJK_RE.test(String(value)))
    .map(([key, value]) => ({ key, value }));

  const cjkLeaks = [];
  let scannedFilesCount = 0;
  for (const dir of checkDirs) {
    const files = collectTsxFiles(dir);
    scannedFilesCount += files.length;
    for (const file of files) {
      cjkLeaks.push(...scanTsxFileForCjk(file));
    }
  }

  let hasFailure = false;

  if (missingInEn.length > 0 || missingInZh.length > 0) {
    hasFailure = true;
    console.error(
      `✗ [key-parity] Key mismatch: missingInEn=${missingInEn.length}, missingInZh=${missingInZh.length}`,
    );
    for (const k of missingInEn.slice(0, 20)) console.error(`    missing in en: ${k}`);
    for (const k of missingInZh.slice(0, 20)) console.error(`    missing in zh-CN: ${k}`);
  }

  if (emptyZh.length > 0 || emptyEn.length > 0) {
    hasFailure = true;
    console.error(
      `✗ [empty-values] Empty catalog values: emptyZh=${emptyZh.length}, emptyEn=${emptyEn.length}`,
    );
    for (const k of emptyZh.slice(0, 20)) console.error(`    empty in zh-CN: ${k}`);
    for (const k of emptyEn.slice(0, 20)) console.error(`    empty in en: ${k}`);
  }

  if (placeholderMismatches.length > 0) {
    hasFailure = true;
    console.error(
      `✗ [placeholder-parity] Placeholder mismatches: ${placeholderMismatches.length}`,
    );
    for (const item of placeholderMismatches.slice(0, 20)) {
      console.error(
        `    ${item.key}: zh={${item.zhTokens.join(",")}} vs en={${item.enTokens.join(",")}}`,
      );
    }
  }

  if (shellEnCjkKeys.length > 0) {
    hasFailure = true;
    console.error(
      `✗ [shell-en-cjk] CJK characters found in shellRuntimeBilingualEn: ${shellEnCjkKeys.length}`,
    );
    for (const item of shellEnCjkKeys) {
      console.error(`    ${item.key}: ${JSON.stringify(item.value)}`);
    }
  }

  if (cjkLeaks.length > 0) {
    if (strict) {
      hasFailure = true;
    }
    const prefix = strict ? "✗" : "⚠";
    console.error(
      `${prefix} [hardcoded-cjk] Found ${cjkLeaks.length} non-comment hardcoded CJK string(s) across ${checkDirs.join(", ")}:`,
    );
    for (const leak of cjkLeaks.slice(0, 50)) {
      console.error(`    ${leak.file}:${leak.line}:${leak.column} ${JSON.stringify(leak.text)}`);
    }
    if (cjkLeaks.length > 50) {
      console.error(`    ... and ${cjkLeaks.length - 50} more`);
    }
  }

  if (hasFailure) {
    process.exit(1);
  }

  console.log(
    `✅ lint-i18n-parity passed: ${zhKeys.size} zh-CN keys, ${enKeys.size} en keys, 0 key mismatches, 0 empty strings, 0 placeholder mismatches` +
      (checkDirs.length > 0
        ? `, 0 hardcoded CJK leaks across ${scannedFilesCount} .tsx files (${checkDirs.join(", ")})`
        : ""),
  );
}

main();
