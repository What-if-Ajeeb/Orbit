/** Public API of the plugins slice. */
export {
  PLUGIN_PLATFORM_LOADING_MESSAGE,
  PluginPlatformProvider,
  usePluginPlatform,
  usePluginPlatformError,
  usePluginSnapshot,
  usePluginSummary,
} from './state/context';
export { BuilderChipGroup, BuilderFeedback, BuilderInfo, BuilderJsonField, BuilderStepper, BuilderToggleRow } from './ui/BuilderControls';
export { PluginApprovalHost } from './ui/PluginApprovalHost';
export { PluginSettingsForm } from './ui/PluginSettingsForm';
export { SmartPluginActivity } from './ui/SmartPluginActivity';
export { useBuilderDrafts } from './ui/useBuilderDrafts';
export { useBuilderLogs } from './ui/useBuilderLogs';
export { usePluginActions } from './ui/usePluginActions';
export { pluginChatHref, pluginChatMention } from './ui/pluginChat';
export { pluginStatusLabel, pluginStatusTone } from './ui/pluginStatus';
