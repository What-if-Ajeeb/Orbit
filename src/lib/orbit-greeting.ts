/**
 * One greeting source for every deterministic Orbit path.
 *
 * The full system-mode introduction is only shown once per conversation; later
 * greetings reuse the short line so the same paragraph never repeats.
 */
export const ORBIT_SHORT_GREETING = 'Namaste! Main Orbit hoon. Batao, aaj kya karna hai?';

export const ORBIT_GREETING_MARKER = 'Namaste! Main Orbit hoon';

export function hasOrbitGreeting(
  messages: readonly { role: string; content: string }[]
): boolean {
  return messages.some(
    (message) =>
      message.role === 'assistant' && message.content.includes(ORBIT_GREETING_MARKER)
  );
}
