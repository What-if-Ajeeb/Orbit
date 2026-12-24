import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import type { BuddyChatPanel } from '@/engine/buddy/chat-mode';
import { buddyMoodLabel } from '@/engine/buddy/labels';
import { getForm, getSpecies } from '@/engine/buddy/species';
import { AppText } from '@/shared/ui/AppText';
import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useAppTheme, useStyles } from '@/shared/theme/context';

import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatSurfaceProps } from './buddyChatTypes';
import { BuddyChatCollectionPanel } from './BuddyChatCollectionPanel';
import { BuddyChatCustomizePanel } from './BuddyChatCustomizePanel';
import { BuddyChatEvolvePanel } from './BuddyChatEvolvePanel';
import { BuddyChatHomePanel } from './BuddyChatHomePanel';
import { BuddyChatProfilePanel } from './BuddyChatProfilePanel';
import { BuddyChatProgressPanel } from './BuddyChatProgressPanel';
import { BuddyChatReactionsPanel } from './BuddyChatReactionsPanel';
import { BuddyChatTreePanel } from './BuddyChatTreePanel';

const TABS: {
  panel: BuddyChatPanel;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { panel: 'home', label: 'Home', icon: 'paw-outline' },
  { panel: 'profile', label: 'Profile', icon: 'person-outline' },
  { panel: 'collection', label: 'Collection', icon: 'grid-outline' },
  { panel: 'customize', label: 'Customize', icon: 'color-palette-outline' },
  { panel: 'evolve', label: 'Evolve', icon: 'sparkles-outline' },
  { panel: 'progress', label: 'Progress', icon: 'stats-chart-outline' },
  { panel: 'reactions', label: 'Reactions', icon: 'time-outline' },
  { panel: 'tree', label: 'Tree', icon: 'git-branch-outline' },
];

export function BuddyChatSurface({
  mode,
  panel,
  buddy,
  soul,
  soulPending,
  petPulse,
  onSelectPanel,
  onCommand,
  onModeChange,
  onBuddyChanged,
  onNotice,
  onGenerateSoul,
}: BuddyChatSurfaceProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeBuddyChatStyles);

  if (mode !== 'on') return null;

  const form = buddy ? getForm(buddy.currentFormId) : undefined;
  const species = buddy ? getSpecies(buddy.speciesId) : undefined;
  const displayName = buddy
    ? buddy.nickname?.trim() || form?.name || species?.name || 'Buddy'
    : 'Buddy';

  const panelProps = buddy
    ? {
        buddy,
        onBuddyChanged,
        onNotice,
        onSelectPanel,
        onCommand,
      }
    : null;

  let content = null;
  if (!panelProps) {
    content = (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.accent} />
        <AppText style={styles.loadingText}>Waking up your Buddy…</AppText>
      </View>
    );
  } else if (panel === 'profile') {
    content = <BuddyChatProfilePanel {...panelProps} />;
  } else if (panel === 'collection') {
    content = <BuddyChatCollectionPanel {...panelProps} />;
  } else if (panel === 'customize') {
    content = <BuddyChatCustomizePanel {...panelProps} />;
  } else if (panel === 'evolve') {
    content = <BuddyChatEvolvePanel {...panelProps} />;
  } else if (panel === 'progress') {
    content = <BuddyChatProgressPanel {...panelProps} />;
  } else if (panel === 'reactions') {
    content = <BuddyChatReactionsPanel {...panelProps} />;
  } else if (panel === 'tree') {
    content = <BuddyChatTreePanel {...panelProps} />;
  } else {
    content = (
      <BuddyChatHomePanel
        {...panelProps}
        onGenerateSoul={onGenerateSoul}
        petPulse={petPulse}
        soul={soul}
        soulPending={soulPending}
      />
    );
  }

  return (
    <View style={styles.panel} testID="buddy-chat-surface">
      <View style={styles.panelHeader}>
        {buddy ? (
          <BuddyAvatar
            formId={buddy.currentFormId}
            interactive={false}
            size={36}
            speciesId={buddy.speciesId}
          />
        ) : (
          <View style={styles.iconButton}>
            <Ionicons name="paw-outline" size={18} color={colors.accent} />
          </View>
        )}
        <View style={styles.headerCopy}>
          <AppText numberOfLines={1} style={styles.headerName}>
            {displayName}
          </AppText>
          <AppText numberOfLines={1} style={styles.headerMeta}>
            {buddy
              ? `Lv ${buddy.level} · ${buddyMoodLabel(buddy.mood)} · Bond ${buddy.bond}%`
              : 'Buddy mode'}
          </AppText>
        </View>
        <Pressable
          accessibilityLabel="Turn off Buddy mode"
          accessibilityRole="button"
          onPress={() => void onModeChange('off')}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
        >
          <Ionicons name="close" size={18} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.tabsContent}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
      >
        {TABS.map((tab) => {
          const active = panel === tab.panel;
          return (
            <Pressable
              accessibilityLabel={`Buddy ${tab.label}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              key={tab.panel}
              onPress={() => onSelectPanel(tab.panel)}
              style={[styles.tab, active && styles.tabActive]}
            >
              <Ionicons
                color={active ? colors.accent : colors.textMuted}
                name={tab.icon}
                size={13}
                style={styles.tabIcon}
              />
              <AppText style={[styles.tabText, active && styles.tabTextActive]}>
                {tab.label}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      {content}
    </View>
  );
}
