import { APP_VERSION } from '@/shared/constants/app-version';
import { router, useFocusEffect, type Href } from 'expo-router';
import {
  Activity,
  Bell,
  Brain,
  Eye,
  ChevronRight,
  CircleHelp,
  Cloud,
  Compass,
  Cpu,
  Database,
  History,
  LayoutGrid,
  Link2,
  ListChecks,
  LogOut,
  MessagesSquare,
  Palette,
  Puzzle,
  SearchX,
  Server,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { appTopBarHeight, RootTopBar } from '@/features/navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '@/platform/auth/context';
import { usePluginSnapshot } from '@/features/plugins';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { isAiConfigured, loadAiSettings, type AiSettings } from '@/engine/ai/settings';
import {
  loadBuddyReactionMode,
  type BuddyReactionMode,
} from '@/engine/buddy/reaction-settings';
import { loadMonitorSettings } from '@/engine/monitoring/settings';
import {
  getNotificationPermission,
  type NotificationPermissionState,
} from '@/lib/notifications';
import { fonts, layout, radius, spacing, typography } from '@/shared/theme/theme';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';
import { SettingsSearch } from './SettingsSearch';

type SettingsEntry = {
  id: string;
  group: string;
  title: string;
  description: string;
  icon: LucideIcon;
  href?: Href;
  action?: 'signOut';
  keywords?: string[];
  destructive?: boolean;
  value?: string;
};

type SettingsGroupData = {
  title: string;
  items: SettingsEntry[];
};

function initialsFor(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase();
}

const PERMISSION_VALUES: Record<NotificationPermissionState, string> = {
  granted: 'On',
  denied: 'Denied',
  undetermined: 'Off',
};

export default function SettingsTabScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { user, signOut } = useSession();
  const snapshot = usePluginSnapshot();
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [buddyReactionMode, setBuddyReactionMode] = useState<BuddyReactionMode>('full');
  const [permission, setPermission] = useState<NotificationPermissionState>('undetermined');
  const [monitoringEnabled, setMonitoringEnabled] = useState(false);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef<TextInputInstance | null>(null);

  const aiConfigured = aiSettings ? isAiConfigured(aiSettings) : false;

  const groups = useMemo<SettingsGroupData[]>(
    () => [
      {
        title: 'General',
        items: [
          {
            id: 'appearance',
            group: 'General',
            title: 'Appearance',
            description: 'Theme, color mode and how ORBIT looks.',
            icon: Palette,
            href: '/settings/appearance' as Href,
            keywords: ['theme', 'dark', 'light', 'system', 'colors'],
          },
          {
            id: 'product-tour',
            group: 'General',
            title: 'Product Tour',
            description: 'Replay the short introduction to ORBIT.',
            icon: Compass,
            href: '/welcome?replay=1' as Href,
            keywords: ['onboarding', 'tour', 'welcome', 'intro', 'walkthrough', 'guide'],
          },
          {
            id: 'ai-connection',
            group: 'General',
            title: 'AI Connection',
            description: 'Provider, server URL, keys and connection test.',
            icon: Cloud,
            href: '/settings/ai-connection' as Href,
            value: aiConfigured ? 'Configured' : 'Not set',
            keywords: ['api', 'key', 'ollama', 'cloud', 'local', 'provider', 'server'],
          },
          {
            id: 'models',
            group: 'General',
            title: 'Model Preferences',
            description: 'Choose the model used for agent chat.',
            icon: Cpu,
            href: '/settings/models' as Href,
            value: aiSettings?.model || 'Not set',
            keywords: ['ollama', 'model', 'gpt', 'deepseek', 'gemini', 'claude'],
          },
          {
            id: 'memory',
            group: 'General',
            title: 'Memory',
            description: 'Notes each agent remembers across conversations.',
            icon: Brain,
            href: '/settings/memory' as Href,
            keywords: ['remember', 'context', 'agent', 'notes'],
          },
          {
            id: 'skills',
            group: 'General',
            title: 'Skills',
            description: 'Review workflows the agent proposed before they can run.',
            icon: Sparkles,
            href: '/settings/skills' as Href,
            keywords: ['skill', 'proposal', 'workflow', 'approval', 'agent'],
          },
          {
            id: 'buddy-reactions',
            group: 'General',
            title: 'Buddy Reactions',
            description: 'How much Buddy reacts to agent activity.',
            icon: Sparkles,
            href: '/settings/buddy-reactions' as Href,
            value: buddyReactionMode === 'full' ? 'Full' : buddyReactionMode === 'minimal' ? 'Minimal' : 'Off',
            keywords: ['buddy', 'reactions', 'companion', 'agent', 'activity'],
          },
          {
            id: 'buddy-chat',
            group: 'General',
            title: 'Buddy Chat Context',
            description: 'Whether Buddy may read a redacted chat excerpt when you ask by name.',
            icon: MessagesSquare,
            href: '/settings/buddy-chat' as Href,
            keywords: ['buddy', 'chat', 'context', 'privacy', 'ask'],
          },
          {
            id: 'navigation',
            group: 'General',
            title: 'Navigation',
            description: 'Choose and reorder the three bottom navigation slots.',
            icon: LayoutGrid,
            href: '/settings/navigation' as Href,
            value: '3 slots',
            keywords: ['sidebar', 'tabs', 'slots', 'reorder'],
          },
        ],
      },
      {
        title: 'Integrations',
        items: [
          {
            id: 'connect-your-apps',
            group: 'Integrations',
            title: 'App connections',
            description: 'Installed apps, accounts and access.',
            icon: Link2,
            href: '/onboarding/connect-your-apps' as Href,
            keywords: ['apps', 'installed', 'whatsapp', 'telegram', 'gmail', 'slack', 'drive', 'oauth', 'connections'],
          },
          {
            id: 'plugins',
            group: 'Integrations',
            title: 'Plugins',
            description: 'Install, enable and review plugin permissions.',
            icon: Puzzle,
            href: '/plugins' as Href,
            value: `${snapshot.stats.installed} installed`,
            keywords: ['extensions', 'marketplace', 'add-ons'],
          },
          {
            id: 'mcp',
            group: 'Integrations',
            title: 'MCP Servers',
            description: 'Connect external tool servers.',
            icon: Server,
            href: '/settings/mcp' as Href,
            keywords: ['model context protocol', 'tools', 'server', 'token'],
          },
          {
            id: 'connected-tools',
            group: 'Integrations',
            title: 'Tool permissions',
            description: 'Which tools each agent may use.',
            icon: Wrench,
            href: '/tool-permissions' as Href,
            keywords: ['grants', 'allowlist', 'permissions', 'tools'],
          },
        ],
      },
      {
        title: 'Security',
        items: [
          {
            id: 'artifact-settings',
            group: 'Security',
            title: 'Artifacts',
            description: 'Preview security and persistent interactive state.',
            icon: Database,
            href: '/settings/artifacts' as Href,
            value: aiSettings?.artifactCdnjsAllowed ? 'CDN on' : 'CDN off',
            keywords: ['artifacts', 'html', 'preview', 'cdnjs', 'storage', 'cdn'],
          },
          {
            id: 'agent-permissions',
            group: 'Security',
            title: 'Agent Permissions',
            description: 'Active grants, pending approvals and emergency stop.',
            icon: ShieldCheck,
            href: '/permissions' as Href,
            keywords: ['approve', 'deny', 'grants', 'agents', 'stop'],
          },
          {
            id: 'approval-history',
            group: 'Security',
            title: 'Approval History',
            description: 'Past permission decisions and denials.',
            icon: History,
            href: '/permissions?tab=audit' as Href,
            keywords: ['audit', 'approved', 'denied', 'decisions', 'history'],
          },
          {
            id: 'connected-accounts',
            group: 'Security',
            title: 'Account sign-ins',
            description: 'Google, Slack and MCP connections.',
            icon: Link2,
            href: '/connections' as Href,
            keywords: ['google', 'oauth', 'sign in', 'accounts', 'mcp'],
          },
        ],
      },
      {
        title: 'Activity',
        items: [
          {
            id: 'activity-history',
            group: 'Activity',
            title: 'Activity History',
            description: 'Turns, tool calls and AI requests.',
            icon: Activity,
            href: '/events' as Href,
            keywords: ['events', 'log', 'tool calls', 'turns'],
          },
          {
            id: 'agent-execution-history',
            group: 'Activity',
            title: 'Agent Execution History',
            description: 'Completed, denied and failed agent actions.',
            icon: ListChecks,
            href: '/permissions?tab=activity' as Href,
            keywords: ['executions', 'runs', 'operations', 'denied', 'failed'],
          },
          {
            id: 'notifications',
            group: 'Activity',
            title: 'Notifications',
            description: 'Task reminders and test delivery.',
            icon: Bell,
            href: '/settings/notifications' as Href,
            value: PERMISSION_VALUES[permission],
            keywords: ['reminders', 'alerts', 'push', 'permission'],
          },
          {
            id: 'monitoring',
            group: 'Activity',
            title: 'Orbit monitoring',
            description: 'Read-only morning brief, follow-up alerts and scan history.',
            icon: Eye,
            href: '/settings/monitoring' as Href,
            value: monitoringEnabled ? 'On' : 'Off',
            keywords: [
              'brief',
              'monitor',
              'alerts',
              'proactive',
              'quiet hours',
              'scan',
              'calendar',
              'gmail',
            ],
          },
        ],
      },
      {
        title: 'Data',
        items: [
          {
            id: 'chat-history',
            group: 'Data',
            title: 'Chat History',
            description: 'Browse and delete agent conversations.',
            icon: MessagesSquare,
            href: '/conversations' as Href,
            keywords: ['chats', 'conversations', 'messages', 'delete'],
          },
          {
            id: 'data-management',
            group: 'Data',
            title: 'Data Management',
            description: 'Clear local chat data and review storage.',
            icon: Database,
            href: '/settings/data' as Href,
            keywords: ['storage', 'clear', 'delete', 'privacy', 'local'],
          },
        ],
      },
      {
        title: 'Account',
        items: [
          {
            id: 'account-details',
            group: 'Account',
            title: 'Account Details',
            description: 'Your local profile and session.',
            icon: UserRound,
            href: '/settings/account' as Href,
            keywords: ['profile', 'email', 'name', 'session'],
          },
          {
            id: 'sign-out',
            group: 'Account',
            title: 'Sign Out',
            description: 'End this session on the device.',
            icon: LogOut,
            action: 'signOut',
            destructive: true,
            keywords: ['logout', 'leave', 'account'],
          },
        ],
      },
    ],
    [
      aiConfigured,
      aiSettings?.artifactCdnjsAllowed,
      aiSettings?.model,
      buddyReactionMode,
      monitoringEnabled,
      permission,
      snapshot.stats.installed,
    ]
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;

      void (async () => {
        const [nextSettings, nextPermission, nextReactionMode, monitorSettings] = await Promise.all([
          loadAiSettings(),
          getNotificationPermission(),
          loadBuddyReactionMode(),
          loadMonitorSettings(),
        ]);

        if (active) {
          setAiSettings(nextSettings);
          setPermission(nextPermission);
          setBuddyReactionMode(nextReactionMode);
          setMonitoringEnabled(monitorSettings.enabled);
        }
      })();

      return () => {
        active = false;
      };
    }, [])
  );

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (query.length === 0 && !searchFocused) {
        return false;
      }

      if (query.length > 0) {
        setQuery('');
      } else {
        searchRef.current?.blur();
        setSearchFocused(false);
      }

      Keyboard.dismiss();
      return true;
    });

    return () => subscription.remove();
  }, [query, searchFocused]);

  if (!user) {
    return null;
  }

  const trimmedQuery = query.trim().toLowerCase();
  const results = trimmedQuery
    ? groups
        .flatMap((group) => group.items)
        .filter((entry) =>
          [entry.title, entry.description, entry.group, ...(entry.keywords ?? [])]
            .join(' ')
            .toLowerCase()
            .includes(trimmedQuery)
        )
    : [];

  function closeSearch() {
    Keyboard.dismiss();
    searchRef.current?.blur();
    setSearchFocused(false);
    setQuery('');
  }

  function openRoute(href: Href) {
    closeSearch();
    router.push(href);
  }

  function confirmSignOut() {
    Alert.alert('Sign out?', 'Your local account stays on this device.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void signOut();
        },
      },
    ]);
  }

  function selectEntry(entry: SettingsEntry) {
    closeSearch();

    if (entry.action === 'signOut') {
      confirmSignOut();
      return;
    }

    if (entry.href) {
      router.push(entry.href);
    }
  }

  function showAbout() {
    Alert.alert(
      `ORBIT ${APP_VERSION}`,
      'A local-first AI workspace.\n\nChats, tasks, permissions and account data stay on this device. AI requests go only to the provider you configure.',
      [
        {
          text: 'System status',
          onPress: () => router.push('/telemetry' as Href),
        },
        { text: 'Done', style: 'cancel' },
      ]
    );
  }

  return (
    <View style={styles.root}>
      <RootTopBar floating />

      <KeyboardAvoidingView
        behavior="padding"
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingTop: appTopBarHeight(insets.top) + spacing.sm },
          ]}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <ScreenHeader
            title="Settings"
            subtitle="Account, agent, appearance and device controls."
            right={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="About ORBIT"
                hitSlop={8}
                onPress={showAbout}
                style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
              >
                <CircleHelp size={21} color={colors.text} strokeWidth={2} />
              </Pressable>
            }
          />
          {!trimmedQuery ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Account details for ${user.name}`}
                onPress={() => openRoute('/settings/account' as Href)}
                style={({ pressed }) => [
                  styles.profile,
                  pressed && styles.profilePressed,
                ]}
              >
                <View style={styles.avatar}>
                  <AppText style={styles.avatarText}>{initialsFor(user.name)}</AppText>
                </View>
                <View style={styles.profileCopy}>
                  <AppText style={styles.profileEyebrow}>LOCAL ACCOUNT</AppText>
                  <AppText numberOfLines={1} style={styles.profileName}>
                    {user.name}
                  </AppText>
                  <AppText numberOfLines={1} style={styles.profileEmail}>
                    {user.email}
                  </AppText>
                </View>
                <View style={styles.localBadge}>
                  <AppText style={styles.localBadgeText}>Local</AppText>
                </View>
                <ChevronRight size={18} color={colors.textFaint} strokeWidth={2} />
              </Pressable>

              {groups.map((group) => (
                <SettingsGroup key={group.title} title={group.title}>
                  {group.items.map((entry) => (
                    <SettingsRow
                      key={entry.id}
                      icon={entry.icon}
                      title={entry.title}
                      description={entry.description}
                      value={entry.value}
                      destructive={entry.destructive}
                      showChevron={entry.action !== 'signOut'}
                      onPress={() => selectEntry(entry)}
                    />
                  ))}
                </SettingsGroup>
              ))}

              <AppText style={styles.footer}>
                ORBIT v{APP_VERSION} · local-first
              </AppText>
            </>
          ) : results.length > 0 ? (
            <SettingsGroup title={`Results · ${results.length}`}>
              {results.map((entry) => (
                <SettingsRow
                  key={entry.id}
                  icon={entry.icon}
                  title={entry.title}
                  description={entry.description}
                  value={entry.group}
                  destructive={entry.destructive}
                  showChevron={entry.action !== 'signOut'}
                  onPress={() => selectEntry(entry)}
                />
              ))}
            </SettingsGroup>
          ) : (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <SearchX size={24} color={colors.textMuted} strokeWidth={2} />
              </View>
              <AppText accessibilityRole="header" style={styles.emptyTitle}>
                No settings found
              </AppText>
              <AppText style={styles.emptyText}>
                Try “theme”, “model”, “permissions”, or “notifications”.
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear settings search"
                onPress={closeSearch}
                style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}
              >
                <AppText style={styles.clearButtonText}>Clear search</AppText>
              </Pressable>
            </View>
          )}
        </ScrollView>

        <SettingsSearch
          value={query}
          onChangeText={setQuery}
          inputRef={searchRef}
          bottomInset={insets.bottom}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
        />
      </KeyboardAvoidingView>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    flex: {
      flex: 1,
    },
    content: {
      flexGrow: 1,
      width: '100%',
      maxWidth: layout.contentMaxWidth,
      alignSelf: 'center',
      paddingHorizontal: layout.gutter,
      paddingTop: spacing.sm,
      paddingBottom: spacing.lg,
      gap: spacing.lg,
    },
    headerButton: {
      width: layout.iconButton,
      height: layout.iconButton,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerIcon: {
      color: colors.text,
    },
    pressed: {
      opacity: 0.65,
    },
    profile: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: radius.lg,
    },
    profilePressed: {
      backgroundColor: colors.surfaceAlt,
    },
    avatar: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accentSoft,
      borderWidth: 1,
      borderColor: colors.border,
    },
    avatarText: {
      color: colors.accent,
      fontFamily: fonts.serif,
      fontSize: 19,
      fontWeight: '700',
    },
    profileCopy: {
      flex: 1,
      gap: 1,
    },
    profileEyebrow: {
      color: colors.textFaint,
      fontSize: 9,
      fontWeight: '700',
      letterSpacing: 1.5,
    },
    profileName: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 17,
      fontWeight: '600',
      letterSpacing: -0.1,
    },
    profileEmail: {
      color: colors.textMuted,
      ...typography.caption,
    },
    localBadge: {
      borderRadius: radius.pill,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
    },
    localBadgeText: {
      color: colors.accent,
      ...typography.caption,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.2,
    },
    chevron: {
      color: colors.textFaint,
    },
    footer: {
      color: colors.textFaint,
      ...typography.caption,
      textAlign: 'center',
      marginTop: spacing.xs,
      marginBottom: spacing.sm,
    },
    empty: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xl,
      gap: spacing.sm,
    },
    emptyIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      marginBottom: spacing.xs,
    },
    emptyIconColor: {
      color: colors.textMuted,
    },
    emptyTitle: {
      color: colors.text,
      ...typography.section,
      textAlign: 'center',
    },
    emptyText: {
      color: colors.textMuted,
      ...typography.bodySmall,
      textAlign: 'center',
      maxWidth: 300,
    },
    clearButton: {
      marginTop: spacing.sm,
      minHeight: layout.touchTarget,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceAlt,
    },
    clearButtonText: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '600',
    },
  });
