import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import {
  BOTTOM_NAV_SLOT_COUNT,
  BottomNavigationBar,
  useBottomNavigation,
  type BottomNavDestination,
} from '@/features/navigation';
import { Button } from '@/shared/ui/Button';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';
import { SettingsFeedback } from './SettingsFeedback';
import { SettingsGroup } from './SettingsGroup';
import { SettingsScreen } from './SettingsScreen';

function navIcon(icon: string): keyof typeof Ionicons.glyphMap {
  return icon in Ionicons.glyphMap
    ? (icon as keyof typeof Ionicons.glyphMap)
    : 'extension-puzzle-outline';
}

/**
 * Fields from the footer contract landing in parallel. They are optional so
 * this screen renders against today's context and picks them up later.
 */
type FooterExtras = {
  pinnedChannelIds?: readonly string[];
  unpinSlot?: (index: number) => void;
};

type SlotPeek = {
  index?: number;
  requestedId?: string | null;
  destination?: { id?: string; label?: string };
};

export default function NavigationSettingsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const navigation = useBottomNavigation();
  const {
    draftSlots,
    destinations,
    hasChanges,
    setDraftSlot,
    moveDraftSlot,
    saveDraft,
    discardDraft,
    restoreDefaults,
  } = navigation;
  const extras = navigation as typeof navigation & FooterExtras;
  const pinnedChannelIds = extras.pinnedChannelIds ?? [];
  const rawSlots = (navigation.slots ?? []) as unknown as SlotPeek[];
  const [pickerSlot, setPickerSlot] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (task: () => Promise<void>, success: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      await task();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update navigation.');
    } finally {
      setBusy(false);
    }
  };

  const selectDestination = (destination: BottomNavDestination) => {
    if (pickerSlot !== null) {
      setDraftSlot(pickerSlot, destination.id);
      setPickerSlot(null);
      setNotice(null);
    }
  };

  return (
    <SettingsScreen
      title="Navigation"
      subtitle={`Choose exactly ${BOTTOM_NAV_SLOT_COUNT} destinations. Everything else stays in the sidebar.`}
      fallback="/settings"
    >
      <SettingsFeedback error={error} notice={notice} onDismissError={() => setError(null)} />

      <SettingsGroup
        title="Bottom bar"
        description="Tap a slot to change it. Use the arrows to reorder."
        footer="Saved destinations are stable IDs. If a plugin is removed or loses access, its slot falls back to a built-in screen until you choose a replacement."
      >
        {draftSlots.map((slot) => (
          <View key={slot.index} style={styles.slotRow} testID={`nav-slot-${slot.index}`}>
            <Ionicons
              name={navIcon(slot.destination.icon)}
              size={19}
              color={colors.accent}
            />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Change slot ${slot.index + 1}, currently ${slot.destination.label}`}
              android_ripple={{ color: colors.accentSoft }}
              onPress={() => setPickerSlot(slot.index)}
              style={styles.slotCopy}
            >
              <AppText style={styles.slotTitle}>
                {slot.index + 1}. {slot.destination.label}
              </AppText>
              <AppText numberOfLines={2} style={styles.slotDescription}>
                {slot.available
                  ? slot.destination.description
                  : `Saved destination unavailable — using ${slot.destination.label}.`}
              </AppText>
            </Pressable>

            <View style={styles.reorder}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Move slot ${slot.index + 1} left`}
                disabled={slot.index === 0 || busy}
                onPress={() => moveDraftSlot(slot.index, slot.index - 1)}
                style={({ pressed }) => [
                  styles.reorderButton,
                  pressed && styles.reorderPressed,
                  (slot.index === 0 || busy) && styles.reorderDisabled,
                ]}
              >
                <Ionicons name="chevron-up-outline" size={17} color={colors.textMuted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Move slot ${slot.index + 1} right`}
                disabled={slot.index === BOTTOM_NAV_SLOT_COUNT - 1 || busy}
                onPress={() => moveDraftSlot(slot.index, slot.index + 1)}
                style={({ pressed }) => [
                  styles.reorderButton,
                  pressed && styles.reorderPressed,
                  (slot.index === BOTTOM_NAV_SLOT_COUNT - 1 || busy) && styles.reorderDisabled,
                ]}
              >
                <Ionicons name="chevron-down-outline" size={17} color={colors.textMuted} />
              </Pressable>
            </View>
          </View>
        ))}
      </SettingsGroup>

      <SettingsGroup
        title="Pinned channels"
        description="A pinned channel takes one of the three footer slots."
        footer="Long-press a pinned slot in the footer to unpin it, or unpin it here."
      >
        {pinnedChannelIds.length === 0 ? (
          <View style={styles.emptyPinned}>
            <AppText style={styles.slotDescription}>
              No pinned channels. Open the quick switcher from the Chat slot and
              long-press a channel to pin it.
            </AppText>
          </View>
        ) : (
          pinnedChannelIds.map((channelId, position) => {
            const slot = rawSlots.find(
              (entry) =>
                entry.destination?.id === `channel:${channelId}` ||
                entry.destination?.id === channelId ||
                entry.requestedId === `channel:${channelId}` ||
                entry.requestedId === channelId
            );
            const slotIndex = slot?.index ?? position;
            const label = slot?.destination?.label ?? channelId;

            return (
              <View
                key={channelId}
                style={styles.slotRow}
                testID={`pinned-channel-${channelId}`}
              >
                <Ionicons name="pin-outline" size={19} color={colors.accent} />
                <View style={styles.slotCopy}>
                  <AppText style={styles.slotTitle}>{label}</AppText>
                  <AppText style={styles.slotDescription}>
                    Pinned to slot {slotIndex + 1}
                  </AppText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Unpin slot ${slotIndex + 1}`}
                  onPress={() => extras.unpinSlot?.(slotIndex)}
                  style={({ pressed }) => [
                    styles.unpinButton,
                    pressed && styles.reorderPressed,
                  ]}
                >
                  <Ionicons
                    name="close-circle-outline"
                    size={19}
                    color={colors.textMuted}
                  />
                </Pressable>
              </View>
            );
          })
        )}
      </SettingsGroup>

      <SettingsGroup title="Preview" description="This is how the bottom bar will look.">
        <View style={styles.previewWrap}>
          <BottomNavigationBar slots={draftSlots} activePath={null} preview />
        </View>
      </SettingsGroup>

      <View style={styles.actions}>
        <Button
          label="Save"
          loading={busy}
          disabled={!hasChanges}
          onPress={() => void run(saveDraft, 'Navigation saved.')}
        />
        <Button
          label="Discard changes"
          variant="secondary"
          disabled={!hasChanges || busy}
          onPress={() => {
            discardDraft();
            setError(null);
            setNotice(null);
          }}
        />
        <Button
          label="Restore defaults"
          variant="danger"
          disabled={busy}
          onPress={() =>
            void run(restoreDefaults, 'Default navigation restored.')
          }
        />
      </View>

      <Modal
        animationType="slide"
        onRequestClose={() => setPickerSlot(null)}
        transparent
        visible={pickerSlot !== null}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close destination picker"
          onPress={() => setPickerSlot(null)}
          style={styles.modalBackdrop}
        >
          <Pressable style={styles.picker} onPress={() => undefined}>
            <View style={styles.pickerHeader}>
              <AppText accessibilityRole="header" style={styles.pickerTitle}>
                Choose destination
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close destination picker"
                onPress={() => setPickerSlot(null)}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={19} color={colors.textMuted} />
              </Pressable>
            </View>

            <ScrollView style={styles.pickerList}>
              {destinations.map((destination) => (
                <Pressable
                  key={destination.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${destination.label}`}
                  android_ripple={{ color: colors.accentSoft }}
                  onPress={() => selectDestination(destination)}
                  style={styles.pickerRow}
                >
                  <Ionicons
                    name={navIcon(destination.icon)}
                    size={18}
                    color={colors.textMuted}
                  />
                  <View style={styles.pickerCopy}>
                    <AppText style={styles.pickerRowTitle}>{destination.label}</AppText>
                    <AppText style={styles.pickerRowDescription}>
                      {destination.source === 'plugin'
                        ? `${destination.description} contribution`
                        : destination.description}
                    </AppText>
                  </View>
                  {draftSlots.some(
                    (slot) => slot.destination.id === destination.id
                  ) ? (
                    <Ionicons name="checkmark" size={18} color={colors.accent} />
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SettingsScreen>
  );
}

const makeStyles = ({ colors, glass }: AppTheme) =>
  StyleSheet.create({
    slotRow: {
      minHeight: 62,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: colors.surface,
    },
    slotCopy: {
      flex: 1,
      gap: 2,
    },
    slotTitle: {
      color: colors.text,
      ...typography.body,
      fontWeight: '500',
    },
    slotDescription: {
      color: colors.textMuted,
      ...typography.caption,
    },
    emptyPinned: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: colors.surface,
    },
    unpinButton: {
      width: layout.iconButton,
      height: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
    },
    reorder: {
      flexDirection: 'row',
      gap: 2,
    },
    reorderButton: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm - 4,
      backgroundColor: colors.surfaceAlt,
    },
    reorderPressed: {
      opacity: 0.7,
    },
    reorderDisabled: {
      opacity: 0.35,
    },
    previewWrap: {
      padding: spacing.md,
      backgroundColor: colors.surface,
    },
    actions: {
      gap: spacing.sm,
      paddingBottom: layout.touchTarget + spacing.lg,
    },
    modalBackdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
    },
    picker: {
      maxHeight: '78%',
      backgroundColor: colors.surface,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: glass.border,
    },
    pickerHeader: {
      minHeight: 54,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
    },
    pickerTitle: {
      color: colors.text,
      ...typography.section,
    },
    closeButton: {
      width: layout.iconButton,
      height: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pickerList: {
      maxHeight: 520,
    },
    pickerRow: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      paddingHorizontal: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: glass.border,
    },
    pickerCopy: {
      flex: 1,
      gap: 1,
    },
    pickerRowTitle: {
      color: colors.text,
      ...typography.body,
    },
    pickerRowDescription: {
      color: colors.textMuted,
      ...typography.caption,
    },
  });
