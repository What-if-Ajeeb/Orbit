import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '@/platform/auth/context';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { typography } from '@/shared/theme/theme';

type AccountSheetProps = {
  visible: boolean;
  onClose: () => void;
  initials: string;
};

/** Minimal account sheet: identity plus the existing account routes. */
export function AccountSheet({ visible, onClose, initials }: AccountSheetProps) {
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { user, signOut } = useSession();

  function go(href: Href) {
    onClose();
    router.navigate(href);
  }

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close account menu"
        onPress={onClose}
        style={styles.backdrop}
      >
        <Pressable
          accessibilityRole="menu"
          onPress={() => undefined}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}
        >
          <View style={styles.identity}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials || 'O'}</Text>
            </View>
            <View style={styles.identityCopy}>
              <Text numberOfLines={1} style={styles.name}>
                {user?.name ?? 'Orbit user'}
              </Text>
              <Text numberOfLines={1} style={styles.email}>
                {user?.email ?? ''}
              </Text>
            </View>
          </View>

          <Row
            icon="settings-outline"
            label="Settings"
            onPress={() => go('/settings' as Href)}
          />
          <Row
            icon="person-circle-outline"
            label="Account settings"
            onPress={() => go('/settings/account' as Href)}
          />
          <Row
            icon="log-out-outline"
            label="Sign out"
            destructive
            onPress={() => {
              onClose();
              void signOut();
            }}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Row({
  icon,
  label,
  onPress,
  destructive = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  destructive?: boolean;
}) {
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Ionicons
        name={icon}
        size={20}
        color={destructive ? styles.destructiveColor : styles.rowColor}
      />
      <Text style={[styles.rowLabel, destructive && styles.rowLabelDestructive]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = ({ colors }: AppTheme) => {
  const sheet = StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.4)',
    },
    sheet: {
      gap: 2,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: 12,
      paddingTop: 12,
    },
    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 8,
      paddingVertical: 10,
      marginBottom: 4,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    avatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    avatarText: {
      ...typography.bodySmall,
      color: colors.onInverse,
      fontWeight: '700',
    },
    identityCopy: { flex: 1, gap: 1 },
    name: { ...typography.body, color: colors.text, fontWeight: '600' },
    email: { ...typography.caption, color: colors.textMuted },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 48,
      paddingHorizontal: 8,
      borderRadius: 10,
    },
    rowLabel: { ...typography.body, color: colors.text },
    rowLabelDestructive: { color: colors.danger },
    pressed: { opacity: 0.7 },
  });

  return {
    ...sheet,
    rowColor: colors.textMuted,
    destructiveColor: colors.danger,
  };
};
