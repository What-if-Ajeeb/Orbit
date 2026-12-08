# Migration map (Phase 0 proposal)

Generated from the real import graph of `src/` (722 files). Paths under `src/app/` are frozen because they are URLs. Nothing has been moved yet: this document is the approval artifact for Phase 2.

## Summary

| Layer | Files |
| --- | ---: |
| engine | 315 |
| features | 264 |
| app | 62 |
| platform | 44 |
| shared | 34 |
| testing | 3 |
| **total** | **722** |

Layer counts include colocated tests (a test follows its subject).

## app

| Old path | New path | Feature | Reason |
| --- | --- | --- | --- |
| `src/app/_layout.tsx` | `src/app/_layout.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/_layout.tsx` | `src/app/(app)/_layout.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/_layout.tsx` | `src/app/(app)/(tabs)/_layout.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/artifacts.tsx` | `src/app/(app)/(tabs)/artifacts.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/buddy.tsx` | `src/app/(app)/(tabs)/buddy.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/chat.tsx` | `src/app/(app)/(tabs)/chat.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/index.tsx` | `src/app/(app)/(tabs)/index.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/make.tsx` | `src/app/(app)/(tabs)/make.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/settings.tsx` | `src/app/(app)/(tabs)/settings.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/tasks.tsx` | `src/app/(app)/(tabs)/tasks.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/(tabs)/workflows.tsx` | `src/app/(app)/(tabs)/workflows.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/agent-action.tsx` | `src/app/(app)/agent-action.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/agents/[agentId]/index.tsx` | `src/app/(app)/agents/[agentId]/index.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/agents/[agentId]/tools.tsx` | `src/app/(app)/agents/[agentId]/tools.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/agents/index.tsx` | `src/app/(app)/agents/index.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/approvals.tsx` | `src/app/(app)/approvals.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/artifact.tsx` | `src/app/(app)/artifact.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/buddy/collection.tsx` | `src/app/(app)/buddy/collection.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/buddy/customize.tsx` | `src/app/(app)/buddy/customize.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/buddy/evolve.tsx` | `src/app/(app)/buddy/evolve.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/buddy/profile.tsx` | `src/app/(app)/buddy/profile.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/buddy/progress.tsx` | `src/app/(app)/buddy/progress.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/buddy/reactions.tsx` | `src/app/(app)/buddy/reactions.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/buddy/tree.tsx` | `src/app/(app)/buddy/tree.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/calendar.tsx` | `src/app/(app)/calendar.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/channels/[channelId].tsx` | `src/app/(app)/channels/[channelId].tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/connections.tsx` | `src/app/(app)/connections.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/conversations.tsx` | `src/app/(app)/conversations.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/events.tsx` | `src/app/(app)/events.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/harness.tsx` | `src/app/(app)/harness.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/marketplace.tsx` | `src/app/(app)/marketplace.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/onboarding/connect-your-apps.tsx` | `src/app/(app)/onboarding/connect-your-apps.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/permissions.tsx` | `src/app/(app)/permissions.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/plugin/[pluginId].tsx` | `src/app/(app)/plugin/[pluginId].tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/plugins/[pluginId].tsx` | `src/app/(app)/plugins/[pluginId].tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/plugins/builder.tsx` | `src/app/(app)/plugins/builder.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/plugins/index.tsx` | `src/app/(app)/plugins/index.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/plugins/my-plugins.tsx` | `src/app/(app)/plugins/my-plugins.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/policy.tsx` | `src/app/(app)/policy.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/projects.tsx` | `src/app/(app)/projects.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/account.tsx` | `src/app/(app)/settings/account.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/ai-connection.tsx` | `src/app/(app)/settings/ai-connection.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/appearance.tsx` | `src/app/(app)/settings/appearance.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/artifacts.tsx` | `src/app/(app)/settings/artifacts.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/buddy-chat.tsx` | `src/app/(app)/settings/buddy-chat.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/buddy-reactions.tsx` | `src/app/(app)/settings/buddy-reactions.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/data.tsx` | `src/app/(app)/settings/data.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/mcp.tsx` | `src/app/(app)/settings/mcp.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/memory.tsx` | `src/app/(app)/settings/memory.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/models.tsx` | `src/app/(app)/settings/models.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/monitoring-log.tsx` | `src/app/(app)/settings/monitoring-log.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/monitoring.tsx` | `src/app/(app)/settings/monitoring.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/navigation.tsx` | `src/app/(app)/settings/navigation.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/notifications.tsx` | `src/app/(app)/settings/notifications.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/settings/skills.tsx` | `src/app/(app)/settings/skills.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/task/[id].tsx` | `src/app/(app)/task/[id].tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/telemetry.tsx` | `src/app/(app)/telemetry.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/(app)/tool-permissions.tsx` | `src/app/(app)/tool-permissions.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/sign-in.tsx` | `src/app/sign-in.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/sign-up.tsx` | `src/app/sign-up.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/app/welcome.tsx` | `src/app/welcome.tsx` | — | Expo Router route; path frozen (URL/deep link). |
| `src/components/settings/NavigationSettings.rn.test.tsx` | `src/app/(app)/settings/NavigationSettings.rn.test.tsx` | — | Test of src/app/(app)/settings/navigation.tsx; follows its subject. |

## features

| Old path | New path | Feature | Reason |
| --- | --- | --- | --- |
| `src/components/actions/AgentActionCard.rn.test.tsx` | `src/features/chat/ui/AgentActionCard.rn.test.tsx` | chat | Test of src/components/actions/AgentActionCard.tsx; follows its subject. |
| `src/components/actions/AgentActionCard.tsx` | `src/features/chat/ui/AgentActionCard.tsx` | chat | Agent action cards rendered in chat. |
| `src/components/actions/EmailCard.tsx` | `src/features/chat/ui/EmailCard.tsx` | chat | Agent action cards rendered in chat. |
| `src/components/actions/MeetingCard.tsx` | `src/features/chat/ui/MeetingCard.tsx` | chat | Agent action cards rendered in chat. |
| `src/components/AddToChatSheet.tsx` | `src/features/chat/ui/AddToChatSheet.tsx` | chat | Chat composer sheet. |
| `src/components/AgentActivityTimeline.tsx` | `src/features/chat/ui/AgentActivityTimeline.tsx` | chat | Activity timeline shown in chat. |
| `src/components/AgentChatView.rn.test.tsx` | `src/features/chat/ui/AgentChatView.rn.test.tsx` | chat | Test of src/components/AgentChatView.tsx; follows its subject. |
| `src/components/AgentChatView.tsx` | `src/features/chat/ui/AgentChatView.tsx` | chat | Chat screen. |
| `src/components/agents/AgentChannelsSection.rn.test.tsx` | `src/features/agents/ui/AgentChannelsSection.rn.test.tsx` | agents | Agents slice UI. |
| `src/components/agents/AgentChannelsSection.tsx` | `src/features/agents/ui/AgentChannelsSection.tsx` | agents | Agents slice UI. |
| `src/components/AppSidebar.rn.test.tsx` | `src/features/navigation/ui/AppSidebar.rn.test.tsx` | navigation | Test of src/components/AppSidebar.tsx; follows its subject. |
| `src/components/AppSidebar.tsx` | `src/features/navigation/ui/AppSidebar.tsx` | navigation | Shell navigation. |
| `src/components/artifacts/ArtifactsBrowser.tsx` | `src/features/artifacts/ui/ArtifactsBrowser.tsx` | artifacts | Artifacts slice UI. |
| `src/components/BottomNavigation.rn.test.tsx` | `src/features/navigation/ui/BottomNavigation.rn.test.tsx` | navigation | Test of src/components/BottomNavigation.tsx; follows its subject. |
| `src/components/BottomNavigation.tsx` | `src/features/navigation/ui/BottomNavigation.tsx` | navigation | Shell navigation. |
| `src/components/buddy/BuddyAvatar.rn.test.tsx` | `src/features/buddy/ui/BuddyAvatar.rn.test.tsx` | buddy | Test of src/components/buddy/BuddyAvatar.tsx; follows its subject. |
| `src/components/buddy/BuddyAvatar.tsx` | `src/features/buddy/ui/BuddyAvatar.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/BuddyDetailHeader.tsx` | `src/features/buddy/ui/BuddyDetailHeader.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/BuddyHearts.rn.test.tsx` | `src/features/buddy/ui/BuddyHearts.rn.test.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/BuddyHearts.tsx` | `src/features/buddy/ui/BuddyHearts.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/BuddyProfileCard.rn.test.tsx` | `src/features/buddy/BuddyProfileCard.rn.test.tsx` | buddy | Test of src/lib/buddy/bones.ts; follows its subject. |
| `src/components/buddy/BuddyProfileCard.tsx` | `src/features/buddy/ui/BuddyProfileCard.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/character/RigCharacterAvatar.rn.test.tsx` | `src/features/buddy/RigCharacterAvatar.rn.test.tsx` | buddy | Test of src/lib/buddy/species.ts; follows its subject. |
| `src/components/buddy/character/RigCharacterAvatar.tsx` | `src/features/buddy/ui/character/RigCharacterAvatar.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/DockedBuddyCompanion.rn.test.tsx` | `src/features/buddy/ui/DockedBuddyCompanion.rn.test.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/DockedBuddyCompanion.tsx` | `src/features/buddy/ui/DockedBuddyCompanion.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/kiko/KikoAvatar.rn.test.tsx` | `src/features/buddy/ui/kiko/KikoAvatar.rn.test.tsx` | buddy | Test of src/components/buddy/kiko/KikoAvatar.tsx; follows its subject. |
| `src/components/buddy/kiko/KikoAvatar.tsx` | `src/features/buddy/ui/kiko/KikoAvatar.tsx` | buddy | Buddy slice UI. |
| `src/components/buddy/renderer.tsx` | `src/features/buddy/ui/renderer.tsx` | buddy | Buddy slice UI. |
| `src/components/channels/ChannelActionsSheet.tsx` | `src/features/channels/ui/ChannelActionsSheet.tsx` | channels | Channels slice UI. |
| `src/components/channels/ChannelEditorSheet.rn.test.tsx` | `src/features/channels/ui/ChannelEditorSheet.rn.test.tsx` | channels | Test of src/components/channels/ChannelEditorSheet.tsx; follows its subject. |
| `src/components/channels/ChannelEditorSheet.tsx` | `src/features/channels/ui/ChannelEditorSheet.tsx` | channels | Channels slice UI. |
| `src/components/channels/ChannelGlyph.tsx` | `src/features/channels/ui/ChannelGlyph.tsx` | channels | Channels slice UI. |
| `src/components/channels/ChannelPluginSheet.tsx` | `src/features/channels/ui/ChannelPluginSheet.tsx` | channels | Channels slice UI. |
| `src/components/channels/ChannelsSection.tsx` | `src/features/channels/ui/ChannelsSection.tsx` | channels | Channels slice UI. |
| `src/components/channels/useChannelDigests.ts` | `src/features/channels/ui/useChannelDigests.ts` | channels | Channels slice UI. |
| `src/components/channels/useChannelPlugins.ts` | `src/features/channels/ui/useChannelPlugins.ts` | channels | Channels slice UI. |
| `src/components/chat/ChatChannelsBar.rn.test.tsx` | `src/features/chat/ui/ChatChannelsBar.rn.test.tsx` | chat | Test of src/components/chat/ChatChannelsBar.tsx; follows its subject. |
| `src/components/chat/ChatChannelsBar.tsx` | `src/features/chat/ui/ChatChannelsBar.tsx` | chat | Chat slice UI. |
| `src/components/chat/usePluginMentions.ts` | `src/features/chat/ui/usePluginMentions.ts` | chat | Chat slice UI. |
| `src/components/ChatBubble.monitoring.rn.test.tsx` | `src/features/chat/state/ChatBubble.monitoring.rn.test.tsx` | chat | Test of src/lib/chat.ts; follows its subject. |
| `src/components/ChatBubble.plugin-post.rn.test.tsx` | `src/features/chat/state/ChatBubble.plugin-post.rn.test.tsx` | chat | Test of src/lib/chat.ts; follows its subject. |
| `src/components/ChatBubble.status-overview.rn.test.tsx` | `src/features/chat/state/ChatBubble.status-overview.rn.test.tsx` | chat | Test of src/lib/chat.ts; follows its subject. |
| `src/components/ChatBubble.tsx` | `src/features/chat/ui/ChatBubble.tsx` | chat | Chat UI. |
| `src/components/ChatEmptyState.tsx` | `src/features/chat/ui/ChatEmptyState.tsx` | chat | Chat UI. |
| `src/components/ChatHistoryPanel.tsx` | `src/features/chat/ui/ChatHistoryPanel.tsx` | chat | Chat UI. |
| `src/components/ChatOptionsMenu.rn.test.tsx` | `src/features/chat/ui/ChatOptionsMenu.rn.test.tsx` | chat | Test of src/components/ChatOptionsMenu.tsx; follows its subject. |
| `src/components/ChatOptionsMenu.tsx` | `src/features/chat/ui/ChatOptionsMenu.tsx` | chat | Chat UI. |
| `src/components/ChatRenameDialog.tsx` | `src/features/chat/ui/ChatRenameDialog.tsx` | chat | Chat UI. |
| `src/components/Composer.mentions.rn.test.tsx` | `src/features/chat/ui/Composer.mentions.rn.test.tsx` | chat | Test of src/components/Composer.tsx; follows its subject. |
| `src/components/Composer.tsx` | `src/features/chat/ui/Composer.tsx` | chat | Chat UI. |
| `src/components/FollowUpSuggestions.rn.test.tsx` | `src/features/chat/ui/FollowUpSuggestions.rn.test.tsx` | chat | Test of src/components/FollowUpSuggestions.tsx; follows its subject. |
| `src/components/FollowUpSuggestions.tsx` | `src/features/chat/ui/FollowUpSuggestions.tsx` | chat | Chat UI. |
| `src/components/make/MakeStarters.tsx` | `src/features/make/ui/MakeStarters.tsx` | make | Make slice UI. |
| `src/components/McpServersCard.tsx` | `src/features/settings/ui/McpServersCard.tsx` | settings | Settings UI. |
| `src/components/MessageActions.rn.test.tsx` | `src/features/chat/ui/MessageActions.rn.test.tsx` | chat | Test of src/components/MessageActions.tsx; follows its subject. |
| `src/components/MessageActions.tsx` | `src/features/chat/ui/MessageActions.tsx` | chat | Chat UI. |
| `src/components/NavigationFooter.rn.test.tsx` | `src/features/navigation/ui/NavigationFooter.rn.test.tsx` | navigation | Test of src/components/NavigationFooter.tsx; follows its subject. |
| `src/components/NavigationFooter.tsx` | `src/features/navigation/ui/NavigationFooter.tsx` | navigation | Shell navigation. |
| `src/components/onboarding/FeaturePreviewCard.tsx` | `src/features/onboarding/ui/FeaturePreviewCard.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OnboardingBackdrop.tsx` | `src/features/onboarding/ui/OnboardingBackdrop.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OnboardingContainer.tsx` | `src/features/onboarding/ui/OnboardingContainer.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OnboardingFlow.rn.test.tsx` | `src/features/onboarding/ui/OnboardingFlow.rn.test.tsx` | onboarding | Test of src/components/onboarding/OnboardingFlow.tsx; follows its subject. |
| `src/components/onboarding/OnboardingFlow.tsx` | `src/features/onboarding/ui/OnboardingFlow.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OnboardingNavigation.tsx` | `src/features/onboarding/ui/OnboardingNavigation.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OnboardingPage.tsx` | `src/features/onboarding/ui/OnboardingPage.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OnboardingPages.tsx` | `src/features/onboarding/ui/OnboardingPages.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OnboardingPreviews.tsx` | `src/features/onboarding/ui/OnboardingPreviews.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OnboardingProgress.tsx` | `src/features/onboarding/ui/OnboardingProgress.tsx` | onboarding | Onboarding slice UI. |
| `src/components/onboarding/OrbitIllustration.tsx` | `src/features/onboarding/ui/OrbitIllustration.tsx` | onboarding | Onboarding slice UI. |
| `src/components/OrientationController.rn.test.tsx` | `src/features/navigation/ui/OrientationController.rn.test.tsx` | navigation | Test of src/components/OrientationController.tsx; follows its subject. |
| `src/components/OrientationController.tsx` | `src/features/navigation/ui/OrientationController.tsx` | navigation | Shell behavior. |
| `src/components/plugins/AddChannelButton.rn.test.tsx` | `src/features/plugins/ui/AddChannelButton.rn.test.tsx` | plugins | Test of src/components/plugins/AddChannelButton.tsx; follows its subject. |
| `src/components/plugins/AddChannelButton.tsx` | `src/features/plugins/ui/AddChannelButton.tsx` | plugins | Plugin slice UI. |
| `src/components/plugins/BuilderControls.tsx` | `src/features/plugins/ui/BuilderControls.tsx` | plugins | Plugin slice UI. |
| `src/components/plugins/PluginApprovalHost.tsx` | `src/features/plugins/ui/PluginApprovalHost.tsx` | plugins | Plugin slice UI. |
| `src/components/plugins/PluginHomeChannelCard.rn.test.tsx` | `src/features/plugins/ui/PluginHomeChannelCard.rn.test.tsx` | plugins | Plugin slice UI. |
| `src/components/plugins/PluginSettingsForm.tsx` | `src/features/plugins/ui/PluginSettingsForm.tsx` | plugins | Plugin slice UI. |
| `src/components/plugins/SmartPluginActivity.tsx` | `src/features/plugins/ui/SmartPluginActivity.tsx` | plugins | Plugin slice UI. |
| `src/components/plugins/useBuilderDrafts.ts` | `src/features/plugins/ui/useBuilderDrafts.ts` | plugins | Plugin slice UI. |
| `src/components/plugins/useBuilderLogs.ts` | `src/features/plugins/ui/useBuilderLogs.ts` | plugins | Plugin slice UI. |
| `src/components/plugins/usePluginActions.ts` | `src/features/plugins/ui/usePluginActions.ts` | plugins | Plugin slice UI. |
| `src/components/settings/SettingsFeedback.tsx` | `src/features/settings/ui/SettingsFeedback.tsx` | settings | Settings slice UI. |
| `src/components/settings/SettingsGroup.tsx` | `src/features/settings/ui/SettingsGroup.tsx` | settings | Settings slice UI. |
| `src/components/settings/SettingsHeader.tsx` | `src/features/settings/ui/SettingsHeader.tsx` | settings | Settings slice UI. |
| `src/components/settings/SettingsRow.tsx` | `src/features/settings/ui/SettingsRow.tsx` | settings | Settings slice UI. |
| `src/components/settings/SettingsScreen.tsx` | `src/features/settings/ui/SettingsScreen.tsx` | settings | Settings slice UI. |
| `src/components/settings/SettingsSearch.tsx` | `src/features/settings/ui/SettingsSearch.tsx` | settings | Settings slice UI. |
| `src/components/SettingsNavRow.tsx` | `src/features/settings/ui/SettingsNavRow.tsx` | settings | Settings UI. |
| `src/components/SettingsSection.tsx` | `src/features/settings/ui/SettingsSection.tsx` | settings | Settings UI. |
| `src/components/TabletContextPanel.rn.test.tsx` | `src/features/navigation/ui/TabletContextPanel.rn.test.tsx` | navigation | Test of src/components/TabletContextPanel.tsx; follows its subject. |
| `src/components/TabletContextPanel.tsx` | `src/features/navigation/ui/TabletContextPanel.tsx` | navigation | Shell layout. |
| `src/components/TabletShell.rn.test.tsx` | `src/features/navigation/ui/TabletShell.rn.test.tsx` | navigation | Test of src/components/TabletShell.tsx; follows its subject. |
| `src/components/TabletShell.tsx` | `src/features/navigation/ui/TabletShell.tsx` | navigation | Shell layout. |
| `src/components/TabletSidebar.rn.test.tsx` | `src/features/navigation/ui/TabletSidebar.rn.test.tsx` | navigation | Test of src/components/TabletSidebar.tsx; follows its subject. |
| `src/components/TabletSidebar.tsx` | `src/features/navigation/ui/TabletSidebar.tsx` | navigation | Shell layout. |
| `src/components/TaskItem.tsx` | `src/features/tasks/ui/TaskItem.tsx` | tasks | Tasks UI. |
| `src/components/tasks/AgentTaskRow.tsx` | `src/features/tasks/ui/AgentTaskRow.tsx` | tasks | Tasks slice UI. |
| `src/components/tasks/TaskDetail.tsx` | `src/features/tasks/ui/TaskDetail.tsx` | tasks | Tasks slice UI. |
| `src/components/tasks/TaskGroupSection.tsx` | `src/features/tasks/ui/TaskGroupSection.tsx` | tasks | Tasks slice UI. |
| `src/components/tasks/TaskOutputCards.tsx` | `src/features/tasks/ui/TaskOutputCards.tsx` | tasks | Tasks slice UI. |
| `src/components/tasks/TaskPulse.tsx` | `src/features/tasks/ui/TaskPulse.tsx` | tasks | Tasks slice UI. |
| `src/components/tasks/TaskWorkspaceControls.tsx` | `src/features/tasks/ui/TaskWorkspaceControls.tsx` | tasks | Tasks slice UI. |
| `src/components/ThinkingIndicator.rn.test.tsx` | `src/features/chat/ui/ThinkingIndicator.rn.test.tsx` | chat | Test of src/components/ThinkingIndicator.tsx; follows its subject. |
| `src/components/ThinkingIndicator.tsx` | `src/features/chat/ui/ThinkingIndicator.tsx` | chat | Chat UI. |
| `src/components/ToolStatusList.rn.test.tsx` | `src/features/chat/ui/ToolStatusList.rn.test.tsx` | chat | Test of src/components/ToolStatusList.tsx; follows its subject. |
| `src/components/ToolStatusList.tsx` | `src/features/chat/ui/ToolStatusList.tsx` | chat | Chat UI. |
| `src/components/TurnFailure.tsx` | `src/features/chat/ui/TurnFailure.tsx` | chat | Chat UI. |
| `src/context/bottom-navigation.tsx` | `src/features/navigation/state/bottom-navigation.tsx` | navigation | Shell navigation state; reads plugins feature. |
| `src/context/buddy-reactions.tsx` | `src/features/buddy/state/reactions-context.tsx` | buddy | Buddy reaction provider. |
| `src/context/channels.tsx` | `src/features/channels/state/context.tsx` | channels | Channel store provider. |
| `src/context/navigation-footer.tsx` | `src/features/navigation/state/navigation-footer.tsx` | navigation | Shell navigation visibility. |
| `src/context/onboarding.tsx` | `src/features/onboarding/state/context.tsx` | onboarding | Onboarding state. |
| `src/context/plugins.tsx` | `src/features/plugins/state/context.tsx` | plugins | Plugin platform provider. |
| `src/hooks/useChatDraft.ts` | `src/features/chat/hooks/useChatDraft.ts` | chat | Chat-specific. |
| `src/hooks/useChatTurn.ts` | `src/features/chat/hooks/useChatTurn.ts` | chat | Chat-specific. |
| `src/hooks/useRouteBuddy.ts` | `src/features/buddy/hooks/useRouteBuddy.ts` | buddy | Buddy-specific. |
| `src/lib/artifacts/bridge.test.ts` | `src/features/artifacts/bridge.test.ts` | artifacts | Test of src/lib/artifacts/bridge.ts; follows its subject. |
| `src/lib/artifacts/bridge.ts` | `src/features/artifacts/bridge.ts` | artifacts | Artifacts domain. |
| `src/lib/artifacts/export.test.ts` | `src/features/artifacts/export.test.ts` | artifacts | Test of src/lib/artifacts/export.ts; follows its subject. |
| `src/lib/artifacts/export.ts` | `src/features/artifacts/export.ts` | artifacts | Artifacts domain. |
| `src/lib/artifacts/highlight.test.ts` | `src/features/artifacts/highlight.test.ts` | artifacts | Test of src/lib/artifacts/highlight.ts; follows its subject. |
| `src/lib/artifacts/highlight.ts` | `src/features/artifacts/highlight.ts` | artifacts | Artifacts domain. |
| `src/lib/artifacts/index.ts` | `src/features/artifacts/index.ts` | artifacts | Artifacts domain. |
| `src/lib/artifacts/markdown.test.ts` | `src/features/artifacts/markdown.test.ts` | artifacts | Test of src/lib/artifacts/markdown.ts; follows its subject. |
| `src/lib/artifacts/markdown.ts` | `src/features/artifacts/markdown.ts` | artifacts | Artifacts domain. |
| `src/lib/artifacts/preview.test.ts` | `src/features/artifacts/preview.test.ts` | artifacts | Test of src/lib/artifacts/preview.ts; follows its subject. |
| `src/lib/artifacts/preview.ts` | `src/features/artifacts/preview.ts` | artifacts | Artifacts domain. |
| `src/lib/artifacts/store.test.ts` | `src/features/artifacts/store.test.ts` | artifacts | Test of src/lib/artifacts/store.ts; follows its subject. |
| `src/lib/artifacts/store.ts` | `src/features/artifacts/store.ts` | artifacts | Artifacts domain. |
| `src/lib/artifacts/types.ts` | `src/features/artifacts/types.ts` | artifacts | Artifacts domain. |
| `src/lib/bottom-navigation-storage.test.ts` | `src/features/navigation/state/bottom-navigation-storage.test.ts` | navigation | Test of src/lib/bottom-navigation-storage.ts; follows its subject. |
| `src/lib/bottom-navigation-storage.ts` | `src/features/navigation/state/bottom-navigation-storage.ts` | navigation | Nav slot persistence. |
| `src/lib/bottom-navigation.test.ts` | `src/features/navigation/state/bottom-navigation.test.ts` | navigation | Test of src/lib/bottom-navigation.ts; follows its subject. |
| `src/lib/bottom-navigation.ts` | `src/features/navigation/state/bottom-navigation.ts` | navigation | Nav slot model. |
| `src/lib/buddy/ask-detector.test.ts` | `src/features/buddy/ask-detector.test.ts` | buddy | Test of src/lib/buddy/ask-detector.ts; follows its subject. |
| `src/lib/buddy/ask-detector.ts` | `src/features/buddy/ask-detector.ts` | buddy | Buddy domain. |
| `src/lib/buddy/bones.test.ts` | `src/features/buddy/bones.test.ts` | buddy | Test of src/lib/buddy/bones.ts; follows its subject. |
| `src/lib/buddy/bones.ts` | `src/features/buddy/bones.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets.test.ts` | `src/features/buddy/assets.test.ts` | buddy | Test of src/lib/buddy/species.ts; follows its subject. |
| `src/lib/buddy/characters/assets/bear.ts` | `src/features/buddy/characters/assets/bear.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/beaver.ts` | `src/features/buddy/characters/assets/beaver.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/cat.ts` | `src/features/buddy/characters/assets/cat.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/cheetah.ts` | `src/features/buddy/characters/assets/cheetah.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/deer.ts` | `src/features/buddy/characters/assets/deer.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/dolphin.ts` | `src/features/buddy/characters/assets/dolphin.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/elephant.ts` | `src/features/buddy/characters/assets/elephant.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/golden-retriever.ts` | `src/features/buddy/characters/assets/golden-retriever.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/labrador.ts` | `src/features/buddy/characters/assets/labrador.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/lion.ts` | `src/features/buddy/characters/assets/lion.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/owl.ts` | `src/features/buddy/characters/assets/owl.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/panda.ts` | `src/features/buddy/characters/assets/panda.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/parrot.ts` | `src/features/buddy/characters/assets/parrot.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/raven.ts` | `src/features/buddy/characters/assets/raven.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/assets/wolf.ts` | `src/features/buddy/characters/assets/wolf.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/core/loader.test.ts` | `src/features/buddy/characters/core/loader.test.ts` | buddy | Test of src/lib/buddy/characters/core/loader.ts; follows its subject. |
| `src/lib/buddy/characters/core/loader.ts` | `src/features/buddy/characters/core/loader.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/core/parts.ts` | `src/features/buddy/characters/core/parts.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/core/types.ts` | `src/features/buddy/characters/core/types.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/core/xml.test.ts` | `src/features/buddy/characters/core/xml.test.ts` | buddy | Test of src/lib/buddy/characters/core/xml.ts; follows its subject. |
| `src/lib/buddy/characters/core/xml.ts` | `src/features/buddy/characters/core/xml.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/defineRig.ts` | `src/features/buddy/characters/defineRig.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/index.ts` | `src/features/buddy/characters/index.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/kiko/assetSources.test.ts` | `src/features/buddy/characters/kiko/assetSources.test.ts` | buddy | Test of src/lib/buddy/characters/kiko/assetSources.ts; follows its subject. |
| `src/lib/buddy/characters/kiko/assetSources.ts` | `src/features/buddy/characters/kiko/assetSources.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/kiko/base.ts` | `src/features/buddy/characters/kiko/base.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/kiko/svgLoader.test.ts` | `src/features/buddy/characters/kiko/svgLoader.test.ts` | buddy | Test of src/lib/buddy/characters/kiko/svgLoader.ts; follows its subject. |
| `src/lib/buddy/characters/kiko/svgLoader.ts` | `src/features/buddy/characters/kiko/svgLoader.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/kiko/svgParts.test.ts` | `src/features/buddy/characters/kiko/svgParts.test.ts` | buddy | Test of src/lib/buddy/characters/kiko/svgParts.ts; follows its subject. |
| `src/lib/buddy/characters/kiko/svgParts.ts` | `src/features/buddy/characters/kiko/svgParts.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/profiles.test.ts` | `src/features/buddy/characters/profiles.test.ts` | buddy | Test of src/lib/buddy/characters/profiles.ts; follows its subject. |
| `src/lib/buddy/characters/profiles.ts` | `src/features/buddy/characters/profiles.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/rigs.ts` | `src/features/buddy/characters/rigs.ts` | buddy | Buddy domain. |
| `src/lib/buddy/characters/roster.test.ts` | `src/features/buddy/roster.test.ts` | buddy | Test of src/lib/buddy/personality.ts; follows its subject. |
| `src/lib/buddy/characters/roster.ts` | `src/features/buddy/characters/roster.ts` | buddy | Buddy domain. |
| `src/lib/buddy/chat-settings.test.ts` | `src/features/buddy/chat-settings.test.ts` | buddy | Test of src/lib/buddy/chat-settings.ts; follows its subject. |
| `src/lib/buddy/chat-settings.ts` | `src/features/buddy/chat-settings.ts` | buddy | Buddy domain. |
| `src/lib/buddy/commands.test.ts` | `src/features/buddy/commands.test.ts` | buddy | Test of src/lib/buddy/commands.ts; follows its subject. |
| `src/lib/buddy/commands.ts` | `src/features/buddy/commands.ts` | buddy | Buddy domain. |
| `src/lib/buddy/engine/cooldowns.ts` | `src/features/buddy/engine/cooldowns.ts` | buddy | Buddy domain. |
| `src/lib/buddy/engine/reaction-text.test.ts` | `src/features/buddy/engine/reaction-text.test.ts` | buddy | Test of src/lib/buddy/engine/reaction-text.ts; follows its subject. |
| `src/lib/buddy/engine/reaction-text.ts` | `src/features/buddy/engine/reaction-text.ts` | buddy | Buddy domain. |
| `src/lib/buddy/engine/reactionEngine.test.ts` | `src/features/buddy/engine/reactionEngine.test.ts` | buddy | Test of src/lib/buddy/engine/reactionEngine.ts; follows its subject. |
| `src/lib/buddy/engine/reactionEngine.ts` | `src/features/buddy/engine/reactionEngine.ts` | buddy | Buddy domain. |
| `src/lib/buddy/engine/stateMachine.more.test.ts` | `src/features/buddy/engine/stateMachine.more.test.ts` | buddy | Test of src/lib/buddy/engine/stateMachine.ts; follows its subject. |
| `src/lib/buddy/engine/stateMachine.test.ts` | `src/features/buddy/engine/stateMachine.test.ts` | buddy | Test of src/lib/buddy/engine/stateMachine.ts; follows its subject. |
| `src/lib/buddy/engine/stateMachine.ts` | `src/features/buddy/engine/stateMachine.ts` | buddy | Buddy domain. |
| `src/lib/buddy/event-sources.ts` | `src/features/buddy/event-sources.ts` | buddy | Buddy domain. |
| `src/lib/buddy/events.test.ts` | `src/features/buddy/events.test.ts` | buddy | Test of src/lib/buddy/events.ts; follows its subject. |
| `src/lib/buddy/events.ts` | `src/features/buddy/events.ts` | buddy | Buddy domain. |
| `src/lib/buddy/index.test.ts` | `src/features/buddy/index.test.ts` | buddy | Test of src/lib/buddy/events.ts; follows its subject. |
| `src/lib/buddy/index.ts` | `src/features/buddy/index.ts` | buddy | Buddy domain. |
| `src/lib/buddy/personality.ts` | `src/features/buddy/personality.ts` | buddy | Buddy domain. |
| `src/lib/buddy/progression.ts` | `src/features/buddy/progression.ts` | buddy | Buddy domain. |
| `src/lib/buddy/reaction-settings.test.ts` | `src/features/buddy/reaction-settings.test.ts` | buddy | Test of src/lib/buddy/reaction-settings.ts; follows its subject. |
| `src/lib/buddy/reaction-settings.ts` | `src/features/buddy/reaction-settings.ts` | buddy | Buddy domain. |
| `src/lib/buddy/reward-ledger.test.ts` | `src/features/buddy/reward-ledger.test.ts` | buddy | Test of src/lib/buddy/reward-ledger.ts; follows its subject. |
| `src/lib/buddy/reward-ledger.ts` | `src/features/buddy/reward-ledger.ts` | buddy | Buddy domain. |
| `src/lib/buddy/reward-policy.ts` | `src/features/buddy/reward-policy.ts` | buddy | Buddy domain. |
| `src/lib/buddy/rewards.test.ts` | `src/features/buddy/rewards.test.ts` | buddy | Test of src/lib/buddy/rewards.ts; follows its subject. |
| `src/lib/buddy/rewards.ts` | `src/features/buddy/rewards.ts` | buddy | Buddy domain. |
| `src/lib/buddy/share.test.ts` | `src/features/buddy/share.test.ts` | buddy | Test of src/lib/buddy/share.ts; follows its subject. |
| `src/lib/buddy/share.ts` | `src/features/buddy/share.ts` | buddy | Buddy domain. |
| `src/lib/buddy/soul.test.ts` | `src/features/buddy/soul.test.ts` | buddy | Test of src/lib/buddy/soul.ts; follows its subject. |
| `src/lib/buddy/soul.ts` | `src/features/buddy/soul.ts` | buddy | Buddy domain. |
| `src/lib/buddy/species.ts` | `src/features/buddy/species.ts` | buddy | Buddy domain. |
| `src/lib/buddy/store.test.ts` | `src/features/buddy/store.test.ts` | buddy | Test of src/lib/buddy/store.ts; follows its subject. |
| `src/lib/buddy/store.ts` | `src/features/buddy/store.ts` | buddy | Buddy domain. |
| `src/lib/buddy/types.ts` | `src/features/buddy/types.ts` | buddy | Buddy domain. |
| `src/lib/calendar-ics-intent.test.ts` | `src/features/calendar/state/calendar-ics-intent.test.ts` | calendar | Test of src/lib/calendar-ics-intent.ts; follows its subject. |
| `src/lib/calendar-ics-intent.ts` | `src/features/calendar/state/calendar-ics-intent.ts` | calendar | ICS intent parsing. |
| `src/lib/calendar-ics.test.ts` | `src/features/calendar/state/calendar-ics.test.ts` | calendar | Test of src/lib/calendar-ics.ts; follows its subject. |
| `src/lib/calendar-ics.ts` | `src/features/calendar/state/calendar-ics.ts` | calendar | iCalendar import/export. |
| `src/lib/calendar-reminders.test.ts` | `src/features/calendar/state/calendar-reminders.test.ts` | calendar | Test of src/lib/calendar-reminders.ts; follows its subject. |
| `src/lib/calendar-reminders.ts` | `src/features/calendar/state/calendar-reminders.ts` | calendar | Reminder notifications. |
| `src/lib/calendar.test.ts` | `src/features/calendar/state/calendar.test.ts` | calendar | Test of src/lib/calendar.ts; follows its subject. |
| `src/lib/calendar.ts` | `src/features/calendar/state/calendar.ts` | calendar | Calendar domain store. |
| `src/lib/channels/digest-ai.test.ts` | `src/features/channels/digest-ai.test.ts` | channels | Test of src/lib/channels/digest-ai.ts; follows its subject. |
| `src/lib/channels/digest-ai.ts` | `src/features/channels/digest-ai.ts` | channels | Channels domain state. |
| `src/lib/channels/digest.test.ts` | `src/features/channels/digest.test.ts` | channels | Test of src/lib/channels/digest.ts; follows its subject. |
| `src/lib/channels/digest.ts` | `src/features/channels/digest.ts` | channels | Channels domain state. |
| `src/lib/channels/index.ts` | `src/features/channels/index.ts` | channels | Channels domain state. |
| `src/lib/channels/migration.test.ts` | `src/features/channels/migration.test.ts` | channels | Test of src/lib/channels/migration.ts; follows its subject. |
| `src/lib/channels/migration.ts` | `src/features/channels/migration.ts` | channels | Channels domain state. |
| `src/lib/channels/peek-tools.test.ts` | `src/features/channels/peek-tools.test.ts` | channels | Test of src/lib/channels/peek-tools.ts; follows its subject. |
| `src/lib/channels/peek-tools.ts` | `src/features/channels/peek-tools.ts` | channels | Channels domain state. |
| `src/lib/channels/prompt.test.ts` | `src/features/channels/prompt.test.ts` | channels | Test of src/lib/channels/prompt.ts; follows its subject. |
| `src/lib/channels/prompt.ts` | `src/features/channels/prompt.ts` | channels | Channels domain state. |
| `src/lib/channels/status-tools.ts` | `src/features/channels/status-tools.ts` | channels | Channels domain state. |
| `src/lib/channels/status.test.ts` | `src/features/channels/status.test.ts` | channels | Test of src/lib/channels/status.ts; follows its subject. |
| `src/lib/channels/status.ts` | `src/features/channels/status.ts` | channels | Channels domain state. |
| `src/lib/channels/store.test.ts` | `src/features/channels/store.test.ts` | channels | Test of src/lib/channels/store.ts; follows its subject. |
| `src/lib/channels/store.ts` | `src/features/channels/store.ts` | channels | Channels domain state. |
| `src/lib/channels/types.test.ts` | `src/features/channels/types.test.ts` | channels | Test of src/lib/channels/types.ts; follows its subject. |
| `src/lib/channels/types.ts` | `src/features/channels/types.ts` | channels | Channels domain state. |
| `src/lib/chat-attachments.test.ts` | `src/features/chat/state/chat-attachments.test.ts` | chat | Test of src/lib/chat-attachments.ts; follows its subject. |
| `src/lib/chat-attachments.ts` | `src/features/chat/state/chat-attachments.ts` | chat | Attachment handling. |
| `src/lib/chat-followups.test.ts` | `src/features/chat/state/chat-followups.test.ts` | chat | Test of src/lib/chat-followups.ts; follows its subject. |
| `src/lib/chat-followups.ts` | `src/features/chat/state/chat-followups.ts` | chat | Follow-up suggestions. |
| `src/lib/chat-markdown.test.ts` | `src/features/chat/state/chat-markdown.test.ts` | chat | Test of src/lib/chat-markdown.ts; follows its subject. |
| `src/lib/chat-markdown.ts` | `src/features/chat/state/chat-markdown.ts` | chat | Chat markdown helpers. |
| `src/lib/chat-preferences.test.ts` | `src/features/chat/state/chat-preferences.test.ts` | chat | Test of src/lib/chat-preferences.ts; follows its subject. |
| `src/lib/chat-preferences.ts` | `src/features/chat/state/chat-preferences.ts` | chat | Chat preferences. |
| `src/lib/chat-store.test.ts` | `src/features/chat/state/chat-store.test.ts` | chat | Test of src/lib/chat-store.ts; follows its subject. |
| `src/lib/chat-store.ts` | `src/features/chat/state/chat-store.ts` | chat | Chat persistence. |
| `src/lib/chat-turn.test.ts` | `src/features/chat/state/chat-turn.test.ts` | chat | Test of src/lib/chat-turn.ts; follows its subject. |
| `src/lib/chat-turn.ts` | `src/features/chat/state/chat-turn.ts` | chat | Turn orchestration. |
| `src/lib/chat.ts` | `src/features/chat/state/chat.ts` | chat | Chat-store registry facade. |
| `src/lib/make/templates.test.ts` | `src/features/make/state/templates.test.ts` | make | Test of src/lib/make/templates.ts; follows its subject. |
| `src/lib/make/templates.ts` | `src/features/make/state/templates.ts` | make | Make templates. |
| `src/lib/onboarding.test.ts` | `src/features/onboarding/state/onboarding.test.ts` | onboarding | Test of src/lib/onboarding.ts; follows its subject. |
| `src/lib/onboarding.ts` | `src/features/onboarding/state/onboarding.ts` | onboarding | Onboarding state. |
| `src/lib/orbit-greeting.test.ts` | `src/features/chat/state/orbit-greeting.test.ts` | chat | Test of src/lib/orbit-greeting.ts; follows its subject. |
| `src/lib/orbit-greeting.ts` | `src/features/chat/state/orbit-greeting.ts` | chat | Home/chat greeting text. |
| `src/lib/pinned-plugins.test.ts` | `src/features/plugins/state/pinned-plugins.test.ts` | plugins | Test of src/lib/pinned-plugins.ts; follows its subject. |
| `src/lib/pinned-plugins.ts` | `src/features/plugins/state/pinned-plugins.ts` | plugins | Plugin UI preference. |
| `src/lib/project-scopes.ts` | `src/features/chat/state/project-scopes.ts` | chat | Chat project scoping. |
| `src/lib/task-workspace.test.ts` | `src/features/tasks/state/task-workspace.test.ts` | tasks | Test of src/lib/task-workspace.ts; follows its subject. |
| `src/lib/task-workspace.ts` | `src/features/tasks/state/task-workspace.ts` | tasks | Task workspace model. |
| `src/lib/tasks.ts` | `src/features/tasks/state/tasks.ts` | tasks | User task domain store. |
| `src/lib/welcome.test.ts` | `src/features/onboarding/state/welcome.test.ts` | onboarding | Test of src/lib/welcome.ts; follows its subject. |
| `src/lib/welcome.ts` | `src/features/onboarding/state/welcome.ts` | onboarding | Onboarding/welcome state. |
| `src/lib/workflows.test.ts` | `src/features/workflows/state/workflows.test.ts` | workflows | Test of src/lib/workflows.ts; follows its subject. |
| `src/lib/workflows.ts` | `src/features/workflows/state/workflows.ts` | workflows | Workflow runs. |

## engine

| Old path | New path | Feature | Reason |
| --- | --- | --- | --- |
| `src/components/ChatBubble.rn.test.tsx` | `src/engine/agent-runtime/ChatBubble.rn.test.tsx` | agent-runtime | Test of src/lib/agent-runtime/types.ts; follows its subject. |
| `src/components/permissions/CompanionPairingModal.tsx` | `src/engine/permissions/ui/CompanionPairingModal.tsx` | permissions | Permission dialogs are the engine permission surface; flagged. |
| `src/components/permissions/PermissionDialog.tsx` | `src/engine/permissions/ui/PermissionDialog.tsx` | permissions | Permission dialogs are the engine permission surface; flagged. |
| `src/components/permissions/PermissionHost.tsx` | `src/engine/permissions/ui/PermissionHost.tsx` | permissions | Permission dialogs are the engine permission surface; flagged. |
| `src/components/tasks/TaskPulse.rn.test.tsx` | `src/engine/monitoring/TaskPulse.rn.test.tsx` | monitoring | Test of src/lib/monitoring/rules.ts; follows its subject. |
| `src/components/tasks/TaskWorkspaceScreen.rn.test.tsx` | `src/engine/agent-runtime/TaskWorkspaceScreen.rn.test.tsx` | agent-runtime | Test of src/lib/agent-runtime/types.ts; follows its subject. |
| `src/lib/agent-actions/agent-actions.test.ts` | `src/engine/agent-actions/agent-actions.test.ts` | agent-actions | Test of src/lib/agent-actions/integrations.ts; follows its subject. |
| `src/lib/agent-actions/integrations.test.ts` | `src/engine/agent-actions/integrations.test.ts` | agent-actions | Test of src/lib/agent-actions/integrations.ts; follows its subject. |
| `src/lib/agent-actions/integrations.ts` | `src/engine/agent-actions/integrations.ts` | agent-actions | Action cards service. |
| `src/lib/agent-actions/service.ts` | `src/engine/agent-actions/service.ts` | agent-actions | Action cards service. |
| `src/lib/agent-actions/store.ts` | `src/engine/agent-actions/store.ts` | agent-actions | Action cards service. |
| `src/lib/agent-actions/types.ts` | `src/engine/agent-actions/types.ts` | agent-actions | Action cards service. |
| `src/lib/agent-runtime/attempt-lifecycle.test.ts` | `src/engine/agent-runtime/attempt-lifecycle.test.ts` | agent-runtime | Test of src/lib/agent-runtime/task-manager.ts; follows its subject. |
| `src/lib/agent-runtime/background-task-runtime.test.ts` | `src/engine/agent-runtime/background-task-runtime.test.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/background-task-runtime.ts` | `src/engine/agent-runtime/background-task-runtime.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/budgets.test.ts` | `src/engine/agent-runtime/budgets.test.ts` | agent-runtime | Test of src/lib/agent-runtime/budgets.ts; follows its subject. |
| `src/lib/agent-runtime/budgets.ts` | `src/engine/agent-runtime/budgets.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/capability-router.test.ts` | `src/engine/agent-runtime/capability-router.test.ts` | agent-runtime | Test of src/lib/agent-runtime/capability-router.ts; follows its subject. |
| `src/lib/agent-runtime/capability-router.ts` | `src/engine/agent-runtime/capability-router.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/grants.test.ts` | `src/engine/agent-runtime/grants.test.ts` | agent-runtime | Test of src/lib/agent-runtime/grants.ts; follows its subject. |
| `src/lib/agent-runtime/grants.ts` | `src/engine/agent-runtime/grants.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/hash.ts` | `src/engine/agent-runtime/hash.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/orchestrator.test.ts` | `src/engine/agent-runtime/orchestrator.test.ts` | agent-runtime | Test of src/lib/agent-runtime/orchestrator.ts; follows its subject. |
| `src/lib/agent-runtime/orchestrator.ts` | `src/engine/agent-runtime/orchestrator.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/runtime-core.test.ts` | `src/engine/skills/runtime-core.test.ts` | skills | Test of src/lib/skills.ts; follows its subject. |
| `src/lib/agent-runtime/scheduler.test.ts` | `src/engine/agent-runtime/scheduler.test.ts` | agent-runtime | Test of src/lib/agent-runtime/scheduler.ts; follows its subject. |
| `src/lib/agent-runtime/scheduler.ts` | `src/engine/agent-runtime/scheduler.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/silent-reply.ts` | `src/engine/agent-runtime/silent-reply.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/task-manager.test.ts` | `src/engine/agent-runtime/task-manager.test.ts` | agent-runtime | Test of src/lib/agent-runtime/task-manager.ts; follows its subject. |
| `src/lib/agent-runtime/task-manager.ts` | `src/engine/agent-runtime/task-manager.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/types.ts` | `src/engine/agent-runtime/types.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/verification.ts` | `src/engine/agent-runtime/verification.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-runtime/wake-check.ts` | `src/engine/agent-runtime/wake-check.ts` | agent-runtime | Durable agent runtime. |
| `src/lib/agent-settings.test.ts` | `src/engine/agent-runtime/agent-settings.test.ts` | agent-runtime | Test of src/lib/agent-settings.ts; follows its subject. |
| `src/lib/agent-settings.ts` | `src/engine/agent-runtime/agent-settings.ts` | agent-runtime | Agent config + tool allowlist. |
| `src/lib/ai/agent-action-tools.test.ts` | `src/engine/ai/agent-action-tools.test.ts` | ai | Test of src/lib/ai/agent-action-tools.ts; follows its subject. |
| `src/lib/ai/agent-action-tools.ts` | `src/engine/ai/agent-action-tools.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/agent.ts` | `src/engine/ai/agent.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/artifact-tools.test.ts` | `src/engine/ai/artifact-tools.test.ts` | ai | Test of src/lib/ai/artifact-tools.ts; follows its subject. |
| `src/lib/ai/artifact-tools.ts` | `src/engine/ai/artifact-tools.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/attachment-content.test.ts` | `src/engine/ai/attachment-content.test.ts` | ai | Test of src/lib/ai/attachment-content.ts; follows its subject. |
| `src/lib/ai/attachment-content.ts` | `src/engine/ai/attachment-content.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/buddy-chat-context.test.ts` | `src/engine/ai/buddy-chat-context.test.ts` | ai | Test of src/lib/ai/buddy-chat-context.ts; follows its subject. |
| `src/lib/ai/buddy-chat-context.ts` | `src/engine/ai/buddy-chat-context.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/buddy-chat.test.ts` | `src/engine/ai/buddy-chat.test.ts` | ai | Test of src/lib/ai/buddy-chat.ts; follows its subject. |
| `src/lib/ai/buddy-chat.ts` | `src/engine/ai/buddy-chat.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/calendar-tools.test.ts` | `src/engine/ai/calendar-tools.test.ts` | ai | Test of src/lib/ai/calendar-tools.ts; follows its subject. |
| `src/lib/ai/calendar-tools.ts` | `src/engine/ai/calendar-tools.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/file-safety-tools.ts` | `src/engine/ai/file-safety-tools.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/local-agent.test.ts` | `src/engine/ai/local-agent.test.ts` | ai | Test of src/lib/ai/local-agent.ts; follows its subject. |
| `src/lib/ai/local-agent.ts` | `src/engine/ai/local-agent.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/ollama-resolve.test.ts` | `src/engine/ai/ollama-resolve.test.ts` | ai | Test of src/lib/ai/ollama-resolve.ts; follows its subject. |
| `src/lib/ai/ollama-resolve.ts` | `src/engine/ai/ollama-resolve.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/ollama-url.ts` | `src/engine/ai/ollama-url.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/ollama.test.ts` | `src/engine/ai/ollama.test.ts` | ai | Test of src/lib/ai/ollama.ts; follows its subject. |
| `src/lib/ai/ollama.ts` | `src/engine/ai/ollama.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/prompt.test.ts` | `src/engine/ai/prompt.test.ts` | ai | Test of src/lib/ai/prompt.ts; follows its subject. |
| `src/lib/ai/prompt.ts` | `src/engine/ai/prompt.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/provider-registry.ts` | `src/engine/ai/provider-registry.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/providers.test.ts` | `src/engine/ai/providers.test.ts` | ai | Test of src/lib/ai/providers.ts; follows its subject. |
| `src/lib/ai/providers.ts` | `src/engine/ai/providers.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/settings.test.ts` | `src/engine/ai/settings.test.ts` | ai | Test of src/lib/ai/settings.ts; follows its subject. |
| `src/lib/ai/settings.ts` | `src/engine/ai/settings.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/task-tools.ts` | `src/engine/ai/task-tools.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/tool-registry.ts` | `src/engine/ai/tool-registry.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/tool-wiring.test.ts` | `src/engine/agent-runtime/tool-wiring.test.ts` | agent-runtime | Test of src/lib/agent-settings.ts; follows its subject. |
| `src/lib/ai/tools.ts` | `src/engine/ai/tools.ts` | ai | Providers, tools, prompt. |
| `src/lib/ai/types.ts` | `src/engine/ai/types.ts` | ai | Providers, tools, prompt. |
| `src/lib/chat-transaction.regression.test.ts` | `src/engine/agent-runtime/chat-transaction.regression.test.ts` | agent-runtime | Test of src/lib/agent-runtime/task-manager.ts; follows its subject. |
| `src/lib/cordis-tools.ts` | `src/engine/harness/cordis-tools.ts` | harness | Read-only Cordis agent tools. |
| `src/lib/events.ts` | `src/engine/agent-runtime/events.ts` | agent-runtime | Agent event log; DB-backed. |
| `src/lib/harness/cordis.ts` | `src/engine/harness/cordis.ts` | harness | Cordis spine. |
| `src/lib/harness/hermes.ts` | `src/engine/harness/hermes.ts` | harness | Cordis spine. |
| `src/lib/harness/index.test.ts` | `src/engine/harness/index.test.ts` | harness | Test of src/lib/harness/index.ts; follows its subject. |
| `src/lib/harness/index.ts` | `src/engine/harness/index.ts` | harness | Cordis spine. |
| `src/lib/harness/plugins/orbit-agent.ts` | `src/engine/harness/plugins/orbit-agent.ts` | harness | Cordis spine. |
| `src/lib/harness/plugins/orbit-llm.ts` | `src/engine/harness/plugins/orbit-llm.ts` | harness | Cordis spine. |
| `src/lib/harness/plugins/orbit-mcp.ts` | `src/engine/harness/plugins/orbit-mcp.ts` | harness | Cordis spine. |
| `src/lib/harness/plugins/orbit-session.ts` | `src/engine/harness/plugins/orbit-session.ts` | harness | Cordis spine. |
| `src/lib/harness/plugins/orbit-tools.ts` | `src/engine/harness/plugins/orbit-tools.ts` | harness | Cordis spine. |
| `src/lib/harness/spine/boot.tsx` | `src/engine/harness/spine/boot.tsx` | harness | Cordis spine. |
| `src/lib/harness/spine/context.ts` | `src/engine/harness/spine/context.ts` | harness | Cordis spine. |
| `src/lib/harness/types.ts` | `src/engine/harness/types.ts` | harness | Cordis spine. |
| `src/lib/hermes/__snapshots__/prompt-fixtures.test.ts.snap` | `src/engine/hermes/__snapshots__/prompt-fixtures.test.ts.snap` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/context-compression.test.ts` | `src/engine/hermes/context-compression.test.ts` | hermes | Test of src/lib/hermes/context-compression.ts; follows its subject. |
| `src/lib/hermes/context-compression.ts` | `src/engine/hermes/context-compression.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/delivery-telemetry.ts` | `src/engine/hermes/delivery-telemetry.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/hermes.test.ts` | `src/engine/ai/hermes.test.ts` | ai | Test of src/lib/ai/settings.ts; follows its subject. |
| `src/lib/hermes/index.ts` | `src/engine/hermes/index.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/memory-budget.ts` | `src/engine/hermes/memory-budget.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/memory-write-store.test.ts` | `src/engine/hermes/memory-write-store.test.ts` | hermes | Test of src/lib/hermes/memory-write-store.ts; follows its subject. |
| `src/lib/hermes/memory-write-store.ts` | `src/engine/hermes/memory-write-store.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/prompt-builder.ts` | `src/engine/hermes/prompt-builder.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/prompt-fixtures.test.ts` | `src/engine/agent-runtime/prompt-fixtures.test.ts` | agent-runtime | Test of src/lib/agent-runtime/hash.ts; follows its subject. |
| `src/lib/hermes/provider-fallback.test.ts` | `src/engine/hermes/provider-fallback.test.ts` | hermes | Test of src/lib/hermes/provider-fallback.ts; follows its subject. |
| `src/lib/hermes/provider-fallback.ts` | `src/engine/hermes/provider-fallback.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/provider-runtime.ts` | `src/engine/hermes/provider-runtime.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/scheduled-bundles.ts` | `src/engine/hermes/scheduled-bundles.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/session-search.test.ts` | `src/engine/hermes/session-search.test.ts` | hermes | Test of src/lib/hermes/session-search.ts; follows its subject. |
| `src/lib/hermes/session-search.ts` | `src/engine/hermes/session-search.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/skill-bundles.ts` | `src/engine/hermes/skill-bundles.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/skill-catalog.ts` | `src/engine/hermes/skill-catalog.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/toolsets.ts` | `src/engine/hermes/toolsets.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hermes/types.ts` | `src/engine/hermes/types.ts` | hermes | Hermes-style policy layer. |
| `src/lib/hook-engine.test.ts` | `src/engine/agent-runtime/hook-engine.test.ts` | agent-runtime | Test of src/lib/hook-engine.ts; follows its subject. |
| `src/lib/hook-engine.ts` | `src/engine/agent-runtime/hook-engine.ts` | agent-runtime | Agent lifecycle hook engine. |
| `src/lib/hybrid-agent/ai-router.ts` | `src/engine/hybrid-agent/ai-router.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/approvals.ts` | `src/engine/hybrid-agent/approvals.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/audit.ts` | `src/engine/hybrid-agent/audit.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/capability-catalog.test.ts` | `src/engine/hybrid-agent/capability-catalog.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/capability-catalog.ts; follows its subject. |
| `src/lib/hybrid-agent/capability-catalog.ts` | `src/engine/hybrid-agent/capability-catalog.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/context-engine.test.ts` | `src/engine/hybrid-agent/context-engine.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/context-engine.ts; follows its subject. |
| `src/lib/hybrid-agent/context-engine.ts` | `src/engine/hybrid-agent/context-engine.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/controller.ts` | `src/engine/hybrid-agent/controller.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/dispatcher-real-tools.integration.test.ts` | `src/engine/ai/dispatcher-real-tools.integration.test.ts` | ai | Test of src/lib/ai/task-tools.ts; follows its subject. |
| `src/lib/hybrid-agent/dispatcher.test.ts` | `src/engine/hybrid-agent/dispatcher.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/dispatcher.ts; follows its subject. |
| `src/lib/hybrid-agent/dispatcher.ts` | `src/engine/hybrid-agent/dispatcher.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/hybrid-core.test.ts` | `src/engine/ai/hybrid-core.test.ts` | ai | Test of src/lib/policy.ts; follows its subject. |
| `src/lib/hybrid-agent/index.ts` | `src/engine/hybrid-agent/index.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/intent-router.ts` | `src/engine/hybrid-agent/intent-router.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/meeting-actions.test.ts` | `src/engine/hybrid-agent/meeting-actions.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/meeting-actions.ts; follows its subject. |
| `src/lib/hybrid-agent/meeting-actions.ts` | `src/engine/hybrid-agent/meeting-actions.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/meeting-full-e2e.integration.test.ts` | `src/engine/ai/meeting-full-e2e.integration.test.ts` | ai | Test of src/lib/ai/agent-action-tools.ts; follows its subject. |
| `src/lib/hybrid-agent/planner.ts` | `src/engine/hybrid-agent/planner.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/recovery.ts` | `src/engine/hybrid-agent/recovery.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/risk-controller.ts` | `src/engine/hybrid-agent/risk-controller.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/state.ts` | `src/engine/hybrid-agent/state.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/tool-progress.test.ts` | `src/engine/hybrid-agent/tool-progress.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/tool-progress.ts; follows its subject. |
| `src/lib/hybrid-agent/tool-progress.ts` | `src/engine/hybrid-agent/tool-progress.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-api-call.test.ts` | `src/engine/hybrid-agent/turn-api-call.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/turn-api-call.ts; follows its subject. |
| `src/lib/hybrid-agent/turn-api-call.ts` | `src/engine/hybrid-agent/turn-api-call.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-constants.ts` | `src/engine/hybrid-agent/turn-constants.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-finalizer.test.ts` | `src/engine/hybrid-agent/turn-finalizer.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/turn-finalizer.ts; follows its subject. |
| `src/lib/hybrid-agent/turn-finalizer.ts` | `src/engine/hybrid-agent/turn-finalizer.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-iteration-prep.test.ts` | `src/engine/hybrid-agent/turn-iteration-prep.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/turn-iteration-prep.ts; follows its subject. |
| `src/lib/hybrid-agent/turn-iteration-prep.ts` | `src/engine/hybrid-agent/turn-iteration-prep.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-preflight-gate.test.ts` | `src/engine/hybrid-agent/turn-preflight-gate.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/turn-preflight-gate.ts; follows its subject. |
| `src/lib/hybrid-agent/turn-preflight-gate.ts` | `src/engine/hybrid-agent/turn-preflight-gate.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-request-assembly.test.ts` | `src/engine/hybrid-agent/turn-request-assembly.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/turn-request-assembly.ts; follows its subject. |
| `src/lib/hybrid-agent/turn-request-assembly.ts` | `src/engine/hybrid-agent/turn-request-assembly.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-response-check.test.ts` | `src/engine/hybrid-agent/turn-response-check.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/turn-response-check.ts; follows its subject. |
| `src/lib/hybrid-agent/turn-response-check.ts` | `src/engine/hybrid-agent/turn-response-check.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-tool-round.test.ts` | `src/engine/hybrid-agent/turn-tool-round.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/turn-tool-round.ts; follows its subject. |
| `src/lib/hybrid-agent/turn-tool-round.ts` | `src/engine/hybrid-agent/turn-tool-round.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/turn-tool-validation.test.ts` | `src/engine/hybrid-agent/turn-tool-validation.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/turn-tool-validation.ts; follows its subject. |
| `src/lib/hybrid-agent/turn-tool-validation.ts` | `src/engine/hybrid-agent/turn-tool-validation.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/types.ts` | `src/engine/hybrid-agent/types.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/hybrid-agent/verification.test.ts` | `src/engine/hybrid-agent/verification.test.ts` | hybrid-agent | Test of src/lib/hybrid-agent/verification.ts; follows its subject. |
| `src/lib/hybrid-agent/verification.ts` | `src/engine/hybrid-agent/verification.ts` | hybrid-agent | Agent turn loop. |
| `src/lib/mcp/client.ts` | `src/engine/mcp/client.ts` | mcp | MCP client/registry. |
| `src/lib/mcp/registry.ts` | `src/engine/mcp/registry.ts` | mcp | MCP client/registry. |
| `src/lib/mcp/settings.ts` | `src/engine/mcp/settings.ts` | mcp | MCP client/registry. |
| `src/lib/memory/prompt.test.ts` | `src/engine/memory/prompt.test.ts` | memory | Test of src/lib/memory/prompt.ts; follows its subject. |
| `src/lib/memory/prompt.ts` | `src/engine/memory/prompt.ts` | memory | Memory stores. |
| `src/lib/memory/store.test.ts` | `src/engine/memory/store.test.ts` | memory | Test of src/lib/memory/store.ts; follows its subject. |
| `src/lib/memory/store.ts` | `src/engine/memory/store.ts` | memory | Memory stores. |
| `src/lib/memory/tools.test.ts` | `src/engine/memory/tools.test.ts` | memory | Test of src/lib/memory/tools.ts; follows its subject. |
| `src/lib/memory/tools.ts` | `src/engine/memory/tools.ts` | memory | Memory stores. |
| `src/lib/monitoring/ai-brief.test.ts` | `src/engine/monitoring/ai-brief.test.ts` | monitoring | Test of src/lib/monitoring/ai-brief.ts; follows its subject. |
| `src/lib/monitoring/ai-brief.ts` | `src/engine/monitoring/ai-brief.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/battery.test.ts` | `src/engine/monitoring/battery.test.ts` | monitoring | Test of src/lib/monitoring/battery.ts; follows its subject. |
| `src/lib/monitoring/battery.ts` | `src/engine/monitoring/battery.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/brief-service.test.ts` | `src/engine/monitoring/brief-service.test.ts` | monitoring | Test of src/lib/monitoring/brief-service.ts; follows its subject. |
| `src/lib/monitoring/brief-service.ts` | `src/engine/monitoring/brief-service.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/brief.test.ts` | `src/engine/monitoring/brief.test.ts` | monitoring | Test of src/lib/monitoring/brief.ts; follows its subject. |
| `src/lib/monitoring/brief.ts` | `src/engine/monitoring/brief.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/delivery.test.ts` | `src/engine/monitoring/delivery.test.ts` | monitoring | Test of src/lib/monitoring/delivery.ts; follows its subject. |
| `src/lib/monitoring/delivery.ts` | `src/engine/monitoring/delivery.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/expects-reply.test.ts` | `src/engine/monitoring/expects-reply.test.ts` | monitoring | Test of src/lib/monitoring/expects-reply.ts; follows its subject. |
| `src/lib/monitoring/expects-reply.ts` | `src/engine/monitoring/expects-reply.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/external-sources.test.ts` | `src/engine/monitoring/external-sources.test.ts` | monitoring | Test of src/lib/monitoring/external-sources.ts; follows its subject. |
| `src/lib/monitoring/external-sources.ts` | `src/engine/monitoring/external-sources.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/log.test.ts` | `src/engine/monitoring/log.test.ts` | monitoring | Test of src/lib/monitoring/log.ts; follows its subject. |
| `src/lib/monitoring/log.ts` | `src/engine/monitoring/log.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/notifications.test.ts` | `src/engine/monitoring/notifications.test.ts` | monitoring | Test of src/lib/monitoring/notifications.ts; follows its subject. |
| `src/lib/monitoring/notifications.ts` | `src/engine/monitoring/notifications.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/pulse-data.test.ts` | `src/engine/monitoring/pulse-data.test.ts` | monitoring | Test of src/lib/monitoring/pulse-data.ts; follows its subject. |
| `src/lib/monitoring/pulse-data.ts` | `src/engine/monitoring/pulse-data.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/rules.test.ts` | `src/engine/monitoring/rules.test.ts` | monitoring | Test of src/lib/monitoring/rules.ts; follows its subject. |
| `src/lib/monitoring/rules.ts` | `src/engine/monitoring/rules.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/settings.test.ts` | `src/engine/monitoring/settings.test.ts` | monitoring | Test of src/lib/monitoring/settings.ts; follows its subject. |
| `src/lib/monitoring/settings.ts` | `src/engine/monitoring/settings.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/sources.test.ts` | `src/engine/monitoring/sources.test.ts` | monitoring | Test of src/lib/monitoring/sources.ts; follows its subject. |
| `src/lib/monitoring/sources.ts` | `src/engine/monitoring/sources.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/store.test.ts` | `src/engine/monitoring/store.test.ts` | monitoring | Test of src/lib/monitoring/store.ts; follows its subject. |
| `src/lib/monitoring/store.ts` | `src/engine/monitoring/store.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/types.ts` | `src/engine/monitoring/types.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/monitoring/worker.test.ts` | `src/engine/monitoring/worker.test.ts` | monitoring | Test of src/lib/monitoring/worker.ts; follows its subject. |
| `src/lib/monitoring/worker.ts` | `src/engine/monitoring/worker.ts` | monitoring | Monitoring engine (spec). |
| `src/lib/permissions/agent-safety.test.ts` | `src/engine/permissions/agent-safety.test.ts` | permissions | Test of src/lib/permissions/classifier.ts; follows its subject. |
| `src/lib/permissions/agents-owner.test.ts` | `src/engine/permissions/agents-owner.test.ts` | permissions | Test of src/lib/permissions/agents.ts; follows its subject. |
| `src/lib/permissions/agents.ts` | `src/engine/permissions/agents.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/android.ts` | `src/engine/permissions/android.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/catalog.ts` | `src/engine/permissions/catalog.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/classifier.test.ts` | `src/engine/permissions/classifier.test.ts` | permissions | Test of src/lib/permissions/classifier.ts; follows its subject. |
| `src/lib/permissions/classifier.ts` | `src/engine/permissions/classifier.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/command-policy.ts` | `src/engine/permissions/command-policy.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/computer-tool.ts` | `src/engine/permissions/computer-tool.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/devices.ts` | `src/engine/permissions/devices.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/execution-limit.test.ts` | `src/engine/permissions/execution-limit.test.ts` | permissions | Test of src/lib/permissions/execution-limit.ts; follows its subject. |
| `src/lib/permissions/execution-limit.ts` | `src/engine/permissions/execution-limit.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/execution-pipeline.test.ts` | `src/engine/permissions/execution-pipeline.test.ts` | permissions | Test of src/lib/permissions/execution-pipeline.ts; follows its subject. |
| `src/lib/permissions/execution-pipeline.ts` | `src/engine/permissions/execution-pipeline.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/executor-safety.test.ts` | `src/engine/permissions/executor-safety.test.ts` | permissions | Test of src/lib/permissions/classifier.ts; follows its subject. |
| `src/lib/permissions/executor.ts` | `src/engine/permissions/executor.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/index.ts` | `src/engine/permissions/index.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/manager.ts` | `src/engine/permissions/manager.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/redact.ts` | `src/engine/permissions/redact.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/store.ts` | `src/engine/permissions/store.ts` | permissions | Permission pipeline. |
| `src/lib/permissions/types.ts` | `src/engine/permissions/types.ts` | permissions | Permission pipeline. |
| `src/lib/plugin-runtime.tsx` | `src/engine/plugins/legacy-plugin-runtime.tsx` | plugins | Legacy compat registry (no UI); flagged because it is .tsx in lib. |
| `src/lib/plugin-store.ts` | `src/engine/plugins/plugin-store.ts` | plugins | Legacy plugin SQLite store used by the platform. |
| `src/lib/plugins/__tests__/approvals.test.ts` | `src/engine/plugins/approvals.test.ts` | plugins | Test of src/lib/plugins/approvals.ts; follows its subject. |
| `src/lib/plugins/__tests__/channel-post-sdk.test.ts` | `src/engine/plugins/channel-post-sdk.test.ts` | plugins | Test of src/lib/plugins/events.ts; follows its subject. |
| `src/lib/plugins/__tests__/channel-post-service.test.ts` | `src/engine/plugins/channel-post-service.test.ts` | plugins | Test of src/lib/plugins/channel-post-service.ts; follows its subject. |
| `src/lib/plugins/__tests__/events.test.ts` | `src/engine/plugins/events.test.ts` | plugins | Test of src/lib/plugins/events.ts; follows its subject. |
| `src/lib/plugins/__tests__/helpers.ts` | `src/engine/plugins/__tests__/helpers.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/__tests__/lifecycle.test.ts` | `src/engine/plugins/lifecycle.test.ts` | plugins | Test of src/lib/plugins/permissions.ts; follows its subject. |
| `src/lib/plugins/__tests__/manifest.test.ts` | `src/engine/plugins/manifest.test.ts` | plugins | Test of src/lib/plugins/manifest.ts; follows its subject. |
| `src/lib/plugins/__tests__/mcp.test.ts` | `src/engine/plugins/mcp.test.ts` | plugins | Test of src/lib/plugins/manifest.ts; follows its subject. |
| `src/lib/plugins/__tests__/native-browser.test.ts` | `src/engine/plugins/native/native-browser.test.ts` | plugins | Test of src/lib/plugins/native/index.ts; follows its subject. |
| `src/lib/plugins/__tests__/native-buddy.test.ts` | `src/engine/plugins/native/native-buddy.test.ts` | plugins | Test of src/lib/plugins/native/index.ts; follows its subject. |
| `src/lib/plugins/__tests__/native-code.test.ts` | `src/engine/plugins/native/native-code.test.ts` | plugins | Test of src/lib/plugins/native/index.ts; follows its subject. |
| `src/lib/plugins/__tests__/native-files.test.ts` | `src/engine/plugins/native/native-files.test.ts` | plugins | Test of src/lib/plugins/native/index.ts; follows its subject. |
| `src/lib/plugins/__tests__/native-harness.ts` | `src/engine/plugins/__tests__/native-harness.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/__tests__/native-mcp.test.ts` | `src/engine/plugins/native/native-mcp.test.ts` | plugins | Test of src/lib/plugins/native/index.ts; follows its subject. |
| `src/lib/plugins/__tests__/native-projects.test.ts` | `src/engine/plugins/native/native-projects.test.ts` | plugins | Test of src/lib/plugins/native/index.ts; follows its subject. |
| `src/lib/plugins/__tests__/native-sandbox.test.ts` | `src/engine/plugins/native/native-sandbox.test.ts` | plugins | Test of src/lib/plugins/native/index.ts; follows its subject. |
| `src/lib/plugins/__tests__/native-tasks.test.ts` | `src/engine/plugins/native/native-tasks.test.ts` | plugins | Test of src/lib/plugins/native/index.ts; follows its subject. |
| `src/lib/plugins/__tests__/native.test.ts` | `src/engine/plugins/native.test.ts` | plugins | Test of src/lib/plugins/builtins.ts; follows its subject. |
| `src/lib/plugins/__tests__/permissions.test.ts` | `src/engine/plugins/permissions.test.ts` | plugins | Test of src/lib/plugins/permissions.ts; follows its subject. |
| `src/lib/plugins/__tests__/registry.test.ts` | `src/engine/plugins/registry.test.ts` | plugins | Test of src/lib/plugins/registry.ts; follows its subject. |
| `src/lib/plugins/__tests__/semver.test.ts` | `src/engine/plugins/semver.test.ts` | plugins | Test of src/lib/plugins/semver.ts; follows its subject. |
| `src/lib/plugins/__tests__/storage.test.ts` | `src/engine/plugins/storage.test.ts` | plugins | Test of src/lib/plugins/storage.ts; follows its subject. |
| `src/lib/plugins/__tests__/tools.test.ts` | `src/engine/plugins/tools.test.ts` | plugins | Test of src/lib/plugins/tools.ts; follows its subject. |
| `src/lib/plugins/__tests__/trust.test.ts` | `src/engine/plugins/trust.test.ts` | plugins | Test of src/lib/plugins/events.ts; follows its subject. |
| `src/lib/plugins/approvals.ts` | `src/engine/plugins/approvals.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/async.ts` | `src/engine/plugins/async.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/builder-editor.ts` | `src/engine/plugins/builder-editor.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/builder-service.ts` | `src/engine/plugins/builder-service.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/builder-store.ts` | `src/engine/plugins/builder-store.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/builder.test.ts` | `src/engine/plugins/builder.test.ts` | plugins | Test of src/lib/plugins/builder.ts; follows its subject. |
| `src/lib/plugins/builder.ts` | `src/engine/plugins/builder.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/builtins.ts` | `src/engine/plugins/builtins.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/catalog.ts` | `src/engine/plugins/catalog.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/channel-post-notifications.ts` | `src/engine/plugins/channel-post-notifications.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/channel-post-service.ts` | `src/engine/plugins/channel-post-service.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/channel-posts.test.ts` | `src/engine/plugins/channel-posts.test.ts` | plugins | Test of src/lib/plugins/channel-posts.ts; follows its subject. |
| `src/lib/plugins/channel-posts.ts` | `src/engine/plugins/channel-posts.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/demand-runtime.ts` | `src/engine/plugins/demand-runtime.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/demand-tools.ts` | `src/engine/plugins/demand-tools.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/demand.test.ts` | `src/engine/plugins/demand.test.ts` | plugins | Test of src/lib/plugins/demand.ts; follows its subject. |
| `src/lib/plugins/demand.ts` | `src/engine/plugins/demand.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/events.ts` | `src/engine/plugins/events.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/json-schema.ts` | `src/engine/plugins/json-schema.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/manifest-seed.ts` | `src/engine/plugins/manifest-seed.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/manifest.ts` | `src/engine/plugins/manifest.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/mcp-bridge.ts` | `src/engine/plugins/mcp-bridge.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/mentions.test.ts` | `src/engine/plugins/mentions.test.ts` | plugins | Test of src/lib/plugins/mentions.ts; follows its subject. |
| `src/lib/plugins/mentions.ts` | `src/engine/plugins/mentions.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/agent.ts` | `src/engine/plugins/native/agent.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/browser.ts` | `src/engine/plugins/native/browser.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/buddy.ts` | `src/engine/plugins/native/buddy.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/code-education.ts` | `src/engine/plugins/native/code-education.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/code.ts` | `src/engine/plugins/native/code.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/files.ts` | `src/engine/plugins/native/files.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/helpers.ts` | `src/engine/plugins/native/helpers.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/index.ts` | `src/engine/plugins/native/index.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/mcp.ts` | `src/engine/plugins/native/mcp.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/memory.ts` | `src/engine/plugins/native/memory.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/projects.ts` | `src/engine/plugins/native/projects.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/sandbox.ts` | `src/engine/plugins/native/sandbox.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/native/tasks.ts` | `src/engine/plugins/native/tasks.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/permissions.ts` | `src/engine/plugins/permissions.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/persistence.ts` | `src/engine/plugins/persistence.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/platform.ts` | `src/engine/plugins/platform.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/registry.ts` | `src/engine/plugins/registry.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/sdk.ts` | `src/engine/plugins/sdk.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/semver.ts` | `src/engine/plugins/semver.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/status.ts` | `src/engine/plugins/status.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/storage.ts` | `src/engine/plugins/storage.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/tools.ts` | `src/engine/plugins/tools.ts` | plugins | Plugin runtime. |
| `src/lib/plugins/types.ts` | `src/engine/plugins/types.ts` | plugins | Plugin runtime. |
| `src/lib/policy.test.ts` | `src/engine/ai/policy.test.ts` | ai | Test of src/lib/policy.ts; follows its subject. |
| `src/lib/policy.ts` | `src/engine/ai/policy.ts` | ai | Tool policy engine (spec: ai/policy). |
| `src/lib/safety/activity.test.ts` | `src/engine/safety/activity.test.ts` | safety | Test of src/lib/safety/activity.ts; follows its subject. |
| `src/lib/safety/activity.ts` | `src/engine/safety/activity.ts` | safety | Safety/trash. |
| `src/lib/safety/store.ts` | `src/engine/safety/store.ts` | safety | Safety/trash. |
| `src/lib/safety/trash.test.ts` | `src/engine/safety/trash.test.ts` | safety | Test of src/lib/safety/trash.ts; follows its subject. |
| `src/lib/safety/trash.ts` | `src/engine/safety/trash.ts` | safety | Safety/trash. |
| `src/lib/safety/types.ts` | `src/engine/safety/types.ts` | safety | Safety/trash. |
| `src/lib/sandbox/__tests__/manager.test.ts` | `src/engine/sandbox/manager.test.ts` | sandbox | Test of src/lib/sandbox/manager.ts; follows its subject. |
| `src/lib/sandbox/adapters.test.ts` | `src/engine/sandbox/adapters.test.ts` | sandbox | Test of src/lib/sandbox/adapters.ts; follows its subject. |
| `src/lib/sandbox/adapters.ts` | `src/engine/sandbox/adapters.ts` | sandbox | Sandbox transport. |
| `src/lib/sandbox/manager.ts` | `src/engine/sandbox/manager.ts` | sandbox | Sandbox transport. |
| `src/lib/sandbox/mcp-fetch.ts` | `src/engine/sandbox/mcp-fetch.ts` | sandbox | Sandbox transport. |
| `src/lib/sandbox/native.android.ts` | `src/engine/sandbox/native.android.ts` | sandbox | Sandbox transport. |
| `src/lib/sandbox/native.ts` | `src/engine/sandbox/native.ts` | sandbox | Sandbox transport. |
| `src/lib/sandbox/types.ts` | `src/engine/sandbox/types.ts` | sandbox | Sandbox transport. |
| `src/lib/skills.ts` | `src/engine/skills/skills.ts` | skills | Skill lifecycle facade. |
| `src/lib/skills/executor.test.ts` | `src/engine/permissions/executor.test.ts` | permissions | Test of src/lib/permissions/executor.ts; follows its subject. |
| `src/lib/skills/executor.ts` | `src/engine/skills/executor.ts` | skills | Declarative skills. |
| `src/lib/skills/history.ts` | `src/engine/skills/history.ts` | skills | Declarative skills. |
| `src/lib/skills/lifecycle.test.ts` | `src/engine/skills/lifecycle.test.ts` | skills | Test of src/lib/skills.ts; follows its subject. |
| `src/lib/skills/manifest.test.ts` | `src/engine/skills/manifest.test.ts` | skills | Test of src/lib/skills/manifest.ts; follows its subject. |
| `src/lib/skills/manifest.ts` | `src/engine/skills/manifest.ts` | skills | Declarative skills. |
| `src/lib/skills/proposals.test.ts` | `src/engine/skills/proposals.test.ts` | skills | Test of src/lib/skills/proposals.ts; follows its subject. |
| `src/lib/skills/proposals.ts` | `src/engine/skills/proposals.ts` | skills | Declarative skills. |
| `src/lib/skills/propose-tool.ts` | `src/engine/skills/propose-tool.ts` | skills | Declarative skills. |
| `src/lib/subagents/delegate-tool.test.ts` | `src/engine/subagents/delegate-tool.test.ts` | subagents | Test of src/lib/subagents/delegate-tool.ts; follows its subject. |
| `src/lib/subagents/delegate-tool.ts` | `src/engine/subagents/delegate-tool.ts` | subagents | Subagent runtime. |
| `src/lib/subagents/grants.test.ts` | `src/engine/subagents/grants.test.ts` | subagents | Test of src/lib/subagents/grants.ts; follows its subject. |
| `src/lib/subagents/grants.ts` | `src/engine/subagents/grants.ts` | subagents | Subagent runtime. |
| `src/lib/subagents/runtime.test.ts` | `src/engine/subagents/runtime.test.ts` | subagents | Test of src/lib/subagents/runtime.ts; follows its subject. |
| `src/lib/subagents/runtime.ts` | `src/engine/subagents/runtime.ts` | subagents | Subagent runtime. |

## platform

| Old path | New path | Feature | Reason |
| --- | --- | --- | --- |
| `src/context/auth.tsx` | `src/platform/auth/context.tsx` | auth | React provider over the platform auth service. |
| `src/context/tablet-layout.rn.test.tsx` | `src/platform/layout/tablet-layout.rn.test.tsx` | layout | Test of src/context/tablet-layout.tsx; follows its subject. |
| `src/context/tablet-layout.tsx` | `src/platform/layout/tablet-layout-context.tsx` | layout | Wraps storage + responsive utilities. |
| `src/lib/announcements.ts` | `src/platform/observability/announcements.ts` | observability | Accessibility announcements. |
| `src/lib/auth.test.ts` | `src/platform/auth/auth.test.ts` | auth | Test of src/lib/auth.ts; follows its subject. |
| `src/lib/auth.ts` | `src/platform/auth/auth.ts` | auth | Local account/session service. |
| `src/lib/channels/digest-store.test.ts` | `src/platform/database/digest-store.test.ts` | database | Test of src/lib/db.ts; follows its subject. |
| `src/lib/connections/api.ts` | `src/platform/connections/api.ts` | connections | External service adapters. |
| `src/lib/connections/google.test.ts` | `src/platform/connections/google.test.ts` | connections | Test of src/lib/connections/google.ts; follows its subject. |
| `src/lib/connections/google.ts` | `src/platform/connections/google.ts` | connections | External service adapters. |
| `src/lib/connections/identity.ts` | `src/platform/connections/identity.ts` | connections | External service adapters. |
| `src/lib/connections/legacy-calendar-cleanup.test.ts` | `src/platform/connections/legacy-calendar-cleanup.test.ts` | connections | Test of src/lib/connections/legacy-calendar-cleanup.ts; follows its subject. |
| `src/lib/connections/legacy-calendar-cleanup.ts` | `src/platform/connections/legacy-calendar-cleanup.ts` | connections | External service adapters. |
| `src/lib/connections/shared.test.ts` | `src/platform/connections/shared.test.ts` | connections | Test of src/lib/connections/shared.ts; follows its subject. |
| `src/lib/connections/shared.ts` | `src/platform/connections/shared.ts` | connections | External service adapters. |
| `src/lib/connections/slack.test.ts` | `src/platform/connections/slack.test.ts` | connections | Test of src/lib/connections/slack.ts; follows its subject. |
| `src/lib/connections/slack.ts` | `src/platform/connections/slack.ts` | connections | External service adapters. |
| `src/lib/connections/tools.test.ts` | `src/platform/connections/tools.test.ts` | connections | Test of src/lib/connections/tools.ts; follows its subject. |
| `src/lib/connections/tools.ts` | `src/platform/connections/tools.ts` | connections | External service adapters. |
| `src/lib/connections/types.ts` | `src/platform/connections/types.ts` | connections | External service adapters. |
| `src/lib/db-transaction.guard.test.ts` | `src/platform/database/db-transaction.guard.test.ts` | database | Guards the transaction primitive. |
| `src/lib/db-transaction.test.ts` | `src/platform/database/db-transaction.test.ts` | database | Test of src/lib/db-transaction.ts; follows its subject. |
| `src/lib/db-transaction.ts` | `src/platform/database/db-transaction.ts` | database | Transaction primitive. |
| `src/lib/db.test.ts` | `src/platform/database/db.test.ts` | database | Test of src/lib/db.ts; follows its subject. |
| `src/lib/db.ts` | `src/platform/database/db.ts` | database | SQLite schema/migrations. |
| `src/lib/diagnostics.test.ts` | `src/platform/observability/diagnostics.test.ts` | observability | Test of diagnostics.ts. |
| `src/lib/diagnostics.ts` | `src/platform/observability/diagnostics.ts` | observability | Startup diagnostics. |
| `src/lib/early-startup-errors.ts` | `src/platform/observability/early-startup-errors.ts` | observability | Pre-native error capture. |
| `src/lib/haptics.ts` | `src/platform/haptics/haptics.ts` | haptics | OS haptics adapter. |
| `src/lib/local-files/paths.test.ts` | `src/platform/local-files/paths.test.ts` | local-files | Test of src/lib/local-files/paths.ts; follows its subject. |
| `src/lib/local-files/paths.ts` | `src/platform/local-files/paths.ts` | local-files | Filesystem adapter. |
| `src/lib/local-files/reports.ts` | `src/platform/local-files/reports.ts` | local-files | Filesystem adapter. |
| `src/lib/local-files/saf.test.ts` | `src/platform/local-files/saf.test.ts` | local-files | Test of src/lib/local-files/saf.ts; follows its subject. |
| `src/lib/local-files/saf.ts` | `src/platform/local-files/saf.ts` | local-files | Filesystem adapter. |
| `src/lib/local-files/service.test.ts` | `src/platform/local-files/service.test.ts` | local-files | Test of src/lib/local-files/service.ts; follows its subject. |
| `src/lib/local-files/service.ts` | `src/platform/local-files/service.ts` | local-files | Filesystem adapter. |
| `src/lib/local-files/types.ts` | `src/platform/local-files/types.ts` | local-files | Filesystem adapter. |
| `src/lib/notifications.ts` | `src/platform/notifications/notifications.ts` | notifications | OS notification adapter. |
| `src/lib/session-storage.ts` | `src/platform/storage/session-storage.ts` | storage | Secure token storage. |
| `src/lib/tablet-layout-storage.test.ts` | `src/platform/layout/tablet-layout-storage.test.ts` | layout | Test of src/lib/tablet-layout-storage.ts; follows its subject. |
| `src/lib/tablet-layout-storage.ts` | `src/platform/layout/tablet-layout-storage.ts` | layout | Layout preference storage. |
| `src/lib/telemetry.ts` | `src/platform/observability/telemetry.ts` | observability | Telemetry persistence. |
| `src/lib/voice-input.rn.test.tsx` | `src/platform/voice/voice-input.rn.test.tsx` | voice | Test of src/lib/voice-input.ts; follows its subject. |
| `src/lib/voice-input.ts` | `src/platform/voice/voice-input.ts` | voice | Speech recognition adapter. |

## shared

| Old path | New path | Feature | Reason |
| --- | --- | --- | --- |
| `src/components/AuthShell.tsx` | `src/shared/ui/AuthShell.tsx` | ui | Presentational auth shell. |
| `src/components/Brand.tsx` | `src/shared/ui/Brand.tsx` | ui | Generic UI. |
| `src/components/Button.tsx` | `src/shared/ui/Button.tsx` | ui | Generic UI. |
| `src/components/EmptyState.tsx` | `src/shared/ui/EmptyState.tsx` | ui | Generic UI. |
| `src/components/FatalErrorBoundary.tsx` | `src/shared/ui/FatalErrorBoundary.tsx` | ui | App-wide error boundary. |
| `src/components/FatalErrorScreen.tsx` | `src/shared/ui/FatalErrorScreen.tsx` | ui | App-wide error screen. |
| `src/components/FormError.rn.test.tsx` | `src/shared/ui/FormError.rn.test.tsx` | ui | Test of src/components/FormError.tsx; follows its subject. |
| `src/components/FormError.tsx` | `src/shared/ui/FormError.tsx` | ui | Generic UI. |
| `src/components/GlassBackdrop.tsx` | `src/shared/ui/GlassBackdrop.tsx` | ui | Generic UI. |
| `src/components/GlassView.tsx` | `src/shared/ui/GlassView.tsx` | ui | Generic UI. |
| `src/components/MarkdownText.rn.test.tsx` | `src/shared/ui/MarkdownText.rn.test.tsx` | ui | Test of src/components/MarkdownText.tsx; follows its subject. |
| `src/components/MarkdownText.tsx` | `src/shared/ui/MarkdownText.tsx` | ui | Generic UI. |
| `src/components/ScreenHeader.rn.test.tsx` | `src/shared/ui/ScreenHeader.rn.test.tsx` | ui | Test of src/components/ScreenHeader.tsx; follows its subject. |
| `src/components/ScreenHeader.tsx` | `src/shared/ui/ScreenHeader.tsx` | ui | Generic UI. |
| `src/components/SidebarButton.tsx` | `src/shared/ui/SidebarButton.tsx` | ui | Generic UI. |
| `src/components/Skeleton.tsx` | `src/shared/ui/Skeleton.tsx` | ui | Generic UI. |
| `src/components/StatusPill.tsx` | `src/shared/ui/StatusPill.tsx` | ui | Generic UI. |
| `src/components/TextField.tsx` | `src/shared/ui/TextField.tsx` | ui | Generic UI. |
| `src/context/paper.tsx` | `src/shared/ui/PaperThemeBridge.tsx` | ui | Bridges Paper to the shared theme. |
| `src/context/sidebar.tsx` | `src/shared/shell/sidebar-context.tsx` | shell | Pure shell UI state; no domain imports. |
| `src/context/theme.tsx` | `src/shared/theme/context.tsx` | theme | Theme provider over shared tokens. |
| `src/hooks/useBottomContentInset.ts` | `src/shared/hooks/useBottomContentInset.ts` | hooks | Generic layout hook. |
| `src/hooks/useMotion.ts` | `src/shared/hooks/useMotion.ts` | hooks | Generic animation primitives. |
| `src/hooks/useReducedMotion.ts` | `src/shared/hooks/useReducedMotion.ts` | hooks | Generic accessibility hook. |
| `src/hooks/useResponsiveLayout.ts` | `src/shared/hooks/useResponsiveLayout.ts` | hooks | Generic responsive hook. |
| `src/lib/app-version.ts` | `src/shared/constants/app-version.ts` | constants | Build-time constant from app.json. |
| `src/lib/dates.ts` | `src/shared/utils/dates.ts` | utils | Pure date helpers. |
| `src/lib/layout-animation.ts` | `src/shared/utils/layout-animation.ts` | utils | Layout animation helper. |
| `src/lib/responsive.test.ts` | `src/shared/utils/responsive.test.ts` | utils | Test of src/lib/responsive.ts; follows its subject. |
| `src/lib/responsive.ts` | `src/shared/utils/responsive.ts` | utils | Pure responsive helpers. |
| `src/lib/utf8.ts` | `src/shared/utils/utf8.ts` | utils | Pure UTF-8 helper. |
| `src/lib/validation.ts` | `src/shared/utils/validation.ts` | utils | Pure validation helpers. |
| `src/svg.d.ts` | `src/shared/types/svg.d.ts` | types | Ambient module declaration. |
| `src/theme.ts` | `src/shared/theme/theme.ts` | theme | Design tokens; imports nothing. |

## testing

| Old path | New path | Feature | Reason |
| --- | --- | --- | --- |
| `src/testing/artifact-db.ts` | `src/testing/artifact-db.ts` | — | Test infrastructure. |
| `src/testing/node-sqlite.ts` | `src/testing/node-sqlite.ts` | — | Test infrastructure. |
| `src/testing/vitest-setup.ts` | `src/testing/vitest-setup.ts` | — | Test infrastructure. |

## Existing layer violations (baseline for warn-only guardrails)

| Rule | Count | Examples |
| --- | ---: | --- |
| feature↛feature(deep) | 63 | `src/components/AgentChatView.tsx` → `src/components/channels/ChannelEditorSheet.tsx`<br>`src/components/AgentChatView.tsx` → `src/components/channels/useChannelPlugins.ts`<br>`src/components/AgentChatView.tsx` → `src/components/buddy/BuddyAvatar.tsx`<br>`src/components/AgentChatView.tsx` → `src/components/buddy/BuddyProfileCard.tsx`<br>`src/components/AgentChatView.tsx` → `src/components/buddy/DockedBuddyCompanion.tsx` |
| engine↛react | 22 | `src/components/ChatBubble.rn.test.tsx` → `react`<br>`src/components/permissions/CompanionPairingModal.tsx` → `react`<br>`src/components/permissions/CompanionPairingModal.tsx` → `react-native`<br>`src/components/permissions/PermissionDialog.tsx` → `react`<br>`src/components/permissions/PermissionDialog.tsx` → `react-native` |
| engine↛up | 79 | `src/components/ChatBubble.rn.test.tsx` → `src/lib/chat.ts`<br>`src/components/tasks/TaskWorkspaceScreen.rn.test.tsx` → `src/lib/task-workspace.ts`<br>`src/lib/agent-runtime/scheduler.ts` → `src/lib/chat.ts`<br>`src/lib/agent-runtime/scheduler.ts` → `src/lib/workflows.ts`<br>`src/lib/agent-runtime/task-manager.ts` → `src/lib/buddy/event-sources.ts` |
| shared↛other | 6 | `src/components/FatalErrorBoundary.tsx` → `src/lib/diagnostics.ts`<br>`src/components/FatalErrorScreen.tsx` → `src/lib/diagnostics.ts`<br>`src/components/MarkdownText.tsx` → `src/lib/announcements.ts`<br>`src/components/MarkdownText.tsx` → `src/lib/chat-markdown.ts`<br>`src/components/SidebarButton.tsx` → `src/context/tablet-layout.tsx` |

These are baselined: the Phase 1 boundary check starts in warn-only mode and fails only on new violations.

## Ambiguous files and decisions needed

- **Global providers.** The brief has no owner for app-wide React providers. Proposed: domain contexts go to their feature (`channels`, `plugins`, `buddy`, `onboarding`), shell contexts to `shared/shell`, storage-backed ones to `platform` (`auth`, `layout`). Alternative: an `app/providers/` exception.
- **`features/navigation`.** AppSidebar, BottomNavigation, NavigationFooter and TabletShell form a shell feature not listed in the brief. Alternative: `shared/shell`.
- **Permission dialogs.** `components/permissions/*` is UI but belongs to the engine permission surface. Proposed `engine/permissions/ui` (pragmatic) or a `features/permissions` slice (pure).
- **Plugin runtime.** `lib/plugins/*` is classified into `engine/plugins`; the brief lists plugins only as a feature. Alternative: `platform/plugins`.
- **Calendar and Buddy domain logic.** `lib/calendar*` and `lib/buddy/*` are feature state, not agent core; the brief lists both as features. Confirm.
- **Monitoring.** Classified into `engine/monitoring` per the brief even though its screens are user-facing.
- **`lib/plugin-runtime.tsx`.** Legacy, unreferenced compatibility registry; kept, not deleted.
- **`app/plugin/[pluginId].tsx` vs `app/plugins/[pluginId].tsx`.** Not redundant: the first is the running plugin home (with `?screen=`), the second is plugin management/settings. Keep both.
- **`app/harness.tsx`, `app/policy.tsx`.** Reachable only by deep link; kept as diagnostic routes.

## Phase 3 root cleanup (outside src/, not executed yet)

| Old path | New path | Note |
| --- | --- | --- |
| `orbit-buddy/` | `assets/buddy/` | Update kiko `assetSources.ts`, `scripts/generate-buddy-assets.py`, RigCharacterAvatar test path; verify Metro resolves SVGs. |
| `plugins/` (Expo config plugins) | `config-plugins/` | Update `app.json`, `app.config.js`, `tsconfig` exclude. |
| `plugins/example-plugin` | `examples/example-plugin` | Referenced by the plugin catalog in `src/lib/plugins/catalog.ts`. |
| `lockllm/` | `tools/lockllm/` | No code references found; move, do not delete. |
| `docs/file_00000000b0f0820ab6686c7042825ff3.png` | `docs/assets/<meaningful>.png` | Identify the image before renaming. |
| `packages/orbit/bhutu-*` | unchanged | Fix relative imports into `src/` after the engine move. |


## Existing import cycles (recomputed 2026-12-07)

Static imports only: **0** cycles.

Counting type-only imports and dynamic `import()` edges there are
**7** strongly-connected clusters:

    --- CYCLE (19) ---
    src/lib/plugins/catalog.ts
    src/lib/hybrid-agent/dispatcher.ts
    src/lib/hermes/toolsets.ts
    src/lib/hermes/index.ts
    src/lib/cordis-tools.ts
    src/lib/plugins/demand-runtime.ts
    src/lib/plugins/demand-tools.ts
    src/lib/subagents/runtime.ts
    src/lib/subagents/delegate-tool.ts
    src/lib/ai/tools.ts
    src/lib/hybrid-agent/controller.ts
    src/lib/agent-runtime/orchestrator.ts
    src/lib/ai/agent.ts
    src/lib/workflows.ts
    src/lib/project-scopes.ts
    src/lib/plugins/native/projects.ts
    src/lib/plugins/native/index.ts
    src/lib/plugins/builtins.ts
    src/lib/plugins/platform.ts
    
    --- CYCLE (7) ---
    src/lib/plugins/persistence.ts
    src/lib/plugins/storage.ts
    src/lib/plugins/channel-posts.ts
    src/lib/plugins/events.ts
    src/lib/plugins/sdk.ts
    src/lib/plugins/types.ts
    src/lib/plugins/permissions.ts
    
    --- CYCLE (5) ---
    src/lib/channels/store.ts
    src/lib/task-workspace.ts
    src/lib/channels/status.ts
    src/lib/agent-runtime/types.ts
    src/lib/chat-store.ts
    
    --- CYCLE (2) ---
    src/lib/safety/types.ts
    src/lib/permissions/types.ts
    
    --- CYCLE (2) ---
    src/lib/notifications.ts
    src/lib/tasks.ts
    
    --- CYCLE (2) ---
    src/lib/ai/ollama-resolve.ts
    src/lib/ai/ollama.ts
    
    --- CYCLE (2) ---
    src/lib/monitoring/external-sources.ts
    src/lib/monitoring/sources.ts

After the earlier extraction of `ai/ollama-url.ts`, the only remaining runtime
pair is `ollama.ts <-> ollama-resolve.ts`, where `ollama.ts` loads the resolver
lazily inside `ollamaChat()`. It is a lazy edge, not a module-initialization
cycle, and is listed for completeness.

## Phase 2a corrections (verified by resolved imports)

The classifier's first pass put these in `shared/`, but resolving their real imports
showed they depend on other layers, so they stay in place and move with their own layer:

| File | Correct destination | Why |
| --- | --- | --- |
| `src/components/FatalErrorBoundary.tsx` | `platform/observability/ui/` | imports `@/lib/diagnostics` |
| `src/components/FatalErrorScreen.tsx` | `platform/observability/ui/` | imports `@/lib/diagnostics` |
| `src/components/SidebarButton.tsx` | `features/navigation/ui/` | imports the tablet-layout context |
| `src/hooks/useBottomContentInset.ts` | `features/navigation/hooks/` | imports the navigation-footer context |
| `src/components/MarkdownText.tsx` | `features/chat/ui/` | imports `chat-markdown` and `announcements` |

`src/shared/` currently contains 29 files and imports nothing from other `src/` layers
(verified by dependency-cruiser: 0 `shared-imports-nothing` violations).

## Phase 2b corrections (verified by resolved imports)

Executed: 43 files into `src/platform/{database(m+ migrations),storage,auth,notifications? no,haptics,voice,observability(ui),connections,local-files,layout}`.
(`notifications` and `telemetry` were deferred, see below.)

| File | Decision | Why |
| --- | --- | --- |
| `src/lib/channels/digest-store.test.ts` | stays → `features/channels/state/` | Its subject is the channel digest store; the earlier map matched a setup import. |
| `src/lib/connections/tools.ts` (+ test) | reclassified `engine/ai/connections-tools.ts` | It registers agent tools, so it is engine code that may use platform adapters. Not moved yet. |
| `src/lib/channels/migration.ts` (+ test) | moved with the database (`platform/database/migrations/channel-migration.ts`) | Only `db.ts` imports it; it is a data migration. |
| `src/lib/notifications.ts` | deferred | Type-only imports of `CalendarEvent`/`Task` (features). Needs inversion or type relocation, not a move. |
| `src/lib/telemetry.ts` | deferred | Type-only import of `PolicyDecision` (engine). Same. |

Open item: `platform/database/migrations/channel-migration.ts` imports the channel name helpers from
`src/lib/channels/types.ts`. When channels moves to `features/`, that becomes a
`platform -> features` edge. Proposed resolution in a later step: inject the
migration from the feature at database init (dependency inversion), or move the
pure name helpers to `shared/utils/channel-names.ts` with re-exports from
`channels/types.ts`.

## Phase 2c notes (engine executed in two chunks)

- Chunk A (199 files): agent-runtime, hybrid-agent, agent-actions, subagents, harness,
  hermes, skills, permissions, safety, memory, mcp, sandbox, monitoring and the flat
  engine modules (`events`, `hook-engine`, `agent-settings`, `policy`, `cordis-tools`).
- Chunk B (113 files): `ai/` and `plugins/` plus the flat `plugin-store`, and
  `connections/tools.ts` reclassified as `engine/ai/connections-tools.ts`.
- Deferred on purpose: `components/permissions/*` (React UI cannot live in engine;
  proposed `features/permissions/`), `ChatBubble.rn.test.tsx` and
  `TaskWorkspaceScreen.rn.test.tsx` (their subjects are feature components).
- Two tests were restored beside their subjects after the subject heuristic followed a
  setup import: `engine/hermes/hermes.test.ts`, `engine/hybrid-agent/hybrid-core.test.ts`.
- Baseline after Phase 2c: 42 known dependency-cruiser violations, all pre-existing
  debt relocated (cycles re-keyed by path and `engine -> react-native` imports listed
  in guardrail-baseline.md). No behavioral regression: every suite passes.

## Phase 2d progress

Done (each with the full verification loop green):

- `features/make/` (3 files): `ui/MakeStarters.tsx`, `state/templates.ts` (+ test), `index.ts`
  exporting `MakeStarters`. The `/make` route already was a thin 18-line wrapper.
- `features/agents/` (2 files): `ui/AgentChannelsSection.tsx` (+ rn test), `index.ts`.
  The agent routes are not thin yet (337/112/526 lines) and are tracked for the
  route-slimming pass.

Contract to watch: `features/agents/ui/AgentChannelsSection.tsx` uses
`useChannels` and `useChannelDigests`. When `channels` becomes a feature, its
`index.ts` must export both and this import must switch to `@/features/channels`.

Remaining slices: artifacts, buddy, calendar, channels, chat, navigation,
onboarding, plugins, settings, tasks, workflows, permissions.

### Phase 2d: workflows correction

`workflows.ts` was first moved to `features/workflows/state/`, but the boundary lint
immediately exposed two engine modules (`agent-runtime/scheduler.ts`,
`plugins/native/projects.ts`) importing `WorkflowStore`/`runWorkflow`. Workflow runs
are engine domain logic, so the file moved to `engine/agent-runtime/workflows.ts`
and the empty feature slice was removed. The `/workflows` route stays UI in `app/`.
Lesson applied: classify by actual imports, not by the feature's name.

### Phase 2d: calendar correction

`calendar`, `calendar-ics`, `calendar-ics-intent` and `calendar-reminders` were planned
as `features/calendar/state/`, but `engine/ai/calendar-tools.ts` imports the domain
(`@/lib/calendar`, `@/lib/calendar-reminders`). Engine may not depend on a feature, so
they moved to `engine/calendar/` (+ tests). The calendar UI route stays in `app/`
until the route-slimming pass.

Pattern confirmed across workflows and calendar: a domain module consumed by engine
tools is engine, even when a feature of the same name exists. Feature slices hold
UI, hooks and view state.

### Phase 2d: artifacts

`src/lib/artifacts/*` moved to `engine/artifacts/` (engine tools, the turn finalizer and
task types consume it). `ArtifactsBrowser.tsx` moved to `features/artifacts/ui/` with an
`index.ts`; the `/artifacts` and `/make` routes import it through the slice API.
`engine/artifacts/export.ts` keeps a dynamic `react-native` Share import, recorded in the
guardrail baseline as platform-adapter debt.

### Phase 2d: onboarding + chat seed

- `components/onboarding/*`, `context/onboarding.tsx`, `lib/onboarding.ts` moved to
  `features/onboarding/` with an `index.ts` exporting only `OnboardingFlow`,
  `OnboardingProvider` and `useOnboarding`. The welcome route and the root layout
  import through it.
- `lib/welcome.ts` (+ test) was grouped under onboarding by name, but it imports chat
  types and is used by the chat view and channel route. It was moved to
  `features/chat/state/welcome.ts` and exported from a new `features/chat/index.ts`.
  Without this split, importing the onboarding barrel pulled the whole onboarding UI
  graph (and lucide's ESM build) into the chat screen.

Pattern refined: a feature's `index.ts` must not re-export heavy UI that unrelated
consumers only need a helper from; split the slice or move the helper to its real owner.

### Phase 2d batch: permissions, plugins, tasks, channels

- `permissions`: 3 dialogs -> `features/permissions/ui/`; index exposes PermissionHost and
  CompanionPairingModal (PermissionDialog is internal).
- `plugins`: UI + provider + pinned list -> `features/plugins/`; the runtime stays in
  `engine/plugins`. `AddChannelButton` moved on to `features/channels` (it is channel UI and
  created a plugins<->channels cycle). `pinned-plugins.ts` moved to `platform/database`
  because only `db.ts` uses it.
- `tasks`: `tasks.ts` + `task-workspace.ts` -> `engine/tasks/` (engine tools consume them);
  task components -> `features/tasks/ui/`.
- `channels`: domain/store/tools -> `engine/channels/`; UI and provider -> `features/channels/`.
- Known edge kept in the baseline: `platform/database/migrations/channel-migration.ts ->
  engine/channels/types.ts`. Proper fix is injecting the migration from the channels module.
- Jest config now maps `lucide-react-native` to its CJS build and transforms
  `standard-navigation` (both ESM-only under the RN resolver); `expo-speech-recognition`
  is mocked in `jest.setup.ts` because the barrel graph can reach voice input.

## Phase 3 executed (root cleanup)

| Old | New | References updated |
| --- | --- | --- |
| `orbit-buddy/` | `assets/buddy/` | 16 species asset modules, kiko `assetSources.ts`, `assets.test.ts`, `RigCharacterAvatar.rn.test.tsx`, `scripts/generate-buddy-assets.py`, buddy README, roster comment. The `orbit-buddy-<species>.png` share filename is user-visible and intentionally unchanged. |
| `plugins/with*.js`, `plugins/__tests__` | `config-plugins/` | `app.json`, `app.config.js`, `tsconfig.json`, `vitest.config.mts` |
| `plugins/example-plugin` | `examples/example-plugin` | `engine/plugins/catalog.ts`, README, HARNESS/PLUGIN_*/OPERATIONS docs |
| `lockllm/` | `tools/lockllm/` | none found |
| `docs/file_...png` | `docs/assets/qr-code.png` | none; identified as a QR code |
| `packages/orbit/bhutu-app` comment | engine path | comment only |

Verification after the cleanup: tsc PASS, lint PASS (4 documented boundary warnings), arch:check PASS (0 new, 34 known), Vitest 187/1339 PASS, Jest 39/262 PASS, Android export PASS (Metro resolves the relocated SVGs).
