import type { GoogleConnectionId } from './types';

/**
 * Tool names are mapped locally so importing this module never loads the
 * OAuth/network stack. The lookup is deliberately explicit: unknown tools must
 * not inherit a connected-account approval.
 */
const GOOGLE_TOOL_ACCOUNTS: Record<string, GoogleConnectionId> = {
  google_gmail_search: 'gmail',
  google_gmail_read: 'gmail',
  google_gmail_draft: 'gmail',
  google_gmail_send: 'gmail',
  google_calendar_search: 'google_calendar',
  google_calendar_create: 'google_calendar',
  google_calendar_update: 'google_calendar',
  google_drive_search: 'google_drive',
  google_drive_read: 'google_drive',
  google_drive_trash: 'google_drive',
};

const SLACK_TOOL_NAMES = new Set(['slack_channels_list']);

/** Stable account key for approval binding. Reads metadata only, never tokens or network. */
export async function connectionAccountKey(
  userId: number,
  toolName: string
): Promise<string | null> {
  const googleId = GOOGLE_TOOL_ACCOUNTS[toolName];

  try {
    if (SLACK_TOOL_NAMES.has(toolName)) {
      const { getSlackConnectionIdentity } = await import('./slack');
      const identity = await getSlackConnectionIdentity(userId);
      return identity ? `slack:${identity}` : null;
    }

    if (googleId) {
      const { getGoogleConnectionIdentity } = await import('./google');
      const identity = await getGoogleConnectionIdentity(userId, googleId);
      return identity ? `${googleId}:${identity}` : null;
    }
  } catch {
    // If SecureStore or an integration module is unavailable, fall back to an
    // explicit unidentified key so saved approvals cannot be reused blindly.
    return null;
  }

  return null;
}
