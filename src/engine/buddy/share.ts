/**
 * Share helper for the identity-only Buddy card.
 *
 * The image is captured on demand by the caller and shared through the same
 * file/share path already used for artifacts. No database rows, buddy fields,
 * chat messages or progression values are included.
 */

import { shareArtifactFile } from '@/engine/artifacts/export';
import type { UserBuddy } from '@/engine/buddy/types';

export function buddyCardFileName(buddy: UserBuddy): string {
  const suffix = String(buddy.id).replace(/[^a-zA-Z0-9_-]/g, '_');
  const species = buddy.speciesId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `orbit-buddy-${species}-${suffix}.png`;
}

export async function shareBuddyCard(uri: string, buddy: UserBuddy): Promise<void> {
  await shareArtifactFile({
    uri,
    fileName: buddyCardFileName(buddy),
    mimeType: 'image/png',
  });
}
