import type { ProjectRecord, QaCheckResult, QaRunRecord } from '../shared/types.ts';
import { saveQaRun, logActivity, listAssets } from './db.ts';
import { parseProjectSceneHierarchy, validateJavaScriptSyntax } from './engineAdapters.ts';
import { getEnvironmentDiagnostics } from './envDiagnostics.ts';
import { scanForSecrets } from './security.ts';
import { collectTextFiles } from './workspace.ts';

export function runProjectQa(project: ProjectRecord, bindHost: string, port: number): QaRunRecord {
  const results: QaCheckResult[] = [];
  const files = collectTextFiles(project.id);
  const byPath = new Map(files.map((f) => [f.relPath, f.content]));
  const env = getEnvironmentDiagnostics(bindHost, port);

  // 1. Structure check
  results.push({
    id: 'structure-files',
    category: 'Structure',
    name: 'Project workspace contains source files',
    status: files.length > 0 ? 'passed' : 'failed',
    severity: 'critical',
    message: files.length > 0 ? `${files.length} text/config files verified on disk.` : 'No files found in project workspace.',
  });

  // 2. Engine config validation
  const configPath = project.engine === 'godot4' ? 'project.godot' : 'game.config.json';
  const configText = byPath.get(configPath);
  if (!configText) {
    results.push({
      id: 'engine-config',
      category: 'Configuration',
      name: `${configPath} present and valid`,
      status: 'failed',
      severity: 'critical',
      filePath: configPath,
      message: `Missing required ${configPath}.`,
    });
  } else if (configPath.endsWith('.json')) {
    try {
      const parsed = JSON.parse(configText) as Record<string, unknown>;
      results.push({
        id: 'engine-config',
        category: 'Configuration',
        name: `${configPath} present and valid`,
        status: 'passed',
        severity: 'info',
        filePath: configPath,
        message: `Valid JSON config (engine=${String(parsed.engine ?? 'unknown')}).`,
      });
    } catch (err) {
      results.push({
        id: 'engine-config',
        category: 'Configuration',
        name: `${configPath} present and valid`,
        status: 'failed',
        severity: 'critical',
        filePath: configPath,
        message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  } else {
    const hasMain = configText.includes('run/main_scene=');
    results.push({
      id: 'engine-config',
      category: 'Configuration',
      name: 'project.godot configuration check',
      status: hasMain ? 'passed' : 'failed',
      severity: hasMain ? 'info' : 'high',
      filePath: configPath,
      message: hasMain ? 'Main scene entry detected in project.godot.' : 'Missing run/main_scene entry.',
    });
  }

  // 3. Validate all JSON files in workspace
  let jsonErrors = 0;
  for (const f of files) {
    if (f.relPath.endsWith('.json')) {
      try {
        JSON.parse(f.content);
      } catch (err) {
        jsonErrors++;
        results.push({
          id: `json-${f.relPath}`,
          category: 'Syntax',
          name: `JSON syntax: ${f.relPath}`,
          status: 'failed',
          severity: 'high',
          filePath: f.relPath,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
  if (jsonErrors === 0) {
    results.push({
      id: 'json-all',
      category: 'Syntax',
      name: 'All workspace JSON files parse cleanly',
      status: 'passed',
      severity: 'info',
      message: `Verified ${files.filter((f) => f.relPath.endsWith('.json')).length} JSON files.`,
    });
  }

  // 4. JavaScript syntax checks (without executing untrusted code)
  const jsFiles = files.filter((f) => f.relPath.endsWith('.js') || f.relPath.endsWith('.mjs'));
  let jsErrors = 0;
  for (const f of jsFiles) {
    const err = validateJavaScriptSyntax(f.content, f.relPath);
    if (err) {
      jsErrors++;
      results.push({
        id: `js-${f.relPath}`,
        category: 'Syntax',
        name: `JS syntax: ${f.relPath}`,
        status: 'failed',
        severity: 'high',
        filePath: f.relPath,
        message: err,
      });
    }
  }
  if (jsFiles.length > 0 && jsErrors === 0) {
    results.push({
      id: 'js-all',
      category: 'Syntax',
      name: 'JavaScript syntax check',
      status: 'passed',
      severity: 'info',
      message: `Parsed ${jsFiles.length} JS file(s) with no syntax errors.`,
    });
  } else if (project.engine === 'godot4') {
    const gdFiles = files.filter((f) => f.relPath.endsWith('.gd'));
    results.push({
      id: 'gd-check',
      category: 'Syntax',
      name: 'GDScript compiler check',
      status: env.godotVersion ? 'not_tested' : 'blocked',
      severity: 'medium',
      message: env.godotVersion
        ? `Godot CLI detected (${env.godotVersion}), run headless check manually.`
        : `Godot 4 CLI is not installed; ${gdFiles.length} .gd file(s) could not be compiled.`,
    });
  }

  // 5. Scene hierarchy check
  const sceneInfo = parseProjectSceneHierarchy(project);
  results.push({
    id: 'scene-parse',
    category: 'Scenes',
    name: 'Scene hierarchy validation',
    status: sceneInfo.sceneFile && sceneInfo.nodes.length > 0 ? 'passed' : 'failed',
    severity: sceneInfo.nodes.length > 0 ? 'info' : 'high',
    filePath: sceneInfo.sceneFile ?? undefined,
    message: sceneInfo.sceneFile
      ? `Parsed ${sceneInfo.nodes.length} node(s) from ${sceneInfo.sceneFile}.`
      : 'No scene file found (.scene.json or .tscn).',
  });

  // 6. Asset manifest & broken-reference check
  const assets = listAssets(project.id);
  const missingAssets = assets.filter((a) => !byPath.has(a.path));
  results.push({
    id: 'asset-refs',
    category: 'Assets',
    name: 'Registered asset references exist on disk',
    status: missingAssets.length === 0 ? 'passed' : 'failed',
    severity: missingAssets.length === 0 ? 'info' : 'high',
    message:
      missingAssets.length === 0
        ? `All ${assets.length} registered asset record(s) resolve inside workspace.`
        : `${missingAssets.length} missing asset file(s): ${missingAssets.map((m) => m.path).join(', ')}`,
  });

  // 7. Mobile VFX/Performance budget check
  const vfxFile = byPath.get('assets/vfx/ambient_dust.vfx.json');
  if (vfxFile) {
    try {
      const vfx = JSON.parse(vfxFile) as { pooling?: { maxParticles?: number } };
      const count = vfx.pooling?.maxParticles ?? 0;
      const budgetLimit = project.performanceProfile === 'low-end' ? 100 : 250;
      results.push({
        id: 'perf-vfx-budget',
        category: 'Performance',
        name: 'VFX particle budget for target profile',
        status: count <= budgetLimit ? 'passed' : 'failed',
        severity: count <= budgetLimit ? 'info' : 'medium',
        filePath: 'assets/vfx/ambient_dust.vfx.json',
        message: `${count} max particles vs ${budgetLimit} budget for "${project.performanceProfile}" profile.`,
      });
    } catch {
      // already flagged by JSON check
    }
  } else {
    results.push({
      id: 'perf-vfx-budget',
      category: 'Performance',
      name: 'VFX particle budget check',
      status: 'not_tested',
      severity: 'info',
      message: 'No VFX preset file created yet.',
    });
  }

  // 8. Secret boundary scan
  const secretHits: Array<{ file: string; line: number; pattern: string }> = [];
  for (const f of files) {
    for (const hit of scanForSecrets(f.content)) {
      secretHits.push({ file: f.relPath, line: hit.line, pattern: hit.pattern });
    }
  }
  results.push({
    id: 'security-secrets',
    category: 'Security',
    name: 'Workspace secret scan',
    status: secretHits.length === 0 ? 'passed' : 'failed',
    severity: secretHits.length === 0 ? 'info' : 'critical',
    message:
      secretHits.length === 0
        ? `Scanned ${files.length} workspace file(s); no hardcoded API key or private key patterns detected.`
        : `Found ${secretHits.length} potential secret(s): ${secretHits.map((h) => `${h.file}:${h.line}`).join(', ')}`,
  });

  // 9. Engine runtime / Android APK export honesty check
  results.push({
    id: 'build-android-apk',
    category: 'Build & Export',
    name: 'Android APK export pipeline',
    status: 'blocked',
    severity: 'info',
    message:
      'Android SDK / Godot export templates are not installed in this runtime environment. Web Canvas HTML export is available instead.',
  });

  const summary = {
    passed: results.filter((r) => r.status === 'passed').length,
    failed: results.filter((r) => r.status === 'failed').length,
    blocked: results.filter((r) => r.status === 'blocked').length,
    notTested: results.filter((r) => r.status === 'not_tested').length,
  };

  const run = saveQaRun(project.id, summary, results);
  logActivity({
    projectId: project.id,
    agentId: 'qa-engineer',
    category: 'qa',
    level: summary.failed > 0 ? 'warning' : 'info',
    message: `QA run complete: ${summary.passed} passed · ${summary.failed} failed · ${summary.blocked} blocked · ${summary.notTested} not tested`,
    metadata: { qaRunId: run.id, summary },
  });
  return run;
}
