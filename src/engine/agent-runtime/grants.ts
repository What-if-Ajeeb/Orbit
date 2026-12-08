import type { CapabilityGrant } from '@/engine/agent-runtime/types';

/**
 * The single definition of "this grant still authorizes this tool".
 *
 * Catalog building, toolset availability and execution all read grants, and
 * they must agree: if the catalog advertises a tool that the executor refuses,
 * the model plans around a capability it does not have. Comparing only
 * `toolName` here was exactly that bug for revoked and expired grants.
 */
export function isActiveGrant(
  grant: CapabilityGrant,
  toolName: string,
  now: number = Date.now()
): boolean {
  return (
    grant.toolName === toolName &&
    (grant.status ?? 'active') !== 'revoked' &&
    (!grant.expiresAt || grant.expiresAt > now)
  );
}

/** True when at least one grant for `toolName` is still active. */
export function hasActiveGrant(
  grants: readonly CapabilityGrant[],
  toolName: string,
  now: number = Date.now()
): boolean {
  return grants.some((grant) => isActiveGrant(grant, toolName, now));
}
