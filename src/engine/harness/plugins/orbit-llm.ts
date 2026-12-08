import { Service, type Context } from 'cordis';

import { aiProviderRegistry } from '@/engine/ai/provider-registry';
import type { AiProviderAdapter } from '@/engine/ai/provider-registry';
import { registerBuiltInAiAdapters } from '@/engine/ai/providers';

/**
 * LLM adapter registry plugin. Built-in adapters are also registered at module
 * load so chat works before the spine boots; this service exposes the same
 * registry to plugins through `ctx.llm.register()`.
 */
export class OrbitLlm extends Service<OrbitLlm> {
  static readonly name = 'llm';

  constructor(ctx: Context) {
    super(ctx, 'llm');

    // Idempotent: re-mounting replaces the same three adapters.
    registerBuiltInAiAdapters();
  }

  register(adapter: AiProviderAdapter): void {
    aiProviderRegistry.register(adapter, { replace: true });
  }

  unregister(id: string): boolean {
    return aiProviderRegistry.unregister(id);
  }

  list(): AiProviderAdapter[] {
    return aiProviderRegistry.list();
  }

  get(id: string): AiProviderAdapter | null {
    return aiProviderRegistry.get(id);
  }
}
