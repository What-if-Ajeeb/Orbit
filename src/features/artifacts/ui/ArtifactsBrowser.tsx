import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/shared/ui/EmptyState';
import { FormError } from '@/shared/ui/FormError';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SidebarButton } from '@/components/SidebarButton';
import { Skeleton } from '@/shared/ui/Skeleton';
import { TextField } from '@/shared/ui/TextField';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useBottomContentInset } from '@/hooks/useBottomContentInset';
import { useEntrance, usePressScale } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import {
  ArtifactStore,
  artifactTypeLabel,
  type ArtifactFilter,
  type ArtifactSummary,
  type ArtifactType,
} from '@/engine/artifacts/index';
import { formatDateTime } from '@/shared/utils/dates';
import { haptic } from '@/platform/haptics/haptics';
import { animateNextLayout } from '@/shared/utils/layout-animation';
import { fonts, layout, radius, spacing } from '@/shared/theme/theme';

const FILTERS: { id: ArtifactFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'markdown', label: 'Documents' },
  { id: 'html', label: 'Pages' },
  { id: 'svg', label: 'Graphics' },
  { id: 'code', label: 'Code' },
];

const TYPE_ICONS: Record<ArtifactType, keyof typeof Ionicons.glyphMap> = {
  markdown: 'document-text-outline',
  html: 'globe-outline',
  svg: 'image-outline',
  code: 'code-slash-outline',
};

type ArtifactsBrowserProps = {
  title: string;
  subtitle: string;
  headerExtra?: ReactNode;
  emptyTitle?: string;
  emptyMessage?: string;
};

function ArtifactRow({
  item,
  index,
  onOpen,
  onDelete,
}: {
  item: ArtifactSummary;
  index: number;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const entrance = useEntrance({
    delay: Math.min(index, 8) * 28,
    offsetY: 6,
    duration: 190,
  });
  const press = usePressScale(0.985);
  const label = artifactTypeLabel(item.type);

  return (
    <Animated.View style={entrance}>
      <Animated.View style={press.animatedStyle}>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${item.title}, ${label} version ${item.currentVersion}`}
            accessibilityHint="Long press, or use the More button, to delete."
            accessibilityActions={[{ name: 'delete', label: 'Delete deliverable' }]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'delete') {
                onDelete();
              }
            }}
            onPress={onOpen}
            onPressIn={press.onPressIn}
            onPressOut={press.onPressOut}
            onLongPress={onDelete}
            style={styles.rowMain}
          >
            <View style={styles.iconWrap}>
              <Ionicons name={TYPE_ICONS[item.type]} size={20} color={colors.accent} />
            </View>
            <View style={styles.rowText}>
              <Text numberOfLines={1} style={styles.rowTitle}>
                {item.title}
              </Text>
              <Text style={styles.rowMeta}>
                {label} · v{item.currentVersion} · {formatDateTime(item.updatedAt)}
              </Text>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`More options for ${item.title}`}
            hitSlop={8}
            onPress={onDelete}
            style={({ pressed }) => [styles.rowAction, pressed && styles.rowActionPressed]}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.textFaint} />
          </Pressable>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

function FilterChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const styles = useStyles(makeStyles);
  const press = usePressScale(0.96);

  return (
    <Animated.View style={press.animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        hitSlop={2}
        onPress={() => {
          if (!active) {
            haptic('selection');
          }

          onPress();
        }}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={[styles.filterChip, active && styles.filterChipActive]}
      >
        <Text style={[styles.filterText, active && styles.filterTextActive]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Shared artifact library used by Artifacts and Make. Make adds starter
 * templates above the same versioned, user-scoped deliverable list, so both
 * screens read and delete exactly the same rows.
 */
export function ArtifactsBrowser({
  title,
  subtitle,
  headerExtra,
  emptyTitle = 'No artifacts yet',
  emptyMessage = 'Ask Orbit to make a document, page, graphic, or code file and it will appear here.',
}: ArtifactsBrowserProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomContentInset();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const store = useMemo(() => new ArtifactStore(db), [db]);
  const reducedMotion = useReducedMotion();

  const [items, setItems] = useState<ArtifactSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ArtifactFilter>('all');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setLoaded(true);
      return;
    }

    try {
      const rows = await store.list(user.id);
      setItems(rows);
      setError(null);
    } catch (loadError) {
      console.warn('Could not load artifacts.', loadError);
      setError('Could not load your artifacts.');
    } finally {
      setLoaded(true);
      setRefreshing(false);
    }
  }, [store, user]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const visibleItems = useMemo(() => {
    const needle = query.trim().toLowerCase();

    return items.filter((item) => {
      if (filter !== 'all' && item.type !== filter) {
        return false;
      }

      if (!needle) {
        return true;
      }

      return (
        item.title.toLowerCase().includes(needle) ||
        artifactTypeLabel(item.type).toLowerCase().includes(needle)
      );
    });
  }, [filter, items, query]);

  const confirmDelete = useCallback(
    (item: ArtifactSummary) => {
      if (!user) {
        return;
      }

      Alert.alert(
        'Delete artifact?',
        `“${item.title}” and its version history will be permanently deleted.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                try {
                  await store.remove(user.id, item.id);

                  if (!reducedMotion) {
                    animateNextLayout();
                  }

                  setItems((previous) => previous.filter((entry) => entry.id !== item.id));
                  haptic('warning');
                } catch (deleteError) {
                  console.warn('Could not delete artifact.', deleteError);
                  setError('Could not delete this artifact.');
                }
              })();
            },
          },
        ]
      );
    },
    [reducedMotion, store, user]
  );

  const openArtifact = useCallback(
    (id: string) => {
      router.push({ pathname: '/artifact', params: { id } });
    },
    [router]
  );

  const openAgent = useCallback(() => {
    router.navigate(`/chat?n=1&t=${Date.now()}` as Href);
  }, [router]);

  const isFiltered = query.trim().length > 0 || filter !== 'all';

  return (
    <View style={styles.root}>
      <FlatList
        data={visibleItems}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <ArtifactRow
            item={item}
            index={index}
            onOpen={() => openArtifact(item.id)}
            onDelete={() => confirmDelete(item)}
          />
        )}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <ScreenHeader
              title={title}
              subtitle={subtitle}
              left={<SidebarButton onPress={openSidebar} />}
            />

            <View style={styles.searchWrap}>
              <TextField
                label="Search"
                placeholder="Search deliverables"
                value={query}
                onChangeText={setQuery}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filters}
            >
              {FILTERS.map((option) => (
                <FilterChip
                  key={option.id}
                  label={option.label}
                  active={filter === option.id}
                  onPress={() => {
                    if (!reducedMotion) {
                      animateNextLayout();
                    }

                    setFilter(option.id);
                  }}
                />
              ))}
            </ScrollView>

            {headerExtra}

            {error ? <FormError message={error} onDismiss={() => setError(null)} /> : null}

            {!loaded ? (
              <View style={styles.skeletons}>
                <Skeleton height={72} radius={radius.md} />
                <Skeleton height={72} radius={radius.md} />
                <Skeleton height={72} radius={radius.md} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loaded ? (
            <EmptyState
              icon={isFiltered ? 'search-outline' : 'cube-outline'}
              title={isFiltered ? 'No matching deliverables' : emptyTitle}
              message={isFiltered ? 'Try a different search or filter.' : emptyMessage}
              actionLabel={isFiltered ? undefined : 'Open Agent'}
              onAction={isFiltered ? undefined : openAgent}
            />
          ) : undefined
        }
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.md, paddingBottom: bottomInset },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.surface}
          />
        }
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      width: '100%',
      maxWidth: layout.contentMaxWidth,
      alignSelf: 'center',
      paddingHorizontal: layout.gutter,
    },
    headerBlock: {
      gap: spacing.md,
      marginBottom: spacing.md,
    },
    searchWrap: {},
    filters: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    filterChip: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
    },
    filterChipActive: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    filterText: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '600',
    },
    filterTextActive: {
      color: colors.accent,
    },
    skeletons: {
      gap: spacing.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'stretch',
      marginBottom: spacing.sm,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      overflow: 'hidden',
    },
    rowMain: {
      flex: 1,
      minHeight: 72,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    rowAction: {
      width: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
    },
    rowActionPressed: {
      backgroundColor: colors.surfaceAlt,
    },
    iconWrap: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
    },
    rowText: {
      flex: 1,
      gap: 2,
    },
    rowTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 16,
      fontWeight: '600',
    },
    rowMeta: {
      color: colors.textMuted,
      fontSize: 12,
    },
  });
