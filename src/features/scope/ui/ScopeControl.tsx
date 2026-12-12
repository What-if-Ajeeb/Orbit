import { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useChannels } from '@/features/channels';
import { useScope } from '@/features/navigation';

import { ScopePill } from './ScopePill';
import { ScopeSheet } from './ScopeSheet';

type ScopeControlProps = {
  style?: StyleProp<ViewStyle>;
};

/**
 * Current scope pill plus its picker sheet. One control is enough for any
 * header: it reads the app-wide scope, so every surface shows the same choice.
 */
export function ScopeControl({ style }: ScopeControlProps) {
  const { scope, setScope, label, options, notice } = useScope();
  const { channels } = useChannels();
  const [pickerOpen, setPickerOpen] = useState(false);

  const channel =
    scope.kind === 'channel'
      ? channels.find((entry) => entry.id === scope.channelId) ?? null
      : null;
  const setName =
    channel?.setId != null
      ? options.find((option) => option.kind === 'set' && option.id === channel.setId)
          ?.label ?? null
      : null;
  const pillLabel =
    scope.kind === 'channel'
      ? setName
        ? `# ${label} · ${setName}`
        : `# ${label}`
      : label;

  return (
    <View style={style}>
      <ScopePill kind={scope.kind} label={pillLabel} onPress={() => setPickerOpen(true)} />
      <ScopeSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        options={options}
        scope={scope}
        notice={notice}
        onSelect={(next) => {
          setScope(next);
          setPickerOpen(false);
        }}
      />
    </View>
  );
}
