import { ChoiceSheet } from '@/shared/ui/ChoiceSheet';

import type { FooterSlot } from './footer-navigation';

type FooterSlotActionsSheetProps = {
  /** The pinned slot that was long-pressed, or null when closed. */
  slot: FooterSlot | null;
  onClose: () => void;
  onUnpin: (index: number) => void;
};

/** Long-press menu for a pinned footer slot. */
export function FooterSlotActionsSheet({
  slot,
  onClose,
  onUnpin,
}: FooterSlotActionsSheetProps) {
  if (!slot) {
    return null;
  }

  return (
    <ChoiceSheet
      visible
      title={slot.label}
      message={
        slot.available
          ? `Pinned channel in slot ${slot.index + 1}.`
          : `This channel is unavailable, but the slot is still yours to clear.`
      }
      dismissLabel="Close slot actions"
      testID="footer-slot-actions-sheet"
      options={[
        {
          id: 'unpin',
          label: 'Unpin',
          detail: `Remove from slot ${slot.index + 1}`,
          icon: 'close-circle-outline',
          accessibilityLabel: `Unpin slot ${slot.index + 1}`,
          danger: true,
        },
      ]}
      onSelect={() => onUnpin(slot.index)}
      onClose={onClose}
    />
  );
}
