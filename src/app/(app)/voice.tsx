import { useLocalSearchParams } from 'expo-router';

import { VoiceScreen } from '@/features/voice/ui/VoiceScreen';

export default function VoiceRoute() {
  const { c } = useLocalSearchParams<{ c?: string }>();
  const conversationId = c && Number.isFinite(Number(c)) ? Number(c) : null;

  return <VoiceScreen conversationId={conversationId} />;
}
