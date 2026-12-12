/** Public API of the channels slice. */
export { ChannelsProvider, useChannels } from './state/context';
export { ChannelActionsSheet } from './ui/ChannelActionsSheet';
export { ChannelBindingChip } from './ui/ChannelBindingChip';
export { ChannelEditorSheet } from './ui/ChannelEditorSheet';
export { ChannelGlyph } from './ui/ChannelGlyph';
export { ChannelPluginSheet } from './ui/ChannelPluginSheet';
export { ChannelsSection } from './ui/ChannelsSection';
export {
  channelBindingFor,
  isMcpPluginId,
  mcpServerLabel,
  type ChannelBinding,
  type ChannelBindingKind,
} from './ui/channelBinding';
export { useChannelDigests } from './ui/useChannelDigests';
export { pluginIcon, useChannelPlugins } from './ui/useChannelPlugins';
export { AddChannelButton } from './ui/AddChannelButton';
