import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

export type SpeechOwner = 'none' | 'dictation' | 'voice';

let owner: SpeechOwner = 'none';
let generation = 0;

function abortNative(): void {
  try {
    ExpoSpeechRecognitionModule.abort();
  } catch {
    // The recognizer may already be inactive.
  }
}

/**
 * One native recognizer, one owner. A new owner aborts the previous session so
 * two mounted hooks can never write into each other's transcript.
 */
export function acquire(next: Exclude<SpeechOwner, 'none'>): number {
  if (owner !== 'none') {
    abortNative();
  }

  owner = next;
  generation += 1;
  return generation;
}

export function release(next: SpeechOwner, token?: number): void {
  if (owner === next && (token === undefined || token === generation)) {
    owner = 'none';
    generation += 1;
  }
}

export function owns(next: SpeechOwner, token: number): boolean {
  return owner === next && generation === token;
}

export function currentSpeechOwner(): SpeechOwner {
  return owner;
}
