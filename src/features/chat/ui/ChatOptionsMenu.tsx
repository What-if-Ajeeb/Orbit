import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

type ChatOptionsMenuProps = {
  visible: boolean;
  canManageConversation: boolean;
  /** Channel chats keep a single thread, so hide the switching items. */
  allowConversationSwitching?: boolean;
  allowCreatorMode: boolean;
  creatorMode: boolean;
  onClose: () => void;
  onRename: () => void;
  /** Promotes the current chat into a channel; omitted hides the item. */
  onSaveAsChannel?: () => void;
  saveAsChannelDisabled?: boolean;
  onDelete: () => void;
  onNew: () => void;
  onHistory: () => void;
  onModelSettings: () => void;
  onTools: () => void;
  onToggleCreatorMode: () => void;
  /** Bound plugin/MCP name; renders an open item when a handler exists. */
  bindingLabel?: string | null;
  onOpenBinding?: () => void;
  storageLabel?: string;
};

type MenuItemProps = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  onPress: () => void;
};

function MenuItem({ label, icon, disabled = false, onPress }: MenuItemProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.item,
        disabled && styles.itemDisabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={18} color={disabled ? colors.textMuted : colors.text} />
      <AppText style={[styles.itemText, disabled && styles.itemTextDisabled]}>{label}</AppText>
    </Pressable>
  );
}

export function ChatOptionsMenu({
  visible,
  canManageConversation,
  allowConversationSwitching = true,
  allowCreatorMode,
  creatorMode,
  onClose,
  onRename,
  onSaveAsChannel,
  saveAsChannelDisabled = false,
  onDelete,
  onNew,
  onHistory,
  onModelSettings,
  onTools,
  onToggleCreatorMode,
  bindingLabel,
  onOpenBinding,
  storageLabel,
}: ChatOptionsMenuProps) {
  const styles = useStyles(makeStyles);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close chat options"
        onPress={onClose}
        style={styles.backdrop}
      >
        <View style={styles.card} accessibilityViewIsModal>
          {storageLabel ? (
            <AppText style={styles.storage} variant="caption">
              This chat · {storageLabel}
            </AppText>
          ) : null}
          <MenuItem
            label="Rename chat"
            icon="pencil-outline"
            disabled={!canManageConversation}
            onPress={onRename}
          />
          {onSaveAsChannel ? (
            <MenuItem
              label="Save as channel"
              icon="albums-outline"
              disabled={saveAsChannelDisabled}
              onPress={onSaveAsChannel}
            />
          ) : null}
          <MenuItem
            label="Delete chat"
            icon="trash-outline"
            disabled={!canManageConversation}
            onPress={onDelete}
          />
          {allowConversationSwitching ? (
            <>
              <MenuItem label="New chat" icon="add-circle-outline" onPress={onNew} />
              <MenuItem label="Chat history" icon="time-outline" onPress={onHistory} />
            </>
          ) : null}
          <MenuItem label="AI model" icon="hardware-chip-outline" onPress={onModelSettings} />
          {bindingLabel && onOpenBinding ? (
            <MenuItem
              label={`Open ${bindingLabel}`}
              icon="extension-puzzle-outline"
              onPress={onOpenBinding}
            />
          ) : null}
          <MenuItem label="Agent tools and memory" icon="options-outline" onPress={onTools} />
          {allowCreatorMode ? (
            <MenuItem
              label={creatorMode ? 'Disable creator mode' : 'Enable creator mode'}
              icon={creatorMode ? 'construct' : 'construct-outline'}
              onPress={onToggleCreatorMode}
            />
          ) : null}
        </View>
      </Pressable>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      alignItems: 'flex-end',
      backgroundColor: 'rgba(3, 6, 12, 0.35)',
      flex: 1,
      justifyContent: 'flex-start',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xl + spacing.lg,
    },
    storage: {
      color: colors.textFaint,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: 1,
      gap: 2,
      maxWidth: 280,
      minWidth: 240,
      padding: spacing.xs,
      elevation: 8,
      shadowColor: '#000',
      shadowOpacity: 0.2,
      shadowRadius: 12,
      width: '100%',
    },
    item: {
      alignItems: 'center',
      borderRadius: radius.sm,
      flexDirection: 'row',
      gap: spacing.sm,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm,
    },
    itemDisabled: {
      opacity: 0.45,
    },
    itemText: {
      color: colors.text,
      flex: 1,
      fontSize: 14,
    },
    itemTextDisabled: {
      color: colors.textMuted,
    },
    pressed: {
      backgroundColor: colors.surfaceAlt,
    },
  });
