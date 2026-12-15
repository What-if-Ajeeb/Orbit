import Constants from 'expo-constants';
import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { Platform } from 'react-native';

export type VoiceDiagnostics = {
  device: string;
  android: string;
  appVersion: string;
  permission: string;
  recognitionAvailable: boolean;
  onDeviceSupported: boolean;
  services: string[];
  locales: string[];
  installedLocales: string[];
  ttsEngine: string;
  ttsVoices: number;
};

function deviceName(): string {
  const constants = Platform.constants as { Model?: string; Manufacturer?: string };
  return [constants.Manufacturer, constants.Model].filter(Boolean).join(' ') || 'unknown';
}

/**
 * Codes, booleans and counts only. This intentionally never reads transcripts,
 * audio or account data.
 */
export async function collectVoiceDiagnostics(): Promise<VoiceDiagnostics> {
  let permission = 'unknown';

  try {
    const status = await ExpoSpeechRecognitionModule.getPermissionsAsync();
    permission = status.granted ? 'granted' : status.canAskAgain ? 'denied' : 'blocked';
  } catch {
    permission = 'unknown';
  }

  let locales: string[] = [];
  let installedLocales: string[] = [];

  try {
    const supported = await ExpoSpeechRecognitionModule.getSupportedLocales({});
    locales = supported.locales;
    installedLocales = supported.installedLocales;
  } catch {
    // Older Android cannot answer.
  }

  let ttsVoices = 0;

  try {
    ttsVoices = (await Speech.getAvailableVoicesAsync()).length;
  } catch {
    ttsVoices = 0;
  }

  let recognitionAvailable = false;
  let onDeviceSupported = false;
  let services: string[] = [];

  try {
    recognitionAvailable = ExpoSpeechRecognitionModule.isRecognitionAvailable();
  } catch {
    recognitionAvailable = false;
  }

  try {
    onDeviceSupported = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();
  } catch {
    onDeviceSupported = false;
  }

  try {
    services = ExpoSpeechRecognitionModule.getSpeechRecognitionServices();
  } catch {
    services = [];
  }

  return {
    device: deviceName(),
    android: String(Platform.Version),
    appVersion: Constants.expoConfig?.version ?? 'unknown',
    permission,
    recognitionAvailable,
    onDeviceSupported,
    services,
    locales,
    installedLocales,
    ttsEngine: 'system',
    ttsVoices,
  };
}

export function diagnosticsReport(
  diagnostics: VoiceDiagnostics,
  state: string,
  events: readonly { type: string; at: number; code?: string }[]
): string {
  const localeList = diagnostics.locales.slice(0, 20).join(', ') || 'none';
  const lines = [
    `device: ${diagnostics.device}`,
    `android: ${diagnostics.android}`,
    `app: ${diagnostics.appVersion}`,
    `permission: ${diagnostics.permission}`,
    `recognitionAvailable: ${diagnostics.recognitionAvailable}`,
    `onDeviceSupported: ${diagnostics.onDeviceSupported}`,
    `services: ${diagnostics.services.join(', ') || 'none'}`,
    `locales: ${localeList}`,
    `installedLocales: ${diagnostics.installedLocales.join(', ') || 'none'}`,
    `ttsEngine: ${diagnostics.ttsEngine}`,
    `ttsVoices: ${diagnostics.ttsVoices}`,
    `state: ${state}`,
    'events:',
    ...events.map((event) => `  ${event.at} ${event.type}${event.code ? ` ${event.code}` : ''}`),
  ];

  return lines.join('\n');
}
