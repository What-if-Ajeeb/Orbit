import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { spacing } from '@/shared/theme/theme';

/**
 * Permission scopes the UI can explain without importing engine types.
 * The engine's permission categories map onto these in the feature layer.
 */
export type PermissionScope =
  | 'read-files'
  | 'write-files'
  | 'delete-files'
  | 'network'
  | 'send-messages'
  | 'run-commands'
  | 'location'
  | 'camera-microphone'
  | 'contacts'
  | 'install-apps'
  | 'background'
  | 'computer'
  | 'database'
  | 'other';

/**
 * One plain sentence per scope. No jargon, no tool names, no internal
 * identifiers: say what Orbit can do, not how it is wired.
 */
export const PERMISSION_EXPLANATIONS: Record<PermissionScope, string> = {
  'read-files': 'Orbit can look at files you share, but it cannot change them.',
  'write-files': 'Orbit can create or edit files in folders you approve.',
  'delete-files': 'Orbit can remove files. You will be asked before anything is deleted.',
  network: 'Orbit can go online to look things up or open a page.',
  'send-messages':
    'Orbit can send a message or email for you. You will see exactly what will go out first.',
  'run-commands': 'Orbit can run commands on a computer you connect to this phone.',
  location: 'Orbit can see where this phone is.',
  'camera-microphone': 'Orbit can use the camera or microphone while you are in the app.',
  contacts: 'Orbit can see the names, numbers and addresses in your contacts.',
  'install-apps': 'Orbit can add software to a computer you connect to.',
  background: 'Orbit can keep working while the app is closed.',
  computer: 'Orbit can do work on a computer you pair with this phone.',
  database: 'Orbit can read and change records in a database you connect.',
  other: 'Orbit will describe exactly what it needs before doing anything.',
};

type PermissionExplainerProps = {
  scope: PermissionScope;
  style?: StyleProp<ViewStyle>;
};

/**
 * A quiet one-liner that explains a permission in everyday words. It never
 * shows a raw tool name or an internal category id.
 */
export function PermissionExplainer({ scope, style }: PermissionExplainerProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View accessibilityRole="text" style={[styles.row, style]}>
      <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
      <AppText variant="bodySmall" tone="muted" style={styles.text}>
        {PERMISSION_EXPLANATIONS[scope]}
      </AppText>
    </View>
  );
}

const makeStyles = (_theme: AppTheme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
    },
    text: {
      flex: 1,
    },
  });
