import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const STUDIO_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(STUDIO_ROOT, '..', '..');
const ENGINE_ROOT = path.join(REPO_ROOT, 'crates', 'aidt-engine');

function readStudioText(rel) {
  return fs.readFileSync(path.join(STUDIO_ROOT, rel), 'utf8');
}

function readEngineText(rel) {
  return fs.readFileSync(path.join(ENGINE_ROOT, rel), 'utf8');
}

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

test('Dual-entry standalone & embedded integrity and UPSTREAM_SYNC.json metadata', () => {
  const syncMeta = JSON.parse(readStudioText('UPSTREAM_SYNC.json'));
  assert.deepEqual(syncMeta.entryModes, ['embedded', 'standalone']);
  assert.match(syncMeta.upstreamVersion, /v2\.2\.84-RC/);

  const pkg = JSON.parse(readStudioText('package.json'));
  assert.ok(pkg.scripts?.['build:embedded'], 'package.json must retain build:embedded script');
  assert.ok(pkg.scripts?.['build:standalone'], 'package.json must retain build:standalone script');

  const cargo = readEngineText('Cargo.toml');
  const cargoVer = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  assert.ok(cargoVer, 'crates/aidt-engine/Cargo.toml version missing');
  assert.equal(cargoVer, pkg.version, 'aidt-engine Cargo.toml version must match aidt-studio package.json');

  const viteCfg = readStudioText('vite.config.ts');
  assert.match(viteCfg, /VITE_AIDT_ENTRY_MODE/, 'vite.config.ts must preserve dual-entry mode switching');
  assert.match(viteCfg, /dist-standalone/, 'vite.config.ts must preserve standalone output target');
});

test('All /assets/... paths referenced in web/ source exist under apps/aidt-studio/public/', () => {
  const webFiles = [
    'web/index.html',
    'web/main.ts',
    'web/templates.ts',
    'web/reportBuilder.ts',
    'web/academy.ts',
    'web/academyData.ts',
    'web/activity.ts',
  ].filter((f) => fs.existsSync(path.join(STUDIO_ROOT, f)));

  const missing = [];
  const assetRe = /["'`](\/assets\/[A-Za-z0-9_./-]+)["'`]/g;
  for (const rel of webFiles) {
    const src = readStudioText(rel);
    for (const m of src.matchAll(assetRe)) {
      const assetPath = m[1];
      if (assetPath.includes('${')) continue;
      const diskPath = path.join(STUDIO_ROOT, 'public', assetPath);
      if (!fs.existsSync(diskPath)) {
        missing.push(`${rel} -> ${assetPath}`);
      }
    }
  }
  assert.deepEqual(missing, [], `Missing static assets:\n${missing.join('\n')}`);
});

const interviewScenarios = 'public/assets/aidt-interview-scenarios.json';
const interviewCommands = 'public/assets/aidt-interview-commands.json';
const reportTemplates = 'public/assets/aidt-report-templates.json';
const topicGuide = 'public/assets/aidt-step1-guide.json';

test('The bilingual opening guide and report templates are shared data, separate from upstream media', () => {
  const guide = JSON.parse(readStudioText(topicGuide));
  const templates = JSON.parse(readStudioText(reportTemplates));
  assert.equal(new Set(guide.rules.map(rule => rule.id)).size, guide.rules.length);
  for (const id of ['greeting', 'capability', 'user', 'question']) {
    assert.ok(guide.rules.some(rule => rule.id === id), `Missing guidance for ${id}`);
  }
  for (const lang of ['zh', 'en']) {
    for (const item of [...guide.rules, ...Object.values(guide.follow)]) {
      assert.ok(item[lang]?.trim(), `Missing ${lang} guidance`);
    }
    assert.ok(templates[lang].length && templates[lang].every(paragraph => paragraph.trim()));
  }
});

test('Desktop and Studio can load the same public interview commands', () => {
  const commands = JSON.parse(readStudioText(interviewCommands));
  for (const parts of [commands.zh, commands.en]) {
    assert.ok(parts.length && parts.every(options => options.length && options.every(word => typeof word === 'string')));
  }
  assert.ok(commands.assignments.length && commands.assignments.every(word => word.trim()));
  assert.ok(readStudioText('web/interviewGuideRequest.ts').includes(interviewCommands));
  assert.ok(readEngineText('src/interview_guide.rs').includes(interviewCommands));
});

test('Studio includes the shared bilingual question sets for the workshop and desktop engine', () => {
  const sets = JSON.parse(readStudioText(interviewScenarios));
  assert.ok(sets.length > 0);
  assert.equal(new Set(sets.map(set => set.id)).size, sets.length);
  for (const { id, terms, zh, en, alternate } of sets) {
    assert.ok(id && terms.length && terms.every(term => term.trim()));
    for (const questions of [zh, en, alternate.zh, alternate.en]) {
      assert.equal(questions.length, 4, `${id} should have two core and two follow-up questions`);
      assert.ok(questions.every(question => question.trim()));
    }
    assert.equal(new Set([...zh, ...alternate.zh]).size, 8);
    assert.equal(new Set([...en, ...alternate.en]).size, 8);
  }
});

test('All bundled public textbook/media assets exist and are non-empty', () => {
  const publicDir = path.join(STUDIO_ROOT, 'public');
  assert.ok(fs.existsSync(publicDir), 'apps/aidt-studio/public directory should exist');
  const allPublicFiles = walkFiles(publicDir);
  const upstream = JSON.parse(readStudioText('UPSTREAM_SYNC.json')).publicAssetsSynced;
  const localData = [interviewScenarios, interviewCommands, reportTemplates, topicGuide].map(file => path.join(STUDIO_ROOT, file));
  const media = allPublicFiles.filter(file => !localData.includes(file));
  assert.equal(media.length, upstream.totalFiles);

  const emptyPublicFiles = allPublicFiles.filter((f) => fs.statSync(f).size === 0);
  assert.deepEqual(emptyPublicFiles, [], `Found zero-byte public assets: ${emptyPublicFiles.join(', ')}`);

  const audioDir = path.join(publicDir, 'academy-audio');
  assert.ok(fs.existsSync(audioDir), 'public/academy-audio directory should exist');
  const m4aFiles = fs.readdirSync(audioDir).filter((f) => f.endsWith('.m4a'));
  assert.equal(m4aFiles.length, 272, `Expected 272 bundled offline academy audio files, found ${m4aFiles.length}`);
});

test('web/index.html blocks default pinch-zoom', () => {
  const html = readStudioText('web/index.html');
  assert.match(html, /user-scalable=no/, 'viewport meta should disable default pinch-zoom');
});

test('PDF printable templates include explicit <html><head> wrapper for Windows <base href> injection', () => {
  const tpl = readStudioText('web/templates.ts');
  const htmlHeadMatches = tpl.match(/<!doctype html>\s*<html[^>]*>\s*<head>/gi) || [];
  assert.ok(htmlHeadMatches.length >= 2, `Expected >=2 explicit <html><head> templates, found ${htmlHeadMatches.length}`);
});

test('All /api/voice/... endpoints called by web/main.ts (incl. /api/voice/transcribe) are registered in crates/aidt-engine/src/main.rs', () => {
  const webMain = readStudioText('web/main.ts');
  const rustMain = readEngineText('src/main.rs');
  const called = new Set();
  for (const m of webMain.matchAll(/['"`](\/api\/voice\/[a-z0-9-]+)(?:\?[^'"`]*)?['"`]/gi)) {
    called.add(m[1]);
  }
  assert.ok(called.size > 0, 'Expected /api/voice/* calls in web/main.ts');
  assert.ok(rustMain.includes('.route("/api/voice/transcribe", post(api_voice_stt))'), 'crates/aidt-engine/src/main.rs must register /api/voice/transcribe');
  const missing = [...called].filter((ep) => !rustMain.includes(`.route("${ep}"`));
  assert.deepEqual(missing, [], `Unregistered voice routes in crates/aidt-engine/src/main.rs: ${missing.join(', ')}`);
});

test('R5 PDFExporter.swift static invariants & WSX embedded boot guard in crates/aidt-engine/src/main.rs', () => {
  const swiftPdf = readEngineText('native/PDFExporter.swift');
  assert.ok(!swiftPdf.includes('h > 0.01'), 'PDFExporter must not drop cards <= 1% height');
  assert.ok(!swiftPdf.includes('scaledTotalHeight - 20.0') && !swiftPdf.includes('scaledTotalHeight - 4.0'), 'PDFExporter must not subtract multi-pt clipping offsets');
  assert.match(swiftPdf, /getBoundingClientRect\(\)\.height > 1/, 'PDFExporter must filter visible articles consistently');

  const rustMain = readEngineText('src/main.rs');
  assert.match(rustMain, /if\s+!is_embedded_mode\(\)\s*&&\s*!isolation_guard::is_isolated_mode\(\)\s*\{/, 'crates/aidt-engine/src/main.rs must keep embedded and isolated mode boot guards');
  assert.ok(!rustMain.includes('bootstrap_image_engine_background'), 'deprecated SD 1.5 Python bootstrap_image_engine_background boot call must remain removed');
});

test('Step 05 keeps managed voice transcripts out of local image and 3D jobs', () => {
  const main = readStudioText('web/main.ts');
  assert.match(main, /function prototypeRequiresUpload\(\): boolean \{\s*return hasWorkspacePrototypes\(projectGroup\) \|\| engineStatus\.mode === 'cloud-web' \|\| getActiveAidtCloudPayload\(\)\?\.modelId === 'workspacex-cloud';/);
  assert.equal(main.match(/const uploadOnly = prototypeRequiresUpload\(\);/g)?.length, 2, 'both the task list and the prototype controls must use the same rule');
  const submit = main.slice(main.indexOf('async function submitStepMessage('), main.indexOf('// Optimistic UI: clear composer'));
  assert.match(submit, /const drawing = stepIndex === 4 && !stagedImgs.length && !workshop.steps\[4\].confirmed && !prototypeRequiresUpload\(\)\s*\? prototypeDrawingRequest\(msg, workshop.steps\[4\].prototypeScenario\) : undefined;/);
  const gated = submit.match(/if \(drawing\) \{([\s\S]*?)\n  \}/)?.[1] ?? '';
  for (const job of ['storyboard.redraw(', 'triggerStep5FormaGenerate(', 'triggerStep5SdGenerate(']) {
    assert.ok(gated.includes(job), job + ' must require a local drawing command');
    assert.equal(submit.split(job).length, 2, job + ' must have no ungated invocation');
  }
  assert.match(main, /request: runStepAction/);
  assert.match(readStudioText('web/prototypeStudio.ts'), /await host.request\(4, \{ action: 'upload_prototype_image', dataUrl, note: [^}]+\}, \[6\]\)/);
});

test('Step 07 accepts explicit cloud generation without local Ollama and updates on model changes', () => {
  const main = readStudioText('web/main.ts');
  const button = main.split('\n').find(line => line.includes('id="btn-gen-ai"'));
  assert.ok(main.includes("const modelReady = Boolean(engineStatus.ok || getActiveAidtCloudPayload());"));
  assert.ok(button?.includes("busy || !modelReady ? 'disabled' : ''"));
  assert.match(main, /subscribeAidtCloudPayload\(\(\) => \{[^}]*if \(workshop && \(page === 4 \|\| page === 7\)\) render\(\);/);
  assert.match(main, /'#btn-gen-ai'\)\?\.addEventListener\('click', \(\) => triggerGen\(true\)\)/);
});
