import Ionicons from '@expo/vector-icons/Ionicons';
import { usePathname, type Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useChannels } from '@/features/channels/state/context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import type { Channel, Scope } from '@/engine/channels/index';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

import { ChannelActionsSheet } from '@/features/channels/ui/ChannelActionsSheet';
import { ChannelEditorSheet } from '@/features/channels/ui/ChannelEditorSheet';
import { ChannelGlyph } from '@/features/channels/ui/ChannelGlyph';
import { ChannelPluginSheet } from '@/features/channels/ui/ChannelPluginSheet';
import { channelBindingFor, type ChannelBinding } from '@/features/channels/ui/channelBinding';
import { useChannelPlugins } from '@/features/channels/ui/useChannelPlugins';
import { useChannelDigests } from '@/features/channels/ui/useChannelDigests';

type ChannelsSectionProps = {
  collapsed?: boolean;
  onNavigate: (href: Href) => void;
  /** Current app scope, used only to mark the selected row. */
  scope?: Scope | null;
  /** Selecting a set or channel narrows the app scope. */
  onSelectScope?: (scope: Scope) => void;
};

/** Row stride used to turn a vertical drag into a stable index change. */
export const CHANNEL_ROW_STRIDE = 64;

function channelHref(channelId: string): Href {
  return `/channels/${encodeURIComponent(channelId)}` as Href;
}

/** Internal channels stay out of the tree until a Developer mode exists. */
const SYSTEM_CHANNEL_NAMES = new Set(['orbit monitor']);

function isSystemChannel(channel: Channel): boolean {
  return SYSTEM_CHANNEL_NAMES.has(channel.name.trim().toLowerCase());
}

function channelLabel(
  channel: Channel,
  binding: ChannelBinding | null = null
): string {
  const details = [
    binding ? `connected to ${binding.name}` : null,
    channel.unread ? 'unread' : null,
    channel.muted ? 'muted' : null,
  ].filter(Boolean);

  return `Channel ${channel.name}${details.length > 0 ? `, ${details.join(', ')}` : ''}`;
}

function EverythingRow({
  active,
  collapsed,
  onPress,
}: {
  active: boolean;
  collapsed: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Everything"
      accessibilityHint="Shows every channel"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        collapsed ? styles.railRow : styles.mainRow,
        active && (collapsed ? styles.railRowActive : styles.mainRowActive),
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name="layers-outline"
        size={collapsed ? 20 : 18}
        color={active ? colors.accent : colors.textMuted}
      />
      {!collapsed ? (
        <View style={styles.rowText}>
          <AppText style={[styles.rowLabel, active && styles.rowLabelActive]}>
            Everything
          </AppText>
          <AppText style={[styles.rowPurpose, active && styles.rowPurposeActive]}>
            All chat context across every channel
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

type ChannelRowProps = {
  channel: Channel;
  binding: ChannelBinding | null;
  digestSummary?: string | null;
  icon?: keyof typeof Ionicons.glyphMap | null;
  index: number;
  count: number;
  active: boolean;
  collapsed: boolean;
  editing: boolean;
  tree?: boolean;
  onNavigate: (href: Href) => void;
  onOpenActions: (channel: Channel) => void;
  onStartEditing: () => void;
  onReorder: (channelId: string, targetIndex: number) => void;
};

function ChannelRow({
  channel,
  binding,
  digestSummary = null,
  icon,
  index,
  count,
  active,
  collapsed,
  editing,
  tree = false,
  onNavigate,
  onOpenActions,
  onStartEditing,
  onReorder,
}: ChannelRowProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const [dragging, setDragging] = useState(false);
  const [dragY] = useState(() => new Animated.Value(0));

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderGrant: () => {
          setDragging(true);
        },
        onPanResponderMove: (_event, gesture) => {
          const min = -index * CHANNEL_ROW_STRIDE;
          const max = Math.max(0, count - 1 - index) * CHANNEL_ROW_STRIDE;
          dragY.setValue(Math.max(min, Math.min(max, gesture.dy)));
        },
        onPanResponderRelease: (_event, gesture) => {
          setDragging(false);
          dragY.setValue(0);

          const offset = Math.round(gesture.dy / CHANNEL_ROW_STRIDE);

          if (offset !== 0) {
            onReorder(channel.id, index + offset);
          }
        },
        onPanResponderTerminate: () => {
          setDragging(false);
          dragY.setValue(0);
        },
      }),
    [channel.id, count, dragY, index, onReorder]
  );

  if (collapsed) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={channelLabel(channel, binding)}
        accessibilityState={{ selected: active }}
        onPress={() => onNavigate(channelHref(channel.id))}
        onLongPress={() => onOpenActions(channel)}
        style={({ pressed }) => [
          styles.railRow,
          active && styles.railRowActive,
          pressed && styles.pressed,
        ]}
      >
        <ChannelGlyph
          icon={icon}
          size={20}
          color={active ? colors.accent : colors.textMuted}
        />
        {channel.unread && !channel.muted ? (
          <View accessibilityElementsHidden style={styles.railUnread} />
        ) : null}
      </Pressable>
    );
  }

  return (
    <Animated.View
      style={[
        styles.row,
        dragging && styles.rowDragging,
        { transform: [{ translateY: dragY }] },
      ]}
    >
      <View style={[styles.rowSurface, active && styles.rowSurfaceActive]}>
        {tree && !collapsed ? <View style={styles.treeConnector} /> : null}
        {editing ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Drag ${channel.name} to reorder`}
            accessibilityHint="Use the channel menu to move it without dragging."
            hitSlop={4}
            {...pan.panHandlers}
            style={({ pressed }) => [styles.dragHandle, pressed && styles.pressed]}
          >
            <Ionicons
              name="reorder-two-outline"
              size={16}
              color={active ? colors.accent : colors.textFaint}
            />
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={channelLabel(channel, binding)}
          accessibilityState={{ selected: active }}
          onPress={() => onNavigate(channelHref(channel.id))}
          onLongPress={onStartEditing}
          style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
        >
          <ChannelGlyph
            icon={icon}
            color={active ? colors.accent : colors.textMuted}
          />
          <View style={styles.rowText}>
            <AppText
              numberOfLines={1}
              style={[styles.rowLabel, active && styles.rowLabelActive]}
            >
              {channel.name}
            </AppText>
            {digestSummary && digestSummary !== 'Nothing pending' ? (
              <AppText
                numberOfLines={1}
                style={[styles.rowPurpose, active && styles.rowPurposeActive]}
              >
                {digestSummary}
              </AppText>
            ) : channel.purpose ? (
              <AppText
                numberOfLines={1}
                style={[styles.rowPurpose, active && styles.rowPurposeActive]}
              >
                {channel.purpose}
              </AppText>
            ) : null}
          </View>
          {channel.muted ? (
            <Ionicons
              name="notifications-off-outline"
              size={14}
              color={active ? colors.accent : colors.textFaint}
            />
          ) : null}
          {channel.unread && !channel.muted ? (
            <View accessibilityElementsHidden style={styles.unreadDot} />
          ) : null}
        </Pressable>

        {editing ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Channel options for ${channel.name}`}
            hitSlop={4}
            onPress={() => onOpenActions(channel)}
            style={({ pressed }) => [styles.rowMore, pressed && styles.pressed]}
          >
            <Ionicons
              name="ellipsis-vertical"
              size={16}
              color={active ? colors.accent : colors.textFaint}
            />
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

/**
 * Flat, Slack-style channel list for the sidebar. Channels are local
 * conversations with an optional plugin label; plugin tools are never scoped
 * by this list.
 */
export function ChannelsSection({
  collapsed = false,
  onNavigate,
  scope = null,
  onSelectScope,
}: ChannelsSectionProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const pathname = usePathname();
  const {
    channels,
    sets = [],
    ready,
    error,
    createChannel,
    updateChannel,
    setChannelMuted,
    setChannelPlugin,
    archiveChannel,
    moveChannel,
  } = useChannels();
  const plugins = useChannelPlugins();
  const [editor, setEditor] = useState<
    | {
        mode: 'create';
        initialName: string;
        initialPluginId: string | null;
      }
    | { mode: 'edit'; channel: Channel }
    | null
  >(null);
  const [actionsChannelId, setActionsChannelId] = useState<string | null>(null);
  const [pluginChannelId, setPluginChannelId] = useState<string | null>(null);
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);

  const pluginsById = useMemo(
    () => new Map(plugins.map((plugin) => [plugin.id, plugin])),
    [plugins]
  );
  const visibleChannels = useMemo(
    () => channels.filter((channel) => !isSystemChannel(channel)),
    [channels]
  );
  const activeChannelId = pathname.startsWith('/channels/')
    ? decodeURIComponent(pathname.slice('/channels/'.length).split('/')[0])
    : null;
  const digests = useChannelDigests(collapsed ? [] : visibleChannels);
  const actionsChannel =
    channels.find((channel) => channel.id === actionsChannelId) ?? null;
  const pluginChannel =
    channels.find((channel) => channel.id === pluginChannelId) ?? null;
  const actionsIndex = actionsChannel
    ? channels.findIndex((channel) => channel.id === actionsChannel.id)
    : -1;
  const channelIndex = useMemo(
    () => new Map(channels.map((channel, index) => [channel.id, index])),
    [channels]
  );
  // Sets are no longer UI. Flatten them in today's visual order: set order
  // first, each set's channels in channel order, then ungrouped channels.
  const orderedChannels = useMemo(() => {
    const bySet = new Map<string, Channel[]>();
    const ungrouped: Channel[] = [];

    for (const set of sets) {
      bySet.set(set.id, []);
    }

    for (const channel of visibleChannels) {
      const members = channel.setId ? bySet.get(channel.setId) : undefined;

      if (members) {
        members.push(channel);
      } else {
        ungrouped.push(channel);
      }
    }

    return [...sets.flatMap((set) => bySet.get(set.id) ?? []), ...ungrouped];
  }, [sets, visibleChannels]);

  const report = useCallback((action: string, actionError: unknown) => {
    Alert.alert(
      `${action} failed`,
      actionError instanceof Error ? actionError.message : 'Please try again.'
    );
  }, []);

  const reorder = useCallback(
    (channelId: string, targetIndex: number) => {
      void moveChannel(channelId, targetIndex).catch((moveError) =>
        report('Reorder', moveError)
      );
    },
    [moveChannel, report]
  );

  const openActions = useCallback((channel: Channel) => {
    setActionsChannelId(channel.id);
  }, []);

  function openCreate() {
    setEditor({
      mode: 'create',
      initialName: '',
      initialPluginId: null,
    });
  }

  function confirmArchive(channel: Channel) {
    setActionsChannelId(null);
    Alert.alert(
      `Archive #${channel.name}?`,
      'The conversation stays in All chats. This only hides the channel.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: () => {
            void archiveChannel(channel.id)
              .then(() => {
                if (pathname.startsWith(`/channels/${encodeURIComponent(channel.id)}`)) {
                  onNavigate('/chat' as Href);
                }
              })
              .catch((archiveError) => report('Archive', archiveError));
          },
        },
      ]
    );
  }

  function selectScope(next: Scope) {
    onSelectScope?.(next);
  }

  function renderChannel(channel: Channel) {
    const plugin = channel.pluginId ? pluginsById.get(channel.pluginId) : undefined;
    const active = activeChannelId === channel.id;

    return (
      <ChannelRow
        key={channel.id}
        channel={channel}
        binding={channelBindingFor(channel, plugins)}
        digestSummary={digests[channel.id] ?? null}
        icon={channel.icon ?? plugin?.icon ?? null}
        index={channelIndex.get(channel.id) ?? 0}
        count={channels.length}
        active={active}
        collapsed={collapsed}
        editing={editingChannelId === channel.id}
        tree
        onNavigate={(href) => {
          selectScope({ kind: 'channel', channelId: channel.id });
          onNavigate(href);
        }}
        onOpenActions={openActions}
        onStartEditing={() => setEditingChannelId(channel.id)}
        onReorder={reorder}
      />
    );
  }

  return (
    <View style={styles.sectionBlock}>
      <EverythingRow
        active={scope?.kind === 'everything' && activeChannelId === null}
        collapsed={collapsed}
        onPress={() => selectScope({ kind: 'everything' })}
      />

      {!collapsed && editingChannelId ? (
        <View style={styles.editingRow}>
          <AppText style={styles.sectionLabel}>Reorder channels</AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Finish editing channels"
            hitSlop={8}
            onPress={() => setEditingChannelId(null)}
          >
            <AppText style={styles.editingDone}>Done</AppText>
          </Pressable>
        </View>
      ) : null}

      {!ready && channels.length === 0 ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={colors.textFaint} />
          {!collapsed ? <AppText style={styles.loadingText}>Loading channels…</AppText> : null}
        </View>
      ) : null}

      {error && !collapsed ? (
        <AppText accessibilityRole="alert" style={styles.errorText}>
          {error}
        </AppText>
      ) : null}

      {orderedChannels.map(renderChannel)}

      {ready && visibleChannels.length === 0 && !collapsed ? (
        <AppText style={styles.emptyText}>No channels yet. Start one below.</AppText>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New channel"
        accessibilityHint="Creates a channel"
        onPress={openCreate}
        style={({ pressed }) => [
          collapsed ? styles.railAction : styles.newAction,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons name="add-circle-outline" size={17} color={colors.accent} />
        {!collapsed ? <AppText style={styles.newActionLabel}>New channel</AppText> : null}
      </Pressable>

      {editor ? (
        <ChannelEditorSheet
          key={
            editor.mode === 'edit'
              ? `edit:${editor.channel.id}`
              : `create:${editor.initialName}:${editor.initialPluginId ?? ''}`
          }
          visible
          mode={editor.mode}
          channel={editor.mode === 'edit' ? editor.channel : null}
          initialName={
            editor.mode === 'create' ? editor.initialName : editor.channel.name
          }
          initialPluginId={
            editor.mode === 'create' ? editor.initialPluginId : null
          }
          onClose={() => setEditor(null)}
          onSubmit={async ({
            name,
            icon,
            purpose,
            pluginId,
            ownerAgentId,
            onlyBoundPluginTools,
          }) => {
            if (editor.mode === 'edit') {
              await updateChannel(editor.channel.id, {
                name,
                icon,
                purpose,
                pluginId,
                ownerAgentId,
                onlyBoundPluginTools,
              });
              return;
            }

            const created = await createChannel({
              name,
              icon,
              purpose,
              pluginId,
              ownerAgentId,
              onlyBoundPluginTools,
            });

            onNavigate(channelHref(created.id));
          }}
        />
      ) : null}

      <ChannelActionsSheet
        channel={actionsChannel}
        pluginName={
          actionsChannel?.pluginId
            ? pluginsById.get(actionsChannel.pluginId)?.name ?? actionsChannel.pluginId
            : null
        }
        pluginIcon={
          actionsChannel?.pluginId
            ? pluginsById.get(actionsChannel.pluginId)?.icon ?? null
            : null
        }
        canMoveUp={actionsIndex > 0}
        canMoveDown={actionsIndex >= 0 && actionsIndex < channels.length - 1}
        onClose={() => {
          setActionsChannelId(null);
          setEditingChannelId(null);
        }}
        onEdit={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsChannelId(null);
          setEditor({ mode: 'edit', channel });
        }}
        onToggleMute={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsChannelId(null);
          void setChannelMuted(channel.id, !channel.muted).catch((muteError) =>
            report(channel.muted ? 'Unmute' : 'Mute', muteError)
          );
        }}
        onChangePlugin={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsChannelId(null);
          setPluginChannelId(channel.id);
        }}
        onMoveUp={() => {
          if (!actionsChannel || actionsIndex <= 0) return;
          const channel = actionsChannel;
          setActionsChannelId(null);
          reorder(channel.id, actionsIndex - 1);
        }}
        onMoveDown={() => {
          if (!actionsChannel || actionsIndex < 0) return;
          const channel = actionsChannel;
          setActionsChannelId(null);
          reorder(channel.id, actionsIndex + 1);
        }}
        onArchive={() => {
          if (!actionsChannel) return;
          confirmArchive(actionsChannel);
        }}
      />

      {pluginChannel ? (
        <ChannelPluginSheet
          key={pluginChannel.id}
          visible
          channelName={pluginChannel.name}
          currentPluginId={pluginChannel.pluginId}
          onClose={() => setPluginChannelId(null)}
          onSelect={async (pluginId) => {
            await setChannelPlugin(pluginChannel.id, pluginId);
          }}
        />
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    sectionBlock: {
      gap: 2,
    },
    sectionHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm + 2,
      marginBottom: spacing.xs,
    },
    headingMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: 44,
    },
    editingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.xs,
      minHeight: 44,
      paddingHorizontal: spacing.sm + 2,
    },
    editingDone: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '700',
    },
    sectionLabel: {
      flex: 1,
      color: colors.textMuted,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    sectionCount: {
      color: colors.textFaint,
      ...typography.caption,
    },
    mainRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'transparent',
    },
    mainRowActive: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    setBlock: {
      gap: 2,
    },
    setRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    setRowRail: {
      justifyContent: 'center',
    },
    setMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'transparent',
    },
    setChevron: {
      width: layout.iconButton,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    setChildren: {
      paddingLeft: spacing.md,
    },
    groupLabel: {
      color: colors.textFaint,
      ...typography.caption,
      fontWeight: '600',
      paddingHorizontal: spacing.sm + 2,
      marginTop: spacing.xs,
    },
    mainDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginHorizontal: spacing.sm + 2,
      marginVertical: spacing.xs,
    },
    railDivider: {
      width: 24,
      height: StyleSheet.hairlineWidth,
      alignSelf: 'center',
      backgroundColor: colors.border,
      marginVertical: spacing.xs,
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: layout.touchTarget - 8,
      paddingHorizontal: spacing.sm + 2,
    },
    loadingText: {
      color: colors.textFaint,
      ...typography.caption,
    },
    errorText: {
      color: colors.danger,
      ...typography.caption,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs,
    },
    row: {
      minHeight: CHANNEL_ROW_STRIDE,
      zIndex: 1,
    },
    rowDragging: {
      zIndex: 3,
    },
    rowSurface: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 64,
      marginVertical: 2,
      paddingLeft: 2,
      paddingRight: spacing.xs,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'transparent',
    },
    rowSurfaceActive: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    treeConnector: {
      width: 10,
      height: 16,
      marginLeft: 2,
      borderLeftWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.border,
      borderBottomLeftRadius: 4,
    },
    dragHandle: {
      width: 26,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 64,
      paddingHorizontal: spacing.xs,
      borderRadius: radius.sm,
    },
    rowText: {
      flex: 1,
      minWidth: 0,
      gap: 1,
    },
    rowMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minWidth: 0,
    },
    rowLabel: {
      color: colors.textMuted,
      ...typography.body,
    },
    rowLabelActive: {
      color: colors.accent,
      fontWeight: '600',
    },
    rowPurpose: {
      flexShrink: 1,
      color: colors.textFaint,
      ...typography.caption,
    },
    rowPurposeActive: {
      color: colors.accent,
      opacity: 0.8,
    },
    rowMore: {
      width: layout.iconButton - 6,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unreadDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.accent,
    },
    railRow: {
      width: layout.touchTarget + 8,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
    },
    railRowActive: {
      backgroundColor: colors.accentSoft,
    },
    railUnread: {
      position: 'absolute',
      top: 9,
      right: 11,
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: colors.accent,
    },
    emptyText: {
      color: colors.textFaint,
      ...typography.caption,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs,
    },
    newAction: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: layout.touchTarget - 4,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
    },
    newActionLabel: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    railAction: {
      width: layout.touchTarget + 8,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
    },
    pressed: {
      opacity: 0.72,
    },
  });
