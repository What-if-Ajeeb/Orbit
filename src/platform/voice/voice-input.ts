import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';

import { friendlyVoiceError } from './voice-errors';
import { acquire, owns, release } from './speechOwner';

const MAX_TRANSCRIPT_CHARS = 1500;

export type VoiceInput = {
  /** Unknown until the device recognition service has been probed. */
  available: boolean | null;
  listening: boolean;
  error: string | null;
  start: (currentText: string) => Promise<void>;
  stop: () => void;
  /** `restore` puts back the draft text from before dictation started. */
  cancel: (restore?: boolean) => void;
};

/**
 * Android speech-to-text for the agent composer. Interim results replace the
 * live draft; final results are committed to the text captured when the
 * session started. Audio is never persisted or sent anywhere by this module —
 * the recognizer is the platform service, and only the resulting text is
 * handed back to the composer.
 */
export function useVoiceInput(
  onTranscript: (text: string) => void,
  language?: string
): VoiceInput {
  const [available] = useState<boolean | null>(() => {
    try {
      return ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      return false;
    }
  });
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const baseRef = useRef('');
  const ownerRef = useRef<number | null>(null);
  const emitRef = useRef(onTranscript);

  useEffect(() => {
    emitRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    return () => {
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Recognition may already be stopped; abort is best-effort on unmount.
      }

      if (ownerRef.current !== null) {
        release('dictation', ownerRef.current);
        ownerRef.current = null;
      }
    };
  }, []);

  useSpeechRecognitionEvent('start', () => {
    if (ownerRef.current === null || !owns('dictation', ownerRef.current)) {
      return;
    }

    setListening(true);
  });

  useSpeechRecognitionEvent('result', (event) => {
    if (ownerRef.current === null || !owns('dictation', ownerRef.current)) {
      return;
    }

    const spoken = (event.results ?? [])
      .map((result) => result.transcript)
      .join(' ')
      .trim();

    if (!spoken) {
      return;
    }

    const separator = baseRef.current ? ' ' : '';
    const draft = `${baseRef.current}${separator}${spoken}`.slice(0, MAX_TRANSCRIPT_CHARS);

    if (event.isFinal) {
      baseRef.current = draft;
    }

    emitRef.current(draft);
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (ownerRef.current === null || !owns('dictation', ownerRef.current)) {
      return;
    }

    setListening(false);

    // An abort is our own cancellation (send pressed, unmount, cancel button),
    // not a failure the user needs to see.
    if (event.error === 'aborted') {
      return;
    }

    setError(friendlyVoiceError(event.error, event.message));
    release('dictation', ownerRef.current);
    ownerRef.current = null;
  });

  useSpeechRecognitionEvent('end', () => {
    if (ownerRef.current === null || !owns('dictation', ownerRef.current)) {
      return;
    }

    setListening(false);
    release('dictation', ownerRef.current);
    ownerRef.current = null;
  });

  const start = useCallback(async (currentText: string) => {
    setError(null);

    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();

      if (!permission.granted) {
        setError('Microphone permission is required for voice input.');
        return;
      }

      baseRef.current = currentText.trim().slice(0, MAX_TRANSCRIPT_CHARS);
      ownerRef.current = acquire('dictation');
      ExpoSpeechRecognitionModule.start({
        lang: language?.trim() || Intl.DateTimeFormat().resolvedOptions().locale || 'en-US',
        interimResults: true,
        continuous: false,
        maxAlternatives: 1,
        androidIntentOptions: { EXTRA_LANGUAGE_MODEL: 'web_search' },
      });
    } catch {
      setError('Voice input could not be started on this device.');
    }
  }, [language]);

  const stop = useCallback(() => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      setListening(false);
    }
  }, []);

  const cancel = useCallback((restore = false) => {
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // Already stopped.
    }

    setListening(false);

    if (ownerRef.current !== null) {
      if (restore) {
        emitRef.current(baseRef.current);
      }

      release('dictation', ownerRef.current);
      ownerRef.current = null;
    }
  }, []);

  return { available, listening, error, start, stop, cancel };
}
