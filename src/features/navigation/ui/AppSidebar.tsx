import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  BackHandler,
  Easing,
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
import { useScope } from '@/features/navigation/state/scope-context';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { ChoiceSheet } from '@/shared/ui/ChoiceSheet';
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
};

/** The six destinations from the ORBIT sidebar reference. */
export const PRIMARY_NAV_ITEMS: NavItem[] = [
  { label: 'Chats', href: '/chat', icon: 'chatbubbles-outline', activeIcon: 'chatbubbles' },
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
  { label: 'Settings', href: '/settings', icon: 'settings-outline', activeIcon: 'settings' },
];

const RECENT_LIMIT = 5;
const MORE_NAV_ITEMS = PRIMARY_NAV_ITEMS.filter(
  (item) => item.label !== 'Chats' && item.label !== 'Settings'
);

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

  if (target === '/plugins') {
    return pathname === '/plugins' || pathname.startsWith('/plugins/') || pathname.startsWith('/plugin/');
  }

  return pathname === target || pathname.startsWith(`${target}/`);
}

/**
 * Shared sidebar contents. The overlay drawer and the persistent tablet sidebar
 * render the same destinations, channels, recents and account footer.
 */
export function SidebarContent({
  collapsed = false,
  active = true,
  onCollapse,
  onNavigate,
  style,
}: SidebarContentProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const { user } = useSession();
  const { scope, setScope } = useScope();
  const db = useSQLiteContext();
  const [recents, setRecents] = useState<Conversation[]>([]);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [renaming, setRenaming] = useState<Conversation | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const userId = user?.id;

  const loadRecents = useCallback(async () => {
    if (userId === undefined) {
      return [];
    }

    const list = await getChatStore(db).listConversations(userId, 50, undefined, {
      excludeChannels: true,
    });
    return list.filter((item) => item.messageCount > 0).slice(0, RECENT_LIMIT);
  }, [db, userId]);

  useEffect(() => {
    if (!active) {
      return;
    }

    let cancelled = false;
    void loadRecents()
      .then((list) => {
        if (!cancelled) {
          setRecents(list);
        }
      })
      .catch((loadError) => console.warn('Could not load recent chats.', loadError));

    return () => {
      cancelled = true;
    };
  }, [active, loadRecents]);

  const refreshRecents = useCallback(async () => {
    try {
      setRecents(await loadRecents());
    } catch (loadError) {
      console.warn('Could not load recent chats.', loadError);
    }
  }, [loadRecents]);

  if (!user) {
    return null;
  }

  function navigate(href: Href) {
    onNavigate(href);
  }

  function openRecentActions(chat: Conversation) {
    Alert.alert(chat.title, undefined, [
      {
        text: 'Rename',
        onPress: () => {
          setRenaming(chat);
          setRenameValue(chat.title);
        },
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          if (userId === undefined) return;
          void getChatStore(db)
            .deleteConversation(userId, chat.id)
            .then(refreshRecents)
            .catch(() => Alert.alert('Delete failed', 'The chat could not be deleted.'));
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function saveRecentTitle(title: string) {
    const chat = renaming;
    setRenaming(null);

    if (!chat || userId === undefined) return;

    void getChatStore(db)
      .renameConversation(userId, chat.id, title)
      .then(refreshRecents)
      .catch(() => Alert.alert('Rename failed', 'The chat could not be renamed.'));
  }

  return (
    <View style={[styles.content, collapsed && styles.contentRail, style]}>
      <View style={[styles.headerRow, collapsed && styles.headerRowRail]}>
        <Brand size={30} />
        {!collapsed ? (
          <Text accessibilityRole="header" style={styles.wordmark}>
            ORBIT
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
        <ChannelsSection
          collapsed={collapsed}
          onNavigate={navigate}
          scope={scope}
          onSelectScope={setScope}
        />

        {!collapsed ? (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionLabel}>Recents</Text>
              {recents.length === 0 ? (
                <Text style={styles.recentEmpty}>Your conversations will show up here.</Text>
              ) : (
                recents.map((chat) => (
                  <Pressable
                    key={chat.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open chat ${chat.title}`}
                    accessibilityHint="Long press to rename or delete"
                    onPress={() => navigate(chatLink({ c: chat.id }))}
                    onLongPress={() => openRecentActions(chat)}
                    style={({ pressed }) => [styles.recentRow, pressed && styles.pressed]}
                  >
                    <Text numberOfLines={1} style={styles.recentTitle}>
                      {chat.title}
                    </Text>
                  </Pressable>
                ))
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open chat history"
                onPress={() => navigate('/conversations' as Href)}
                style={({ pressed }) => [styles.recentRow, pressed && styles.pressed]}
              >
                <Text style={styles.recentTitle}>All conversations &gt;</Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </ScrollView>

      <View style={[styles.bottomBar, collapsed && styles.bottomBarRail]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          onPress={() => navigate('/settings')}
          style={({ pressed }) => [styles.bottomRound, pressed && styles.pressed]}
        >
          <Ionicons name="settings-outline" size={20} color={colors.text} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="More"
          onPress={() => setMoreSheetOpen(true)}
          style={({ pressed }) => [styles.bottomRound, pressed && styles.pressed]}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New chat"
          onPress={() => navigate(chatLink({ n: 1 }))}
          style={({ pressed }) => [
            styles.bottomRound,
            styles.newChat,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons name="add" size={22} color={colors.onInverse} />
        </Pressable>
      </View>

      <ChoiceSheet
        visible={moreSheetOpen}
        title="More"
        options={MORE_NAV_ITEMS.map((item) => ({
          id: item.label,
          label: item.label,
          icon: item.icon,
        }))}
        onSelect={(id) => {
          setMoreSheetOpen(false);
          const item = MORE_NAV_ITEMS.find((entry) => entry.label === id);
          if (item) navigate(item.href);
        }}
        onClose={() => setMoreSheetOpen(false)}
      />

      {renaming ? (
        <View style={styles.renameRow}>
          <TextInput
            accessibilityLabel="Chat title"
            autoFocus
            maxLength={80}
            onChangeText={setRenameValue}
            onSubmitEditing={() => saveRecentTitle(renameValue)}
            style={styles.renameInput}
            value={renameValue}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Save chat title" onPress={() => saveRecentTitle(renameValue)}>
            <Text style={styles.renameAction}>Save</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel rename" onPress={() => setRenaming(null)}>
            <Text style={styles.renameCancel}>Cancel</Text>
          </Pressable>
        </View>
      ) : null}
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

  const panelWidth = Math.min(width * 0.82, 320);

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
        style={[
          styles.panel,
          {
            width: panelWidth,
            paddingTop: insets.top + spacing.md,
            paddingBottom: Math.max(insets.bottom, spacing.md),
            transform: [{ translateX: panelTranslateX }],
          },
        ]}
        {...closeResponder.panHandlers}
      >
        <SidebarContent
          active={isOpen}
          onCollapse={close}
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
      paddingBottom: spacing.sm,
      marginBottom: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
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
      letterSpacing: 2,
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
      paddingBottom: spacing.sm,
    },
    primaryLabel: {
      color: colors.textFaint,
      ...typography.overline,
      paddingHorizontal: spacing.sm,
      marginBottom: spacing.sm,
    },
    sectionBlock: {
      gap: 2,
    },
    navItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
    },
    navItemCompact: {
      minHeight: layout.touchTarget,
      paddingLeft: spacing.lg,
    },
    navItemRail: {
      width: layout.touchTarget + 8,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
    },
    navItemActive: {
      backgroundColor: colors.accentSoft,
    },
    navLabel: {
      flex: 1,
      color: colors.textMuted,
      ...typography.body,
    },
    navLabelCompact: {
      ...typography.bodySmall,
    },
    navLabelActive: {
      color: colors.accent,
      fontWeight: '600',
    },
    activeMark: {
      width: 4,
      height: 20,
      borderRadius: 2,
      backgroundColor: colors.accent,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: spacing.sm,
    },
    sectionLabel: {
      color: colors.textMuted,
      ...typography.bodySmall,
      fontWeight: '600',
      paddingHorizontal: spacing.sm + 2,
      marginBottom: spacing.xs,
    },
    recentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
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
    renameRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    renameInput: {
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.sm,
      borderWidth: StyleSheet.hairlineWidth,
      color: colors.text,
      flex: 1,
      minHeight: 44,
      paddingHorizontal: spacing.sm,
    },
    renameAction: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '700',
    },
    renameCancel: {
      color: colors.textFaint,
      ...typography.bodySmall,
    },
    accountMenu: {
      gap: spacing.xs,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    accountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
    },
    smallAvatar: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    smallAvatarActive: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    smallAvatarText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
    },
    accountText: {
      flex: 1,
      gap: 2,
    },
    accountName: {
      color: colors.text,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    accountEmail: {
      color: colors.textFaint,
      ...typography.caption,
    },
    bottomBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    bottomBarRail: {
      flexDirection: 'column',
      alignItems: 'center',
    },
    bottomRound: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    bottomUser: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.touchTarget + 4,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
    },
    bottomUserRail: {
      paddingHorizontal: 0,
    },
    bottomUserActive: {
      backgroundColor: colors.accentSoft,
    },
    bottomUserText: {
      flex: 1,
      gap: 2,
    },
    bottomUserName: {
      color: colors.text,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    bottomUserHint: {
      color: colors.textFaint,
      ...typography.caption,
    },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      color: colors.onInverse,
      fontSize: 18,
      fontWeight: '700',
    },
    newChat: {
      backgroundColor: colors.inverse,
      borderColor: colors.inverse,
    },
    newChatRail: {
      width: layout.touchTarget,
      paddingHorizontal: 0,
    },
    newChatText: {
      color: colors.onInverse,
      ...typography.button,
    },
    pressed: {
      opacity: 0.8,
    },
  });
