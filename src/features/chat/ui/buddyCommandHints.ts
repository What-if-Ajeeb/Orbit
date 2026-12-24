import { BUDDY_COMMAND_HINTS } from '@/engine/buddy/commands';

/** Returns the hashtag/slash Buddy inlines shown above the composer. */
export function buddyCommandHintsFor(value: string, enabled: boolean) {
  const trimmed = value.trimStart();
  const prefix = trimmed.startsWith('#')
    ? (trimmed.split(/\s/)[0] ?? '').toLowerCase()
    : '';
  const hints = prefix
    ? BUDDY_COMMAND_HINTS.filter((hint) => hint.command.startsWith(prefix))
    : BUDDY_COMMAND_HINTS;
  const active = enabled && (trimmed.startsWith('/') || trimmed.startsWith('#'));
  return { hints, show: active && hints.length > 0 };
}
