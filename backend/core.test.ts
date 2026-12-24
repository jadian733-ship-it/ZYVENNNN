import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  computeLineDiff,
  redactSecrets,
  resolveSafeWorkspacePath,
  scanForSecrets,
  validateExternalUrl,
  validateStdioCommand,
} from './security.ts';
import {
  detectFileConflicts,
  getReadyTasks,
  hasDependencyCycle,
} from './agents.ts';
import { validateJavaScriptSyntax } from './engineAdapters.ts';
import { createCliToken, deleteCliToken, listCliTokens, verifyCliToken } from './db.ts';
import type { TaskRecord } from '../shared/types.ts';

test('resolveSafeWorkspacePath blocks traversal and absolute escapes', () => {
  const base = path.resolve('/tmp/zyven-test-ws');
  assert.equal(resolveSafeWorkspacePath(base, 'src/main.js'), path.join(base, 'src/main.js'));
  assert.throws(() => resolveSafeWorkspacePath(base, '../secret.txt'));
  assert.throws(() => resolveSafeWorkspacePath(base, '/etc/passwd'));
  assert.throws(() => resolveSafeWorkspacePath(base, 'src/bad\0file.js'));
});

test('redactSecrets masks sensitive keys and inline tokens', () => {
  const clean = redactSecrets({
    apiKey: 'AIza123456789012345678901234567890',
    nested: { authorization: 'Bearer abcdefghijklmnop', note: 'hello' },
  }) as { apiKey: string; nested: { authorization: string; note: string } };
  assert.equal(clean.apiKey, '[REDACTED]');
  assert.equal(clean.nested.authorization, '[REDACTED]');
  assert.equal(clean.nested.note, 'hello');
});

test('validateExternalUrl blocks non-http schemes and private/metadata IPs', () => {
  assert.doesNotThrow(() => validateExternalUrl('https://mcp.example.com/stream'));
  assert.throws(() => validateExternalUrl('file:///etc/passwd'));
  assert.throws(() => validateExternalUrl('http://169.254.169.254/latest/meta-data'));
  assert.throws(() => validateExternalUrl('http://127.0.0.1:8080/mcp', false));
  assert.doesNotThrow(() => validateExternalUrl('http://127.0.0.1:8080/mcp', true));
});

test('validateStdioCommand restricts executables and blocks shell injection', () => {
  assert.doesNotThrow(() => validateStdioCommand('node', ['server.js']));
  assert.throws(() => validateStdioCommand('bash', ['-c', 'whoami']));
  assert.throws(() => validateStdioCommand('node;ls', []));
});

test('computeLineDiff accurately marks additions and removals', () => {
  const diff = computeLineDiff('a\nb\nc', 'a\nx\nc\nd');
  assert.equal(diff.some((l) => l.type === 'remove' && l.text === 'b'), true);
  assert.equal(diff.some((l) => l.type === 'add' && l.text === 'x'), true);
  assert.equal(diff.some((l) => l.type === 'add' && l.text === 'd'), true);
});

test('scanForSecrets flags embedded private key markers', () => {
  const hits = scanForSecrets('const a = 1;\n-----BEGIN PRIVATE KEY-----');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);
});

test('task dependency helpers detect ready tasks, conflicts, and cycles', () => {
  const mkTask = (overrides: Partial<TaskRecord>): TaskRecord => ({
    id: 't1',
    projectId: 'p1',
    title: 'Task',
    description: '',
    ownerAgent: 'gameplay-engineer',
    reviewerAgent: null,
    status: 'queued',
    priority: 'medium',
    dependsOn: [],
    targetFiles: [],
    currentStep: '',
    progress: 0,
    retryCount: 0,
    lastError: null,
    checkpointId: null,
    outputSummary: null,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  });

  const t1 = mkTask({ id: 't1', status: 'completed', targetFiles: ['a.js'] });
  const t2 = mkTask({ id: 't2', status: 'queued', dependsOn: ['t1'], targetFiles: ['shared.js'] });
  const t3 = mkTask({ id: 't3', status: 'queued', dependsOn: ['t2'], targetFiles: ['shared.js'] });

  assert.deepEqual(
    getReadyTasks([t1, t2, t3]).map((t) => t.id),
    ['t2']
  );
  const conflicts = detectFileConflicts([t1, t2, t3]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].file, 'shared.js');

  assert.equal(hasDependencyCycle([{ id: 'a', dependsOn: ['b'] }, { id: 'b', dependsOn: ['a'] }]), true);
  assert.equal(hasDependencyCycle([{ id: 'a', dependsOn: [] }, { id: 'b', dependsOn: ['a'] }]), false);
});

test('validateJavaScriptSyntax accepts valid ES modules and flags syntax errors', () => {
  assert.equal(validateJavaScriptSyntax('export function hi() { return 42; }', 'ok.js'), null);
  assert.notEqual(validateJavaScriptSyntax('export function broken( { return ;', 'bad.js'), null);
});

test('Termux CLI pairing tokens hash, verify, reject invalid, and revoke cleanly', () => {
  const { record, rawToken } = createCliToken('Unit Test Phone');
  assert.equal(rawToken.startsWith('zyv_'), true);
  assert.equal(record.prefix.startsWith('zyv_'), true);
  assert.equal(listCliTokens().some((t) => t.id === record.id), true);

  const verified = verifyCliToken(rawToken);
  assert.equal(verified?.id, record.id);
  assert.equal(verifyCliToken('zyv_000000000000000000000000000000000000000000000000'), null);
  assert.equal(verifyCliToken('invalid-token'), null);

  assert.equal(deleteCliToken(record.id), true);
  assert.equal(verifyCliToken(rawToken), null);
});

test('3D GLB generator produces valid glTF 2.0 binary for every hero preset', async () => {
  const { MODEL_3D_PRESETS, buildGlbFromBlueprint } = await import('./model3dGenerator.ts');
  assert.equal(MODEL_3D_PRESETS.length >= 10, true);
  for (const preset of MODEL_3D_PRESETS) {
    const out = buildGlbFromBlueprint(preset);
    assert.equal(out.buffer.readUInt32LE(0), 0x46546c67, `GLB magic mismatch for ${preset.id}`);
    assert.equal(out.buffer.readUInt32LE(4), 2, `GLB version mismatch for ${preset.id}`);
    assert.equal(out.buffer.readUInt32LE(8), out.buffer.length, `GLB byte length mismatch for ${preset.id}`);
    assert.equal(out.vertices > 20, true, `Expected >20 vertices for ${preset.id}`);
    assert.equal(out.triangles > 10, true, `Expected >10 triangles for ${preset.id}`);
  }
});

test('AI capabilities and Asset generation tools each contain exactly 100 unique entries', async () => {
  const { AI_CAPABILITIES } = await import('./aiCapabilities.ts');
  const { ASSET_TOOLS } = await import('./assetTools.ts');
  assert.equal(AI_CAPABILITIES.length, 100);
  assert.equal(new Set(AI_CAPABILITIES.map((c) => c.id)).size, 100);
  assert.equal(new Set(AI_CAPABILITIES.map((c) => c.slug)).size, 100);

  assert.equal(ASSET_TOOLS.length, 100);
  assert.equal(new Set(ASSET_TOOLS.map((t) => t.id)).size, 100);
  assert.equal(new Set(ASSET_TOOLS.map((t) => t.slug)).size, 100);
});

test('Headless Godot templates and pure-TS ZIP exporter emit valid ZIP archives', async () => {
  const { GODOT_TEMPLATES, buildZipBuffer } = await import('./godotGenerator.ts');
  assert.equal(GODOT_TEMPLATES.length, 10);
  const zip = buildZipBuffer([
    { path: 'project.godot', content: 'config_version=5\n' },
    { path: 'README.md', content: '# Test Game\n' },
  ]);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.length > 60, true);
});

test('120K executable skill engine decodes, searches, and covers Godot 4.8', async () => {
  const { TOTAL_MEGA_CAPABILITIES, decodeMegaCapability, searchMegaCapabilities } = await import('./megaCapabilities.ts');
  assert.equal(TOTAL_MEGA_CAPABILITIES, 120000);
  const first = decodeMegaCapability(1);
  const last = decodeMegaCapability(120000);
  assert.equal(first.code, 'ZYV-000001');
  assert.equal(last.code, 'ZYV-120000');

  const hit = searchMegaCapabilities({ query: 'boss', engineId: 'godot-4.8', limit: 5 });
  assert.equal(hit.items.length > 0, true);
  assert.equal(hit.items[0].engineId, 'godot-4.8');
  assert.equal(hit.items[0].ext, 'gd');
});

test('Godot 4.8 mobile sync plugin ZIP builds cleanly and short pairing codes redeem once', async () => {
  const { buildGodotMobilePluginZip } = await import('./godotMobileBridge.ts');
  const { createPairingCode, redeemPairingCode, saveLearnedKnowledge, searchLearnedKnowledge } = await import('./db.ts');
  const zip = buildGodotMobilePluginZip('https://example.com', 'proj_demo');
  assert.equal(zip.readUInt32LE(0), 0x04034b50);

  const pc = createPairingCode('Test Android');
  assert.match(pc.code, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  const redeemed = redeemPairingCode(pc.code, { deviceLabel: 'Godot 4.8 Test' });
  assert.equal(Boolean(redeemed?.token.startsWith('zyv_')), true);
  assert.equal(redeemPairingCode(pc.code), null);

  if (redeemed) deleteCliToken(redeemed.record.id);

  saveLearnedKnowledge({ topic: 'Unit Test .gf Fragment', sourceExt: '.gf', summary: 'Keep mobile shader ALU low.' });
  const hits = searchLearnedKnowledge('.gf');
  assert.equal(hits.some((h) => h.topic === 'Unit Test .gf Fragment'), true);
});

test('deepReasoning maps effort levels, scales thinking traces, and audits workspace defects', async () => {
  const { mapEffortToGeminiThinking, buildThinkingTrace, runDeepWorkspaceAudit } = await import('./deepReasoning.ts');
  const { createProjectRecord, getDb } = await import('./db.ts');
  const { writeWorkspaceFile, getProjectDir } = await import('./workspace.ts');
  const fs = await import('node:fs');

  assert.equal(mapEffortToGeminiThinking('fast'), 'low');
  assert.equal(mapEffortToGeminiThinking('balanced'), 'medium');
  assert.equal(mapEffortToGeminiThinking('deep'), 'high');
  assert.equal(mapEffortToGeminiThinking('max'), 'high');

  const fastTrace = buildThinkingTrace({
    effort: 'fast',
    prompt: 'Quick tweak',
    contextSummary: 'Indexed 2 files',
    plannedSteps: ['Edit script'],
    findings: [],
    recalledCount: 0,
    createdProject: false,
  });
  const balancedTrace = buildThinkingTrace({
    effort: 'balanced',
    prompt: 'Add HUD',
    contextSummary: 'Indexed 2 files',
    plannedSteps: ['Design UI', 'Wire HUD'],
    findings: [],
    recalledCount: 1,
    createdProject: false,
  });
  const maxTrace = buildThinkingTrace({
    effort: 'max',
    prompt: 'Audit game',
    contextSummary: 'Indexed 4 files',
    plannedSteps: ['Index', 'Audit', 'Fix'],
    findings: [],
    recalledCount: 2,
    createdProject: true,
  });
  assert.equal(fastTrace.length, 1);
  assert.equal(balancedTrace.length, 2);
  assert.equal(maxTrace.length, 4);

  const testProjId = `proj_audit_test_${Date.now()}`;
  const project = createProjectRecord({
    id: testProjId,
    name: 'Audit Test Game',
    slug: `audit-test-${Date.now()}`,
    description: 'Temp project for audit unit test',
    vision: 'Audit verification',
    engine: 'godot4',
    engineVersion: '4.8',
    targetPlatform: 'android',
    genre: 'action',
    artDirection: 'stylized',
    cameraStyle: '3d-third-person',
    performanceProfile: 'balanced',
    multiplayerEnabled: false,
    permissionMode: 'AUTONOMOUS',
  });

  try {
    writeWorkspaceFile(project.id, 'scenes/Bad.tscn', '[gd_scene format=3]\n[ext_resource type="Script" path="res://scripts/missing.gd" id="1"]\n', { agentId: 'test', createCheckpoint: false });
    writeWorkspaceFile(project.id, 'scripts/hang.gd', 'extends Node\nfunc _ready():\n\twhile true:\n\t\tpass\n', { agentId: 'test', createCheckpoint: false });
    writeWorkspaceFile(project.id, 'scripts/broken.js', 'export function x() { return 1;\n', { agentId: 'test', createCheckpoint: false });

    const findings = runDeepWorkspaceAudit(project);
    assert.equal(findings.some((f) => f.filePath === 'scenes/Bad.tscn' && f.severity === 'warning'), true);
    assert.equal(findings.some((f) => f.filePath === 'scripts/hang.gd' && f.severity === 'error'), true);
    assert.equal(findings.some((f) => f.filePath === 'scripts/broken.js' && f.severity === 'error'), true);
  } finally {
    const dir = getProjectDir(project.id);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    getDb().prepare('DELETE FROM projects WHERE id = ?').run(project.id);
  }
});

test('shared zipExtract extracts valid entries, blocks zip-slip paths, and classifies assets', async () => {
  const { extractZipBytes, sanitizeArchivePath, classifyAssetKind, isTextFilePath } = await import('../shared/zipExtract.ts');
  const { buildZipBuffer } = await import('./godotGenerator.ts');

  const zipBuf = buildZipBuffer([
    { path: 'scripts/hero.gd', content: 'extends CharacterBody3D\nconst SPEED := 6.0\n' },
    { path: 'shaders/rim.gf', content: 'shader_type spatial;\n' },
    { path: '../escape.gd', content: 'bad' },
    { path: '__MACOSX/._junk', content: 'ignore' },
  ]);

  const result = await extractZipBytes(new Uint8Array(zipBuf));
  assert.deepEqual(
    result.entries.map((e) => e.path),
    ['scripts/hero.gd', 'shaders/rim.gf']
  );
  assert.equal(result.skipped.some((s) => s.path === '../escape.gd'), true);
  assert.equal(sanitizeArchivePath('../secret.txt'), null);
  assert.equal(sanitizeArchivePath('/etc/passwd'), null);
  assert.equal(sanitizeArchivePath('./scripts\\main.gd'), 'scripts/main.gd');
  assert.equal(classifyAssetKind('scripts/hero.gd'), 'script');
  assert.equal(classifyAssetKind('shaders/rim.gf'), 'shader');
  assert.equal(classifyAssetKind('assets/hero.glb'), 'model3d');
  assert.equal(isTextFilePath('scripts/hero.gd'), true);
  assert.equal(isTextFilePath('assets/hero.glb'), false);
});
