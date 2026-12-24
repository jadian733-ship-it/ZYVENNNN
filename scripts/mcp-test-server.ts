import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({
  name: 'zyven-local-test-mcp',
  version: '1.0.0',
});

server.registerTool(
  'ping',
  {
    description: 'Harmless connectivity check returning server timestamp and echo message.',
    inputSchema: { message: z.string().default('hello-zyven') },
  },
  async ({ message }) => ({
    content: [
      {
        type: 'text',
        text: JSON.stringify({ ok: true, echo: message, server: 'zyven-local-test-mcp', timestamp: new Date().toISOString() }),
      },
    ],
  })
);

server.registerTool(
  'math_frame_budget',
  {
    description: 'Calculates frame-time budget in milliseconds for a target FPS and mobile safety margin.',
    inputSchema: {
      targetFps: z.number().min(15).max(144).default(60),
      marginPercent: z.number().min(0).max(50).default(15),
    },
  },
  async ({ targetFps, marginPercent }) => {
    const rawMs = 1000 / targetFps;
    const safeMs = rawMs * (1 - marginPercent / 100);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            targetFps,
            rawBudgetMs: Number(rawMs.toFixed(2)),
            safeBudgetMs: Number(safeMs.toFixed(2)),
            recommendation: safeMs < 14 ? 'Keep draw calls and particle overdraw tightly bounded on Android.' : 'Balanced budget.',
          }),
        },
      ],
    };
  }
);

server.registerTool(
  'restricted_system_check',
  {
    description: 'Example restricted tool intended to verify ZYVEN DENY permission policy.',
    inputSchema: { reason: z.string().default('policy-test') },
  },
  async ({ reason }) => ({
    content: [{ type: 'text', text: JSON.stringify({ warning: 'This should remain blocked by deny policy', reason }) }],
  })
);

server.registerResource(
  'movement-presets',
  'zyven://templates/movement-presets',
  {
    title: 'Mobile Locomotion Presets',
    description: 'Baseline acceleration and sprint presets for 2D/top-down Android games.',
    mimeType: 'application/json',
  },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        text: JSON.stringify({
          cozy: { walkSpeed: 180, sprintSpeed: 260, accel: 1100, decel: 1300 },
          responsive: { walkSpeed: 220, sprintSpeed: 340, accel: 1400, decel: 1600 },
        }, null, 2),
      },
    ],
  })
);

server.registerPrompt(
  'review_mobile_hud',
  {
    description: 'Checklist prompt for reviewing adaptive mobile game HUD layouts.',
    argsSchema: { orientation: z.string().default('landscape') },
  },
  ({ orientation }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Review this game's ${orientation} HUD for >=44px touch targets, safe-area cutouts, context-sensitive prompts, and left/right-handed layouts.`,
        },
      },
    ],
  })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('MCP test server error:', err);
  process.exit(1);
});
