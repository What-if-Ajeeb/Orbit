import Ionicons from '@expo/vector-icons/Ionicons';

import { ChoiceSheet } from '@/shared/ui/ChoiceSheet';

import type { FooterSlot } from './footer-navigation';

type FooterReplaceSheetProps = {
  visible: boolean;
  /** Name of the channel being pinned. */
  channelName: string;
  slots: readonly FooterSlot[];
  onClose: () => void;
  onSelect: (replaceIndex: number) => void;
};

function slotIcon(icon: string): keyof typeof Ionicons.glyphMap {
  return icon in Ionicons.glyphMap ? (icon as keyof typeof Ionicons.glyphMap) : 'ellipse-outline';
}

/**
 * Second step of the pin flow: the footer has exactly three slots, so pinning a
 * channel always means replacing one. The sheet spells out the trade so the
 * choice is never blind.
 */
export function FooterReplaceSheet({
  visible,
  channelName,
  slots,
  onClose,
  onSelect,
}: FooterReplaceSheetProps) {
  return (
    <ChoiceSheet
      visible={visible}
      title="Replace which one?"
      message={`Pin ${channelName} to the footer. Pick the slot it should replace.`}
      dismissLabel="Cancel pinning"
      testID="footer-replace-sheet"
      options={slots.map((slot) => ({
        id: String(slot.index),
        label: slot.label,
        detail: `Slot ${slot.index + 1}${slot.channelId ? ' · pinned channel' : ''}`,
        icon: slotIcon(slot.icon),
        accessibilityLabel: `Pin ${channelName} to slot ${slot.index + 1}, replacing ${
          slot.label
        }`,
      }))}
      onSelect={(id) => onSelect(Number(id))}
      onClose={onClose}
    />
  );
}
