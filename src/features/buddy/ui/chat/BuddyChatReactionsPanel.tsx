import Ionicons from '@expo/vector-icons/Ionicons';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { listBuddyReactions, type BuddyReactionRecord } from '@/engine/buddy/index';
import {
  buddyAnimationLabel,
  buddyEventLabel,
  buddyMoodLabel,
  buddyPresentationLabel,
} from '@/engine/buddy/labels';
import { useSession } from '@/platform/auth/context';
import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles } from '@/shared/theme/context';

import { useBuddyReactions } from '../../state/reactions-context';
import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatPanelProps } from './buddyChatTypes';

function timeLabel(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function BuddyChatReactionsPanel({ buddy, onNotice }: BuddyChatPanelProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeBuddyChatStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const { recent } = useBuddyReactions();
  const [stored, setStored] = useState<BuddyReactionRecord[]>([]);

  useEffect(() => {
    if (userId == null) return;
    let cancelled = false;
    void listBuddyReactions(db, userId, 100)
      .then((rows) => {
        if (!cancelled) setStored(rows);
      })
      .catch((error) => {
        console.warn('Buddy reaction history could not load.', error);
        onNotice('Could not load reaction history.');
      });
    return () => {
      cancelled = true;
    };
  }, [buddy.id, db, onNotice, userId]);

  const history = stored.length > 0 ? stored : recent;

  return (
    <ScrollView
      contentContainerStyle={styles.panelScroll}
      showsVerticalScrollIndicator={false}
      style={styles.panelBody}
      testID="buddy-chat-panel-reactions"
    >
      {history.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="sparkles-outline" size={24} color={colors.accent} />
          <AppText style={styles.emptyTitle}>No reactions yet</AppText>
          <AppText style={styles.emptyText}>
            Buddy reactions appear here when tasks, tools, approvals or interactions happen.
          </AppText>
        </View>
      ) : (
        history.map((item, index) => (
          <View
            key={`${item.eventKey}:${item.createdAt}:${index}`}
            style={styles.reactionCard}
          >
            <View style={styles.reactionHeader}>
              <AppText style={styles.reactionType}>{buddyEventLabel(item.eventType)}</AppText>
              <AppText style={styles.reactionTime}>{timeLabel(item.createdAt)}</AppText>
            </View>
            <AppText style={styles.reactionMessage}>{item.message}</AppText>
            <AppText style={styles.reactionMeta}>
              {buddyAnimationLabel(item.animation)} · {buddyMoodLabel(item.mood)} ·{' '}
              {buddyPresentationLabel(item.presentation)}
            </AppText>
          </View>
        ))
      )}
    </ScrollView>
  );
}
