import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect } from 'react';
import { Platform } from 'react-native';

/**
 * Let the device follow its own orientation. app.json already requests the
 * default orientation; this controller only releases any stale native lock.
 */
export function OrientationController() {
  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        if (!cancelled) {
          await ScreenOrientation.unlockAsync();
        }
      } catch (error) {
        console.warn('Could not release the device orientation lock.', error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
