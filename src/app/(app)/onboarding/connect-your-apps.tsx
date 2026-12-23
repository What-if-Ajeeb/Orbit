import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SidebarButton } from '@/features/navigation';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';

type HubEntry = {
  id: string;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  href: Href;
};

type HubSection = {
  title: string;
  note: string;
  entries: HubEntry[];
};

const SECTIONS: HubSection[] = [
  {
    title: 'On this phone',
    note: 'Apps Android lets ORBIT launch. Every app starts disconnected.',
    entries: [
      {
        id: 'installed-apps',
        title: 'Apps on this phone',
        description:
          'WhatsApp, Telegram, Gmail or any app on this phone. You allow each app and each action yourself.',
        icon: 'phone-portrait-outline',
        href: '/app-connections' as Href,
      },
    ],
  },
  {
    title: 'Accounts',
    note: 'Sign-ins for services that use OAuth.',
    entries: [
      {
        id: 'connected-accounts',
        title: 'Google, Slack & MCP',
        description:
          'Gmail, Drive, Slack and external tool servers. Tokens stay in this device’s secure storage.',
        icon: 'key-outline',
        href: '/connections' as Href,
      },
    ],
  },
  {
    title: 'Agent access',
    note: 'What agents may use once something is connected.',
    entries: [
      {
        id: 'tool-permissions',
        title: 'Tool permissions',
        description: 'Review which tools each agent may call, and revoke saved grants.',
        icon: 'shield-checkmark-outline',
        href: '/tool-permissions' as Href,
      },
      {
        id: 'agent-permissions',
        title: 'Agent permissions',
        description: 'Pending approvals, active grants and emergency stop.',
        icon: 'lock-closed-outline',
        href: '/permissions' as Href,
      },
    ],
  },
];

/**
 * One hub for every connection surface. Each destination has a single owner:
 * installed apps, OAuth accounts, tool grants and agent permissions.
 */
export default function ConnectYourAppsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { open: openSidebar } = useSidebar();

  return (
    <View style={styles.root}>
      <GlassBackdrop />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.md,
            paddingBottom: insets.bottom + spacing.xl,
            paddingLeft: Math.max(insets.left, 0) + spacing.lg,
            paddingRight: Math.max(insets.right, 0) + spacing.lg,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.inner}>
          <ScreenHeader
            eyebrow="APP CONNECTIONS"
            title="App connections"
            subtitle="Choose what ORBIT can work with, then review what it is allowed to do."
            left={<SidebarButton onPress={openSidebar} />}
          />

          {SECTIONS.map((section) => (
            <View key={section.title} style={styles.section}>
              <View style={styles.sectionCopy}>
                <AppText style={styles.sectionTitle}>{section.title}</AppText>
                <AppText style={styles.sectionNote}>{section.note}</AppText>
              </View>

              {section.entries.map((entry) => (
                <Pressable
                  key={entry.id}
                  accessibilityRole="button"
                  onPress={() => router.push(entry.href)}
                  style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                >
                  <View style={styles.cardIcon}>
                    <Ionicons name={entry.icon} size={21} color={colors.accent} />
                  </View>
                  <View style={styles.cardCopy}>
                    <AppText style={styles.cardTitle}>{entry.title}</AppText>
                    <AppText style={styles.cardText}>{entry.description}</AppText>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
                </Pressable>
              ))}
            </View>
          ))}

          <View style={styles.footerNote}>
            <Ionicons name="shield-checkmark-outline" size={15} color={colors.textMuted} />
            <AppText style={styles.footerText}>
              ORBIT asks before it sends anything or changes data outside the app. Denying a
              request never grants access.
            </AppText>
          </View>
        </View>
      </ScrollView>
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
      gap: spacing.md,
    },
    inner: {
      width: '100%',
      maxWidth: layout.contentMaxWidth,
      alignSelf: 'center',
      gap: spacing.lg,
    },
    section: {
      gap: spacing.sm,
    },
    sectionCopy: {
      gap: 2,
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
    },
    sectionNote: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    card: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: spacing.md,
      minHeight: layout.touchTarget,
      padding: spacing.md,
    },
    cardIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.md,
      height: 44,
      justifyContent: 'center',
      width: 44,
    },
    cardCopy: {
      flex: 1,
      gap: 3,
    },
    cardTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    cardText: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    footerNote: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.xs + 1,
      paddingHorizontal: spacing.xs,
    },
    footerText: {
      color: colors.textFaint,
      flex: 1,
      fontSize: 11,
      lineHeight: 16,
    },
    pressed: {
      opacity: 0.8,
    },
  });
