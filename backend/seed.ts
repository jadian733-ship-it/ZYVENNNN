import path from 'node:path';
import {
  createProjectRecord,
  createTaskRecord,
  listMcpServers,
  listProjects,
  logActivity,
  updateSettings,
  upsertMcpServer,
  upsertMemory,
} from './db.ts';
import { scaffoldProjectWorkspace } from './engineAdapters.ts';
import { createProjectCheckpoint } from './workspace.ts';

/**
 * Seeds a real starter project and a disconnected local test MCP server profile
 * ONLY on an empty database. Never overwrites existing user projects or records.
 */
export function ensureInitialSeed(): void {
  const existingProjects = listProjects();
  if (existingProjects.length === 0) {
    const starter = createProjectRecord({
      id: 'proj_signal_runner',
      name: 'Signal Relay',
      slug: 'signal-relay',
      description: 'Top-down exploration prototype focused on responsive mobile locomotion, relay activation, and clean ambient presentation.',
      vision: 'Build a smooth, battery-friendly exploration game where players navigate an outpost, activate three relay beacons, and experience context-sensitive touch/keyboard controls.',
      engine: 'web-canvas',
      engineVersion: 'HTML5 Canvas / ES Modules',
      targetPlatform: 'android-mobile',
      genre: 'exploration-arcade',
      artDirection: 'minimal-industrial-slate',
      cameraStyle: 'top-down-follow',
      performanceProfile: 'balanced',
      multiplayerEnabled: false,
      permissionMode: 'AUTONOMOUS',
    });

    const fileCount = scaffoldProjectWorkspace(starter);
    upsertMemory(starter.id, 'vision', 'core_loop', 'Explore outpost, activate 3 relay beacons, avoid cluttered controls.', 'creative-director');
    upsertMemory(starter.id, 'constraint', 'mobile_budget', 'Keep particle pool <=180, target 60 FPS on balanced Android hardware, >=44px touch targets.', 'performance-engineer');
    createProjectCheckpoint(starter.id, 'Initial project scaffold', 'Created initial starter project workspace', 'technical-director');

    const t1 = createTaskRecord({
      projectId: starter.id,
      title: 'Scaffold core Web Canvas foundation',
      description: 'Write game.config.json, main.scene.json, movement controller, and runnable index.html.',
      ownerAgent: 'technical-director',
      reviewerAgent: 'creative-director',
      priority: 'critical',
      targetFiles: ['game.config.json', 'scenes/main.scene.json', 'src/systems/movement.js', 'src/main.js'],
      status: 'completed',
      currentStep: `Completed (${fileCount} workspace files created)`,
    });

    const t2 = createTaskRecord({
      projectId: starter.id,
      title: 'Configure adaptive mobile HUD layout',
      description: 'Generate safe-area-aware HUD layout with context-sensitive interaction prompt rules.',
      ownerAgent: 'ui-ux-director',
      reviewerAgent: 'creative-director',
      priority: 'high',
      dependsOn: [t1.id],
      targetFiles: ['ui/hud.layout.json'],
      status: 'queued',
      currentStep: 'Ready to execute',
    });

    createTaskRecord({
      projectId: starter.id,
      title: 'Add mobile-budgeted ambient VFX preset',
      description: 'Configure pooled particle preset respecting the balanced Android budget.',
      ownerAgent: 'vfx-director',
      reviewerAgent: 'performance-engineer',
      priority: 'medium',
      dependsOn: [t2.id],
      targetFiles: ['assets/vfx/ambient_dust.vfx.json'],
      status: 'queued',
      currentStep: 'Waiting on dependencies',
    });

    updateSettings({ activeProjectId: starter.id });
    logActivity({
      projectId: starter.id,
      agentId: 'technical-director',
      category: 'project',
      level: 'info',
      message: `Initialized starter project "${starter.name}" with ${fileCount} real workspace files.`,
      metadata: { engine: starter.engine },
    });
  }

  const existingMcp = listMcpServers();
  if (existingMcp.length === 0) {
    const testServerScript = path.resolve(process.cwd(), 'scripts', 'mcp-test-server.ts');
    upsertMcpServer({
      id: 'mcp_zyven_test',
      name: 'ZYVEN Local Test MCP',
      description: 'Real local STDIO MCP server (official SDK) for testing live connection, capability discovery, harmless tool execution, and DENY policies.',
      transport: 'stdio',
      command: 'tsx',
      args: [testServerScript],
      enabled: true,
      allowLoopback: false,
      projectScopeId: null,
      allowedAgents: ['*'],
      toolPolicies: {
        ping: 'allow',
        math_frame_budget: 'allow',
        restricted_system_check: 'deny',
      },
      timeoutMs: 12000,
    });
  }
}
