import type { Context } from 'cordis';

import { OrbitAgent } from '@/engine/harness/plugins/orbit-agent';
import { OrbitLlm } from '@/engine/harness/plugins/orbit-llm';
import { OrbitMcp } from '@/engine/harness/plugins/orbit-mcp';
import { OrbitSession } from '@/engine/harness/plugins/orbit-session';
import { OrbitTools } from '@/engine/harness/plugins/orbit-tools';

/**
 * Standalone plugin factory: mounts Orbit's five spine plugins. The in-app
 * boot (`src/engine/harness/spine/boot.tsx`) already mounts the same plugins.
 */
export async function OrbitApp(ctx: Context): Promise<void> {
  await ctx.use(OrbitSession);
  await ctx.use(OrbitTools);
  await ctx.use(OrbitLlm);
  await ctx.use(OrbitMcp);
  await ctx.use(OrbitAgent);
}
