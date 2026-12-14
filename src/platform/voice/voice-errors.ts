/** Shared, calm speech error copy for dictation and voice mode. */
export function friendlyVoiceError(
  code: string | undefined,
  message: string | undefined
): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone or speech recognition permission was denied.';
    case 'no-speech':
    case 'speech-timeout':
      return 'No speech was detected. Try again.';
    case 'audio-capture':
      return 'The microphone could not be started.';
    case 'network':
      return 'Speech recognition needs a network connection right now.';
    case 'busy':
    case 'too-many-requests':
      return 'Speech recognition is busy. Try again in a moment.';
    default:
      return message?.trim() || 'Voice input failed. Please try again.';
  }
}
