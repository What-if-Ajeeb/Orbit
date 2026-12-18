import { useLocalSearchParams } from 'expo-router';

import { VoiceScreen } from '@/features/voice/ui/VoiceScreen';

export default function VoiceRoute() {
  const { c, agentId, channelId } = useLocalSearchParams<{
    c?: string;
    agentId?: string;
    channelId?: string;
  }>();
  const conversationId = c && Number.isFinite(Number(c)) ? Number(c) : null;

  return (
    <VoiceScreen
      conversationId={conversationId}
      agentId={agentId}
      channelId={channelId ?? null}
    />
  );
}
