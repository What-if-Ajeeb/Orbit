import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance, usePressScale } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { haptic } from '@/platform/haptics/haptics';
import {
  TASK_WORKSPACE_TABS,
  type TaskSortMode,
  type TaskWorkspaceTab,
} from '@/engine/tasks/task-workspace';
import { radius, spacing } from '@/shared/theme/theme';

type Props = {
  tab: TaskWorkspaceTab;
  sort: TaskSortMode;
  query: string;
  searchOpen: boolean;
  onSelectTab: (tab: TaskWorkspaceTab) => void;
  onCycleSort: () => void;
  onToggleSearch: () => void;
  onQueryChange: (value: string) => void;
};

type TabItem = (typeof TASK_WORKSPACE_TABS)[number];

function TaskTab({
  item,
  selected,
  onPress,
}: {
  item: TabItem;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles(makeStyles);
  const reducedMotion = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(selected ? 1 : 0));
  const press = usePressScale(0.95);

  useEffect(() => {
    if (reducedMotion) {
      progress.setValue(selected ? 1 : 0);
      return;
    }

    Animated.timing(progress, {
      toValue: selected ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [progress, reducedMotion, selected]);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      hitSlop={3}
      onPress={() => {
        if (!selected) {
          haptic('selection');
        }

        onPress();
      }}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
    >
      <Animated.View style={[styles.tab, press.animatedStyle]}>
        <AppText variant="button" style={[styles.tabText, selected && styles.tabTextSelected]}>
          {item.label}
        </AppText>
        <Animated.View pointerEvents="none" style={[styles.underline, { opacity: progress }]} />
      </Animated.View>
    </Pressable>
  );
}

function SearchField({
  query,
  onChange,
}: {
  query: string;
  onChange: (value: string) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const entrance = useEntrance({ offsetY: -4, duration: 160 });

  return (
    <Animated.View style={[styles.searchRow, entrance]}>
      <Ionicons name="search-outline" size={16} color={colors.textFaint} />
      <AppTextInput
        value={query}
        onChangeText={onChange}
        placeholder="Search tasks"
        accessibilityLabel="Search tasks"
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.accent}
        style={styles.searchInput}
        autoCorrect={false}
        autoFocus
        returnKeyType="search"
        maxLength={120}
      />
    </Animated.View>
  );
}

export function TaskWorkspaceControls({
  tab,
  sort,
  query,
  searchOpen,
  onSelectTab,
  onCycleSort,
  onToggleSearch,
  onQueryChange,
}: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const isTaskTab = tab !== 'pulse';
  const sortPress = usePressScale(0.92);
  const searchPress = usePressScale(0.92);

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <ScrollView
          horizontal
          accessibilityRole="tablist"
          contentContainerStyle={styles.tabs}
          showsHorizontalScrollIndicator={false}
          style={styles.tabsScroll}
        >
          {TASK_WORKSPACE_TABS.map((item) => (
            <TaskTab
              key={item.id}
              item={item}
              selected={tab === item.id}
              onPress={() => onSelectTab(item.id)}
            />
          ))}
        </ScrollView>

        {isTaskTab ? (
          <View style={styles.actions}>
            <Animated.View style={sortPress.animatedStyle}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sort tasks: ${sort}. Change sort order`}
                hitSlop={8}
                onPress={() => {
                  haptic('selection');
                  onCycleSort();
                }}
                onPressIn={sortPress.onPressIn}
                onPressOut={sortPress.onPressOut}
                style={styles.iconButton}
              >
                <Ionicons name="swap-vertical-outline" size={19} color={colors.textMuted} />
              </Pressable>
            </Animated.View>
            <Animated.View style={searchPress.animatedStyle}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={searchOpen ? 'Close task search' : 'Search tasks'}
                accessibilityState={{ expanded: searchOpen }}
                hitSlop={8}
                onPress={onToggleSearch}
                onPressIn={searchPress.onPressIn}
                onPressOut={searchPress.onPressOut}
                style={[styles.iconButton, searchOpen && styles.iconButtonActive]}
              >
                <Ionicons
                  name={searchOpen ? 'close-outline' : 'search-outline'}
                  size={19}
                  color={searchOpen ? colors.accent : colors.textMuted}
                />
              </Pressable>
            </Animated.View>
          </View>
        ) : null}
      </View>

      {isTaskTab && searchOpen ? <SearchField query={query} onChange={onQueryChange} /> : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    wrap: {
      gap: spacing.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    tabsScroll: {
      flexGrow: 0,
      flexShrink: 1,
    },
    tabs: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    tab: {
      minHeight: 48,
      justifyContent: 'center',
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
    tabText: {
      color: colors.textMuted,
      fontSize: 15,
      fontWeight: '600',
    },
    tabTextSelected: {
      color: colors.text,
    },
    underline: {
      marginTop: 6,
      height: 2,
      width: '100%',
      borderRadius: 1,
      backgroundColor: colors.accent,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    iconButton: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    iconButtonActive: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      minHeight: 42,
    },
    searchInput: {
      flex: 1,
      color: colors.text,
      fontSize: 14,
      minHeight: 40,
    },
  });
