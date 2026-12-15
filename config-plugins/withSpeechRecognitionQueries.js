const { withAndroidManifest } = require('@expo/config-plugins');

const RECOGNITION_ACTION = 'android.speech.RecognitionService';

/**
 * Android 11+ package visibility: without this <queries> entry the app cannot
 * see the system speech recognizer, so availability checks and start() fail.
 */
module.exports = function withSpeechRecognitionQueries(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    manifest.queries = manifest.queries ?? [];

    const exists = manifest.queries.some((query) =>
      (query.intent ?? []).some((intent) =>
        (intent.action ?? []).some(
          (action) => action?.$?.['android:name'] === RECOGNITION_ACTION
        )
      )
    );

    if (!exists) {
      manifest.queries.push({
        intent: [{ action: [{ $: { 'android:name': RECOGNITION_ACTION } }] }],
      });
    }

    return modConfig;
  });
};
