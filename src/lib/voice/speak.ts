import * as Speech from 'expo-speech';

/**
 * Local TTS for voice mode. Starts as soon as a sentence is ready so the user
 * hears audio before the full model reply finishes.
 */
export function stopSpeaking(): void {
  try {
    Speech.stop();
  } catch {
    // Best-effort.
  }
}

export function speakText(
  text: string,
  options?: { onDone?: () => void; onError?: () => void }
): void {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) {
    options?.onDone?.();
    return;
  }

  try {
    Speech.speak(clean, {
      language: 'en-US',
      rate: 1.05,
      onDone: () => options?.onDone?.(),
      onStopped: () => options?.onDone?.(),
      onError: () => options?.onError?.(),
    });
  } catch {
    options?.onError?.();
  }
}

/** Pull complete sentences from a growing buffer; leave the tail incomplete. */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let rest = buffer;
  const pattern = /([^.!?]+[.!?]+["']?\s*)/;

  while (true) {
    const match = pattern.exec(rest);
    if (!match || match.index !== 0) {
      break;
    }
    const piece = match[0].trim();
    if (piece) {
      sentences.push(piece);
    }
    rest = rest.slice(match[0].length);
  }

  return { sentences, rest };
}
