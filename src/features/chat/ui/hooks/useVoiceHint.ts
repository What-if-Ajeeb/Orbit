import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';

export const VOICE_HINT_KEY = 'orbit.voiceHintSeen.v1';

/** One-time composer/voice hint, stored in the existing local flag. */
export function useVoiceHint() {
  const [voiceHintVisible, setVoiceHintVisible] = useState(false);

  useEffect(() => {
    let active = true;

    void SecureStore.getItemAsync(VOICE_HINT_KEY)
      .then((seen) => {
        if (active && !seen) {
          setVoiceHintVisible(true);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  const dismissVoiceHint = useCallback(() => {
    setVoiceHintVisible(false);
    void SecureStore.setItemAsync(VOICE_HINT_KEY, '1').catch(() => undefined);
  }, []);

  return { dismissVoiceHint, voiceHintVisible };
}
