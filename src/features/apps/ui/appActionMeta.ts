import type Ionicons from '@expo/vector-icons/Ionicons';

import type { AppActionKind } from '@/engine/app-connector/types';

export const APP_ACTION_UI: Record<
  AppActionKind,
  { label: string; icon: keyof typeof Ionicons.glyphMap; verb: string }
> = {
  send_message: { label: 'Message', icon: 'chatbubble-outline', verb: 'send a message' },
  compose_email: { label: 'Email', icon: 'mail-outline', verb: 'write an email' },
  call: { label: 'Call', icon: 'call-outline', verb: 'start a call' },
  open_url: { label: 'Link', icon: 'open-outline', verb: 'open a link' },
  create_note: { label: 'Note', icon: 'document-text-outline', verb: 'create a note' },
  share: { label: 'Share', icon: 'share-social-outline', verb: 'share text' },
  launch: { label: 'Open', icon: 'apps-outline', verb: 'open the app' },
};

export function categoryLabel(category: string): string {
  return category
    .split(/[_-]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
