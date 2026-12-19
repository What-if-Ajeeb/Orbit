import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';

import {
  DEFAULT_VOICE_LANGUAGE,
  isVoiceLanguage,
  type VoiceLanguage,
} from '../model/languages';

const KEY = 'orbit.voice.language.v1';

/** Recognition and speaking language, stored with the existing local KV store. */
export function useVoiceLanguage() {
  const [language, setLanguageState] = useState<VoiceLanguage>(DEFAULT_VOICE_LANGUAGE);

  useEffect(() => {
    let active = true;

    void SecureStore.getItemAsync(KEY)
      .then((stored) => {
        if (active && isVoiceLanguage(stored)) {
          setLanguageState(stored);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  const setLanguage = useCallback((next: VoiceLanguage) => {
    setLanguageState(next);
    void SecureStore.setItemAsync(KEY, next).catch(() => undefined);
  }, []);

  return { language, setLanguage };
}
