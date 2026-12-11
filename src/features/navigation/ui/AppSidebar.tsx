import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  BackHandler,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Brand } from '@/shared/ui/Brand';
import { ChannelsSection } from '@/features/channels';
import { useSession } from '@/platform/auth/context';
import { usePluginSnapshot } from '@/features/plugins';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { getChatStore, type Conversation } from '@/engine/chat/chat';
import { layout, motion, radius, spacing, typography } from '@/shared/theme/theme';

type NavItem = {
  label: string;
  href: Href;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
};

type SidebarVariant = 'overlay' | 'persistent';

type SidebarContentProps = {
  variant?: SidebarVariant;
  collapsed?: boolean;
  active?: boolean;
  onCollapse?: () => void;
  onNavigate: (href: Href) => void;
  style?: StyleProp<ViewStyle>;
  /** Bottom safe-area inset owned by the surrounding shell. */
  bottomInset?: number;
};

/** Destinations grouped under More. Channels is an expandable row of its own. */
export const MORE_NAV_ITEMS: NavItem[] = [
  {
    label: 'Projects',
    href: '/projects' as Href,
    icon: 'briefcase-outline',
    activeIcon: 'briefcase',
  },
  {
    label: 'Plugins',
    href: '/plugins' as Href,
    icon: 'extension-puzzle-outline',
    activeIcon: 'extension-puzzle',
  },
  {
    label: 'Marketplace',
    href: '/marketplace' as Href,
    icon: 'storefront-outline',
    activeIcon: 'storefront',
  },
  { label: 'Buddy', href: '/buddy', icon: 'paw-outline', activeIcon: 'paw' },
];

const RECENT_LIMIT = 8;

/**
 * Developer mode has no persisted setting yet. When Settings grows a toggle,
 * read it here; until then app-owned channels stay hidden from the drawer.
 */
export const DEVELOPER_MODE_DEFAULT = false;

export function useDeveloperMode(): boolean {
  return DEVELOPER_MODE_DEFAULT;
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase();
}

export function chatLink(params: Record<string, string | number>): Href {
  const query = Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');

  return `/chat?${query}&t=${Date.now()}` as Href;
}

export function isNavActive(pathname: string, href: Href): boolean {
  const target = String(href);

  if (target === '/') {
    return pathname === '/' || pathname === '/index';
  }

  return pathname === target || pathname.startsWith(`${target}/`);
}

function navIcon(name: string): keyof typeof Ionicons.glyphMap {
  return name in Ionicons.glyphMap
    ? (name as keyof typeof Ionicons.glyphMap)
    : 'extension-puzzle-outline';
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Shared sidebar contents. The overlay drawer and the persistent tablet sidebar
 * render the same recents, More destinations, channels and bottom actions.
 */
export function SidebarContent({
  variant = 'overlay',
  collapsed = false,
  active = true,
  onCollapse,
  onNavigate,
  style,
  bottomInset = 0,
}: SidebarContentProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const { user } = useSession();
  const db = useSQLiteContext();
  const pathname = usePathname();
  const snapshot = usePluginSnapshot();
  const developerMode = useDeveloperMode();
  const [recents, setRecents] = useState<Conversation[]>([]);
  const [channelsExpanded, setChannelsExpanded] = useState(true);
  const [renameTarget, setRenameTarget] = useState<Conversation | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const userId = user?.id;
  const navigation = snapshot.navigation ?? [];

  useEffect(() => {
    if (!active || userId === undefined) {
      return;
    }

    let mounted = true;

    void (async () => {
      try {
        const list = await getChatStore(db).listConversations(userId, 50, undefined, {
          excludeChannels: true,
        });

        if (mounted) {
          setRecents(list.filter((item) => item.messageCount > 0).slice(0, RECENT_LIMIT));
        }
      } catch (loadError) {
        console.warn('Could not load recent chats.', loadError);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [active, db, userId]);

  if (!user) {
    return null;
  }

  function navigate(href: Href) {
    onNavigate(href);
  }

  function openRecentMenu(chat: Conversation) {
    Alert.alert(chat.title, 'Recent chat', [
      {
        text: 'Rename',
        onPress: () => {
          setRenameDraft(chat.title);
          setRenameTarget(chat);
        },
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => confirmDeleteRecent(chat),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function saveRename() {
    if (!renameTarget || userId === undefined) {
      return;
    }

    const title = renameDraft.replace(/\s+/g, ' ').trim();

    if (!title) {
      return;
    }

    const target = renameTarget;
    setRenameTarget(null);

    try {
      const updated = await getChatStore(db).renameConversation(userId, target.id, title);
      setRecents((current) =>
        current.map((chat) => (chat.id === updated.id ? updated : chat))
      );
    } catch (renameError) {
      Alert.alert('Rename failed', errorMessage(renameError, 'Please try again.'));
    }
  }

  function confirmDeleteRecent(chat: Conversation) {
    Alert.alert(
      'Delete chat?',
      `“${chat.title}” and its messages will be permanently deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void deleteRecent(chat);
          },
        },
      ]
    );
  }

  async function deleteRecent(chat: Conversation) {
    if (userId === undefined) {
      return;
    }

    try {
      await getChatStore(db).deleteConversation(userId, chat.id);
      setRecents((current) => current.filter((item) => item.id !== chat.id));
    } catch (deleteError) {
      Alert.alert('Delete failed', errorMessage(deleteError, 'Please try again.'));
    }
  }

  function renderMoreRow(item: NavItem) {
    const activeItem = isNavActive(pathname, item.href);

    return (
      <Pressable
        key={item.label}
        accessibilityRole="button"
        accessibilityLabel={`Open ${item.label}`}
        accessibilityState={{ selected: activeItem }}
        onPress={() => navigate(item.href)}
        style={({ pressed }) => [
          collapsed ? styles.railRow : styles.moreRow,
          activeItem && styles.rowActive,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons
          name={activeItem ? item.activeIcon : item.icon}
          size={collapsed ? 20 : 18}
          color={activeItem ? colors.accent : colors.textMuted}
        />
        {!collapsed ? (
          <Text
            numberOfLines={1}
            style={[styles.moreLabel, activeItem && styles.moreLabelActive]}
          >
            {item.label}
          </Text>
        ) : null}
      </Pressable>
    );
  }

  const channelDestinationActive = pathname.startsWith('/channels/');

  function renderChannelsRow() {
    const activeItem = channelDestinationActive && !channelsExpanded;

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Channels"
        accessibilityState={{ expanded: channelsExpanded, selected: activeItem }}
        onPress={() => setChannelsExpanded((value) => !value)}
        style={({ pressed }) => [
          collapsed ? styles.railRow : styles.moreRow,
          activeItem && styles.rowActive,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons
          name="chatbubbles-outline"
          size={collapsed ? 20 : 18}
          color={activeItem ? colors.accent : colors.textMuted}
        />
        {!collapsed ? (
          <>
            <Text
              numberOfLines={1}
              style={[styles.moreLabel, activeItem && styles.moreLabelActive]}
            >
              Channels
            </Text>
            <Ionicons
              name={channelsExpanded ? 'chevron-down' : 'chevron-forward'}
              size={14}
              color={colors.textFaint}
            />
          </>
        ) : null}
      </Pressable>
    );
  }

  return (
    <View style={[styles.content, collapsed && styles.contentRail, style]}>
      <View style={[styles.headerRow, collapsed && styles.headerRowRail]}>
        <Brand size={30} />
        {!collapsed ? (
          <Text accessibilityRole="header" style={styles.wordmark}>
            Orbit
          </Text>
        ) : null}
        {onCollapse ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            hitSlop={8}
            onPress={onCollapse}
            style={({ pressed }) => [styles.collapseButton, pressed && styles.pressed]}
          >
            <Ionicons
              name={collapsed ? 'chevron-forward' : 'chevron-back'}
              size={20}
              color={colors.textMuted}
            />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        style={styles.navScroll}
        contentContainerStyle={styles.navContent}
        showsVerticalScrollIndicator={false}
      >
        {!collapsed ? (
          <View testID="sidebar-recents" style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>Recents</Text>
            {recents.length === 0 ? (
              <Text style={styles.recentEmpty}>
                Nothing recent yet. Chats you open will show up here.
              </Text>
            ) : (
              recents.map((chat) => (
                <Pressable
                  key={chat.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open chat ${chat.title}`}
                  accessibilityHint="Long press to rename or delete"
                  delayLongPress={400}
                  onLongPress={() => openRecentMenu(chat)}
                  onPress={() => navigate(chatLink({ c: chat.id }))}
                  style={({ pressed }) => [styles.recentRow, pressed && styles.pressed]}
                >
                  <Text ellipsizeMode="tail" numberOfLines={1} style={styles.recentTitle}>
                    {chat.title}
                  </Text>
                </Pressable>
              ))
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open chat history"
              onPress={() => navigate('/conversations' as Href)}
              style={({ pressed }) => [styles.viewAllRow, pressed && styles.pressed]}
            >
              <Text style={styles.viewAllLabel}>View all</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.textFaint} />
            </Pressable>
          </View>
        ) : null}

        <View testID="sidebar-more" style={styles.sectionBlock}>
          {!collapsed ? <Text style={styles.sectionLabel}>More</Text> : null}
          {MORE_NAV_ITEMS.map(renderMoreRow)}
          {renderChannelsRow()}
        </View>

        {channelsExpanded ? (
          <ChannelsSection
            collapsed={collapsed}
            embedded
            expanded
            systemChannelsVisible={developerMode}
            onNavigate={navigate}
          />
        ) : null}

        {!collapsed && variant === 'overlay' && navigation.length > 0 ? (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionLabel}>Plugin apps</Text>
              {navigation.map((entry) => {
                const activeItem = pathname.startsWith(`/plugin/${entry.pluginId}`);

                return (
                  <Pressable
                    key={`${entry.pluginId}:${entry.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: activeItem }}
                    onPress={() => navigate(entry.path as Href)}
                    style={({ pressed }) => [
                      styles.moreRow,
                      activeItem && styles.rowActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name={navIcon(entry.icon)}
                      size={18}
                      color={activeItem ? colors.accent : colors.textMuted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[styles.moreLabel, activeItem && styles.moreLabelActive]}
                    >
                      {entry.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}
      </ScrollView>

      <View
        testID="sidebar-bottom-bar"
        style={[
          styles.bottomBar,
          { paddingBottom: bottomInset + spacing.md },
          collapsed && styles.bottomBarRail,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          accessibilityState={{ selected: pathname.startsWith('/settings') }}
          onPress={() => navigate('/settings')}
          style={({ pressed }) => [
            styles.roundButton,
            pathname.startsWith('/settings') && styles.roundButtonActive,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name="settings-outline"
            size={22}
            color={pathname.startsWith('/settings') ? colors.accent : colors.textMuted}
          />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New chat"
          onPress={() => navigate(chatLink({ n: 1 }))}
          style={({ pressed }) => [
            styles.roundPrimary,
            collapsed && styles.roundPrimaryRail,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons name="add" size={24} color={colors.onInverse} />
        </Pressable>
      </View>

      <Modal
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}
        transparent
        visible={renameTarget !== null}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.renameBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close rename dialog"
            onPress={() => setRenameTarget(null)}
            style={styles.renameBackdropPress}
          />
          <View accessibilityViewIsModal style={styles.renameCard}>
            <Text accessibilityRole="header" style={styles.renameTitle}>
              Rename chat
            </Text>
            <Text style={styles.renameDescription}>
              Give this conversation a short, clear name.
            </Text>
            <TextInput
              accessibilityLabel="Chat title"
              autoFocus
              maxLength={80}
              onChangeText={setRenameDraft}
              onSubmitEditing={() => void saveRename()}
              returnKeyType="done"
              style={styles.renameInput}
              value={renameDraft}
            />
            <View style={styles.renameActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel rename"
                onPress={() => setRenameTarget(null)}
                style={({ pressed }) => [
                  styles.renameButton,
                  styles.renameSecondary,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.renameSecondaryText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save chat title"
                onPress={() => void saveRename()}
                style={({ pressed }) => [
                  styles.renameButton,
                  styles.renamePrimary,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.renamePrimaryText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

/** Phone and tablet-portrait overlay drawer. */
export function AppSidebar() {
  const styles = useStyles(makeStyles);
  const { isOpen, open, close } = useSidebar();
  const { user } = useSession();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(0));
  const [dragX] = useState(() => new Animated.Value(0));

  const panelWidth = width * 0.82;

  useEffect(() => {
    Animated.timing(progress, {
      toValue: isOpen ? 1 : 0,
      duration: isOpen ? motion.normal + 40 : motion.fast + 60,
      easing: isOpen ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [isOpen, progress]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });

    return () => subscription.remove();
  }, [close, isOpen]);

  // Deep links and notification taps can change routes without using navigate().
  const lastPathname = useRef(pathname);

  useEffect(() => {
    if (lastPathname.current !== pathname) {
      lastPathname.current = pathname;

      if (isOpen) {
        close();
      }
    }
  }, [close, isOpen, pathname]);

  const settleDrag = useCallback(() => {
    Animated.timing(dragX, {
      toValue: 0,
      duration: motion.fast,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [dragX]);

  const openResponder = useMemo(
    () =>
      PanResponder.create({
        // Never claim a touch on start: this 24px strip sits above every
        // screen, so claiming on start would swallow taps meant for the UI
        // underneath. A horizontal move still claims the gesture.
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          !isOpen && gesture.dx > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_event, gesture) => {
          dragX.setValue(Math.max(0, Math.min(panelWidth, gesture.dx)));
        },
        onPanResponderRelease: (_event, gesture) => {
          settleDrag();

          if (gesture.dx > 48 || gesture.vx > 0.35) {
            open();
          }
        },
        onPanResponderTerminate: () => settleDrag(),
      }),
    [dragX, isOpen, open, panelWidth, settleDrag]
  );

  const closeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          isOpen && gesture.dx < -8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_event, gesture) => {
          dragX.setValue(Math.max(-panelWidth, Math.min(0, gesture.dx)));
        },
        onPanResponderRelease: (_event, gesture) => {
          settleDrag();

          if (gesture.dx < -Math.min(80, panelWidth * 0.25) || gesture.vx < -0.35) {
            close();
          }
        },
        onPanResponderTerminate: () => settleDrag(),
      }),
    [close, dragX, isOpen, panelWidth, settleDrag]
  );

  if (!user) {
    return null;
  }

  const backdropOpacity = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-panelWidth - 24, 0],
  });
  const panelTranslateX = Animated.add(translateX, dragX);

  function navigate(href: Href) {
    close();
    router.navigate(href);
  }

  return (
    <Animated.View
      pointerEvents={isOpen ? 'auto' : 'box-none'}
      style={styles.overlay}
      accessibilityViewIsModal={isOpen}
    >
      <Animated.View
        pointerEvents={isOpen ? 'auto' : 'none'}
        style={[styles.backdrop, { opacity: backdropOpacity }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={close}
          style={styles.backdropPress}
        />
      </Animated.View>

      {!isOpen ? (
        <View
          accessibilityLabel="Swipe right to open navigation"
          style={styles.edgeZone}
          {...openResponder.panHandlers}
        >
          <View style={styles.edgeHandle} />
        </View>
      ) : null}

      <Animated.View
        pointerEvents={isOpen ? 'auto' : 'none'}
        accessibilityElementsHidden={!isOpen}
        importantForAccessibility={isOpen ? 'auto' : 'no-hide-descendants'}
        onAccessibilityEscape={close}
        style={[
          styles.panel,
          {
            width: panelWidth,
            paddingTop: insets.top + spacing.md,
            transform: [{ translateX: panelTranslateX }],
          },
        ]}
        {...closeResponder.panHandlers}
      >
        <SidebarContent
          active={isOpen}
          bottomInset={insets.bottom}
          onNavigate={navigate}
        />
      </Animated.View>
    </Animated.View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    overlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 60,
      elevation: 60,
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
    },
    backdropPress: {
      flex: 1,
    },
    edgeZone: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      width: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    edgeHandle: {
      width: 3,
      height: 48,
      borderRadius: 2,
      backgroundColor: colors.accentSoft,
    },
    panel: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.background,
      borderRightWidth: StyleSheet.hairlineWidth,
      borderRightColor: colors.border,
      paddingHorizontal: spacing.md,
    },
    content: {
      flex: 1,
    },
    contentRail: {
      alignItems: 'center',
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.xs,
      paddingBottom: spacing.md,
    },
    headerRowRail: {
      flexDirection: 'column',
      gap: spacing.sm,
      paddingHorizontal: 0,
    },
    wordmark: {
      flex: 1,
      color: colors.text,
      ...typography.title,
    },
    collapseButton: {
      width: layout.iconButton,
      height: layout.iconButton,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    navScroll: {
      flex: 1,
    },
    navContent: {
      gap: spacing.md,
      paddingBottom: spacing.sm,
    },
    sectionBlock: {
      gap: 2,
    },
    sectionLabel: {
      color: colors.textMuted,
      ...typography.bodySmall,
      fontWeight: '600',
      paddingHorizontal: spacing.sm + 2,
      marginBottom: spacing.xs,
    },
    moreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
    },
    moreLabel: {
      flex: 1,
      color: colors.textMuted,
      ...typography.body,
    },
    moreLabelActive: {
      color: colors.accent,
      fontWeight: '600',
    },
    rowActive: {
      backgroundColor: colors.accentSoft,
    },
    railRow: {
      width: layout.touchTarget + 8,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
    },
    recentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
    },
    recentTitle: {
      flex: 1,
      color: colors.text,
      ...typography.bodySmall,
    },
    recentEmpty: {
      color: colors.textFaint,
      ...typography.bodySmall,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs,
    },
    viewAllRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
    },
    viewAllLabel: {
      color: colors.textMuted,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: spacing.sm,
    },
    bottomBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    bottomBarRail: {
      flexDirection: 'column',
      alignItems: 'center',
      gap: spacing.sm,
    },
    roundButton: {
      width: layout.touchTarget,
      height: layout.touchTarget,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    roundButtonActive: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    roundPrimary: {
      width: layout.touchTarget,
      height: layout.touchTarget,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.inverse,
    },
    roundPrimaryRail: {
      marginTop: spacing.xs,
    },
    renameBackdrop: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.lg,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
    },
    renameBackdropPress: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    },
    renameCard: {
      width: '100%',
      maxWidth: 420,
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    renameTitle: {
      color: colors.text,
      ...typography.section,
    },
    renameDescription: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    renameInput: {
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      color: colors.text,
      ...typography.body,
    },
    renameActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    renameButton: {
      minWidth: 88,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
    },
    renameSecondary: {
      backgroundColor: colors.surfaceAlt,
    },
    renamePrimary: {
      backgroundColor: colors.inverse,
    },
    renameSecondaryText: {
      color: colors.text,
      ...typography.button,
    },
    renamePrimaryText: {
      color: colors.onInverse,
      ...typography.button,
    },
    pressed: {
      opacity: 0.8,
    },
  });
