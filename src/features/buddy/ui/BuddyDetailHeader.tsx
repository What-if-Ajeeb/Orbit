import type { Href } from 'expo-router';

import { DetailTopBar } from '@/features/navigation';

export function BuddyDetailHeader({ title }: { title: string }) {
  return <DetailTopBar title={title} fallback={'/buddy' as Href} />;
}
