import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { memo, useEffect, useState } from 'react';
import { Alert, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { AgentActionCard } from '@/features/chat/ui/actions/AgentActionCard';
import { pluginIcon } from '@/features/channels';
import { TurnWorkSummary } from '@/features/chat/ui/TurnWorkSummary';
import { useSession } from '@/platform/auth/context';
import { usePluginSummary } from '@/features/plugins';
import { parseAgentActionRef } from '@/engine/agent-actions/service';
import { ArtifactStore } from '@/engine/artifacts/store';
import { artifactTypeLabel, type ArtifactRef, type ArtifactType } from '@/engine/artifacts/types';
import type { AgentTask } from '@/engine/agent-runtime/types';
import type { ChatAttachment, ChatMessage } from '@/engine/chat/chat';
import { hasChatMarkdown } from '@/engine/chat/chat-markdown';
import { layout, radius, spacing } from '@/shared/theme/theme';

import { MarkdownText } from '@/features/chat/ui/MarkdownText';
import { presentationFor } from '@/features/chat/ui/messagePresentation';
import type { RunPosition } from '@/features/chat/ui/messageGrouping';
import { formatExactTime } from '@/features/chat/ui/messageTime';

import {
  ReportPreviewCard,
  ResearchSummaryCard,
  TaskResultCard,
} from '@/features/tasks';

const TYPE_ICONS: Record<ArtifactType, keyof typeof Ionicons.glyphMap> = {
  markdown: 'document-text-outline',
  html: 'globe-outline',
  svg: 'image-outline',
  code: 'code-slash-outline',
};

type ArtifactCardProps = {
  artifact: ArtifactRef;
};

/** One tappable card per artifact under the assistant reply. */
function ArtifactCard({ artifact }: ArtifactCardProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const { user } = useSession();
  const [exists, setExists] = useState(true);

  useEffect(() => {
    if (!user) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const found = await new ArtifactStore(db).exists(user.id, artifact.id);

        if (!cancelled) {
          setExists(found);
        }
      } catch {
        if (!cancelled) {
          setExists(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [artifact.id, db, user]);

  const label = artifactTypeLabel(artifact.type);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        exists
          ? `Open artifact ${artifact.title}, ${label} version ${artifact.version}`
          : `Artifact ${artifact.title} was deleted`
      }
      disabled={!exists}
      onPress={() =>
        router.push({ pathname: '/artifact', params: { id: artifact.id } })
      }
      style={({ pressed }) => [styles.card, pressed && exists && styles.cardPressed]}
    >
      <View style={styles.cardIcon}>
        <Ionicons
          name={exists ? TYPE_ICONS[artifact.type] : 'trash-outline'}
          size={20}
          color={exists ? colors.accent : colors.textFaint}
        />
      </View>
      <View style={styles.cardText}>
        <Text numberOfLines={1} style={styles.cardTitle}>
          {artifact.title}
        </Text>
        <Text style={[styles.cardSubtitle, !exists && styles.cardDeleted]}>
          {exists ? `${label} · v${artifact.version}` : 'Deleted'}
        </Text>
      </View>
      {exists ? (
        <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
      ) : null}
    </Pressable>
  );
}

type ChatBubbleProps = {
  message: ChatMessage;
  /** Task detail renders agent output as structured cards. */
  structured?: boolean;
  task?: AgentTask | null;
  /** Corner geometry inside a same-sender run. */
  runPosition?: RunPosition;
  /** True while this reply streams; keeps bubble/document from flipping. */
  streaming?: boolean;
};

const CORNER_FULL = radius.lg;
const CORNER_TIGHT = radius.sm;

/** Full radius on a run's outer corners, tight on the inner ones. */
function runCorners(side: 'left' | 'right', position: RunPosition) {
  const top = position === 'first' || position === 'single' ? CORNER_FULL : CORNER_TIGHT;
  const bottom = position === 'last' || position === 'single' ? CORNER_FULL : CORNER_TIGHT;

  return side === 'right'
    ? {
        borderTopLeftRadius: CORNER_FULL,
        borderBottomLeftRadius: CORNER_FULL,
        borderTopRightRadius: top,
        borderBottomRightRadius: bottom,
      }
    : {
        borderTopRightRadius: CORNER_FULL,
        borderBottomRightRadius: CORNER_FULL,
        borderTopLeftRadius: top,
        borderBottomLeftRadius: bottom,
      };
}

function AttachmentCard({
  attachment,
  onOpenImage,
}: {
  attachment: ChatAttachment;
  onOpenImage: (attachment: ChatAttachment) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const isImage = attachment.kind === 'image';

  const content = (
    <>
      {isImage ? (
        <Image resizeMode="cover" source={{ uri: attachment.uri }} style={styles.attachmentThumb} />
      ) : (
        <View style={styles.attachmentIcon}>
          <Ionicons name="document-text-outline" size={18} color={colors.accent} />
        </View>
      )}
      <View style={styles.attachmentCopy}>
        <Text numberOfLines={1} style={styles.attachmentName}>
          {attachment.name}
        </Text>
        <Text numberOfLines={1} style={styles.attachmentMeta}>
          {isImage ? 'Image' : attachment.mimeType}
        </Text>
      </View>
    </>
  );

  if (!isImage) {
    return <View style={styles.attachmentCard}>{content}</View>;
  }

  return (
    <Pressable
      accessibilityHint="Opens the image full screen"
      accessibilityLabel={`View image attachment ${attachment.name}`}
      accessibilityRole="button"
      onPress={() => onOpenImage(attachment)}
      style={({ pressed }) => [styles.attachmentCard, pressed && styles.attachmentPressed]}
    >
      {content}
    </Pressable>
  );
}

export const ChatBubble = memo(function ChatBubble({
  message,
  structured = false,
  task = null,
  runPosition = 'single',
  streaming = false,
}: ChatBubbleProps) {
  // Streamed text only grows, so the natural decision never flips back.
  // presentationFor also supports an explicit previous value for other callers.
  const presentation = presentationFor(message, { streaming });
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();
  const [viewingImage, setViewingImage] = useState<ChatAttachment | null>(null);
  const isUser = message.role === 'user';
  const pluginSummary = usePluginSummary(message.pluginId ?? '');
  const pluginPost = message.kind === 'plugin_post' ? message.pluginPost : undefined;
  const pluginName =
    pluginSummary?.manifest.name ??
    (message.pluginId ? message.pluginId : 'Plugin');
  const pluginPostUrl = pluginPost?.url ?? null;
  const attachments = message.attachments ?? [];
  const hasText = message.content.trim().length > 0;
  const hasAttachments = attachments.length > 0;
  const toolEvents = message.toolEvents ?? [];
  const hasActionEvidence = toolEvents.some(
    (event) =>
      event.toolName !== 'agent_action_propose' &&
      (event.status === 'success' || event.status === 'error' || event.status === 'denied')
  );
  const taskStatus = message.agentTaskId
    ? message.agentVerified === true
      ? 'verified'
      : message.agentStatus?.replace(/_/g, ' ') || 'needs review'
    : null;
  const actionIds = Array.from(
    new Set(
      [
        ...toolEvents
          .filter((event) => event.toolName === 'agent_action_propose')
          .map((event) => parseAgentActionRef(event.detail ?? '')),
        // Older saved replies may have the trace without the structured tool
        // event. The trace still carries the exact card id, so keep the card
        // reachable after an upgrade.
        ...(message.traces ?? []).map((trace) => parseAgentActionRef(trace)),
      ].filter((value): value is string => value !== null)
    )
  );

  return (
    <View
      style={[
        styles.wrap,
        isUser
          ? styles.wrapUser
          : presentation === 'document'
            ? styles.wrapDocument
            : styles.wrapAssistant,
      ]}
    >
      {hasText || hasAttachments ? (
        <Pressable
          accessibilityLabel={
            !isUser && hasText ? `Orbit said: ${message.content.slice(0, 80)}` : undefined
          }
          accessibilityRole={!isUser && hasText ? 'text' : undefined}
          delayLongPress={400}
          onLongPress={() => {
            const exact = formatExactTime(message.createdAt);
            if (exact) Alert.alert('Message time', exact);
          }}
          style={[
            styles.bubble,
            isUser
              ? [
                  styles.userBubble,
                  runCorners('right', runPosition),
                  runPosition === 'single' && styles.userBubbleTail,
                ]
              : presentation === 'document'
                ? styles.documentBubble
                : [styles.assistantBubble, runCorners('left', runPosition)],
            structured && !isUser && styles.structuredBubble,
            hasText && hasAttachments && styles.bubbleGroup,
          ]}
        >
          {!isUser && pluginPost ? (
            <View style={styles.pluginPostBadge}>
              <Ionicons
                name={pluginIcon(pluginSummary?.manifest.icon)}
                size={12}
                color={colors.accent}
              />
              <Text numberOfLines={1} style={styles.pluginPostBadgeText}>
                {pluginName}
              </Text>
              <Text style={styles.pluginPostKind}>Plugin post</Text>
            </View>
          ) : null}
          {!isUser && (message.kind === 'brief' || message.kind === 'alert') ? (
            <View style={styles.monitorRow}>
              <View style={styles.monitorBadge}>
                <Text style={styles.monitorBadgeText}>
                  {message.kind === 'brief' ? 'Morning brief' : 'Alert'}
                </Text>
              </View>
              {message.aiGenerated ? (
                <View style={styles.monitorBadgeMuted}>
                  <Text style={styles.monitorBadgeMutedText}>AI summary</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {pluginPost?.title ? (
            <Text style={styles.pluginPostTitle}>{pluginPost.title}</Text>
          ) : null}
          {hasText ? (
            pluginPost ? (
              <Text style={styles.text}>{message.content}</Text>
            ) : hasChatMarkdown(message.content) ? (
              <MarkdownText content={message.content} />
            ) : (
              <Text style={[styles.text, isUser && styles.userText]}>
                {message.content}
              </Text>
            )
          ) : null}
          {pluginPostUrl ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${pluginName}`}
              onPress={() => router.push(pluginPostUrl as Href)}
              style={({ pressed }) => [
                styles.pluginPostLink,
                pressed && styles.pluginPostLinkPressed,
              ]}
            >
              <Text style={styles.pluginPostLinkText}>Open {pluginName}</Text>
              <Ionicons name="chevron-forward" size={15} color={colors.accent} />
            </Pressable>
          ) : null}
          {!isUser && message.statusOverview && message.statusOverview.channels.length > 0 ? (
            <View style={styles.statusChips}>
              {message.statusOverview.channels.map((channel) => (
                <Pressable
                  key={channel.channelId}
                  accessibilityRole="button"
                  accessibilityLabel={`Open #${channel.name}`}
                  hitSlop={6}
                  onPress={() => router.push(channel.deepLink as Href)}
                  style={({ pressed }) => [
                    styles.statusChip,
                    pressed && styles.pluginPostLinkPressed,
                  ]}
                >
                  <Ionicons
                    name="chatbubbles-outline"
                    size={12}
                    color={colors.accent}
                  />
                  <Text numberOfLines={1} style={styles.statusChipText}>
                    {`#${channel.name}`}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {hasAttachments ? (
            <View style={styles.attachments}>
              {attachments.map((attachment) => (
                <AttachmentCard
                  key={attachment.id}
                  attachment={attachment}
                  onOpenImage={setViewingImage}
                />
              ))}
            </View>
          ) : null}
        </Pressable>
      ) : null}

      {message.interrupted ? (
        <Text style={styles.interrupted}>Stopped early — this is a partial reply.</Text>
      ) : null}

      {message.artifacts.length > 0 ? (
        <View style={styles.artifacts}>
          {message.artifacts.map((artifact) =>
            structured ? (
              <ReportPreviewCard key={artifact.id} artifact={artifact} />
            ) : (
              <ArtifactCard key={artifact.id} artifact={artifact} />
            )
          )}
        </View>
      ) : null}

      {structured ? (
        <ResearchSummaryCard traces={message.traces} events={toolEvents} />
      ) : null}

      {structured && task ? (
        <TaskResultCard task={task} />
      ) : message.agentTaskId && taskStatus && hasActionEvidence ? (
        <View style={styles.taskRow}>
          <Ionicons
            name={message.agentVerified === true ? 'checkmark-circle-outline' : 'alert-circle-outline'}
            size={12}
            color={message.agentVerified === true ? colors.success : colors.textFaint}
          />
          <Text numberOfLines={1} style={styles.taskText}>
            {message.agentVerified === true ? 'Task verified' : `Task ${taskStatus}`}
          </Text>
        </View>
      ) : null}

      {!structured ? <TurnWorkSummary events={toolEvents} /> : null}

      {actionIds.length > 0 ? (
        <View style={styles.actionCards}>
          {structured ? (
            <Text style={styles.cardSectionLabel}>Approval request — exact payload</Text>
          ) : null}
          {actionIds.map((actionId) => (
            <AgentActionCard key={actionId} actionId={actionId} />
          ))}
        </View>
      ) : null}

      <Modal
        visible={viewingImage !== null}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setViewingImage(null)}
      >
        <View style={styles.viewer}>
          <View style={styles.viewerHeader}>
            <Pressable
              accessibilityLabel="Close image preview"
              accessibilityRole="button"
              onPress={() => setViewingImage(null)}
              style={({ pressed }) => [styles.viewerClose, pressed && styles.viewerClosePressed]}
            >
              <Ionicons name="close" size={20} color={colors.text} />
            </Pressable>
          </View>
          {viewingImage ? (
            <Image
              accessibilityLabel={`Full screen image ${viewingImage.name}`}
              accessibilityRole="image"
              resizeMode="contain"
              source={{ uri: viewingImage.uri }}
              style={styles.viewerImage}
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
  wrap: {
    maxWidth: '92%',
    minWidth: 0,
    flexShrink: 1,
    gap: 5,
  },
  wrapUser: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
    maxWidth: '80%',
  },
  wrapAssistant: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  wrapDocument: {
    alignSelf: 'stretch',
    alignItems: 'flex-start',
    maxWidth: '100%',
  },
  agentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingLeft: 2,
  },
  agentLabel: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  bubble: {
    maxWidth: '100%',
    minWidth: 0,
    flexShrink: 1,
  },
  bubbleGroup: {
    gap: spacing.sm,
  },
  userBubble: {
    backgroundColor: colors.accentSoft,
    borderWidth: 0,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 3,
  },
  userBubbleTail: {
    borderBottomRightRadius: radius.sm,
  },
  // Short assistant replies are soft bubbles; long/structured ones read as a document.
  assistantBubble: {
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  documentBubble: {
    paddingVertical: 2,
  },
  structuredBubble: {
    width: '100%',
    maxWidth: '100%',
    minWidth: 0,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  cardSectionLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  text: {
    color: colors.text,
    flexShrink: 1,
    fontSize: 16,
    lineHeight: 24,
    maxWidth: '100%',
    minWidth: 0,
  },
  interrupted: {
    color: colors.textFaint,
    fontSize: 11,
    lineHeight: 16,
    paddingLeft: 2,
  },
  userText: {
    color: colors.text,
  },
  attachments: {
    gap: 6,
    alignSelf: 'stretch',
    maxWidth: '100%',
    minWidth: 0,
  },
  artifacts: {
    gap: 6,
    paddingTop: 4,
    alignSelf: 'stretch',
  },
  attachmentCard: {
    minHeight: layout.iconButton,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    maxWidth: '100%',
    minWidth: 0,
  },
  attachmentPressed: {
    opacity: 0.75,
  },
  attachmentThumb: {
    width: layout.iconButton,
    height: layout.iconButton,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
  },
  attachmentIcon: {
    width: layout.iconButton,
    height: layout.iconButton,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentCopy: {
    flex: 1,
    gap: 2,
    maxWidth: '100%',
    minWidth: 0,
  },
  attachmentName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  attachmentMeta: {
    color: colors.textMuted,
    fontSize: 11,
  },
  card: {
    minHeight: layout.iconButton,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    maxWidth: '100%',
    minWidth: 0,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  cardPressed: {
    opacity: 0.75,
  },
  monitorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  pluginPostBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 8,
    maxWidth: '100%',
  },
  pluginPostBadgeText: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  pluginPostKind: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '600',
  },
  pluginPostTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  pluginPostLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: layout.touchTarget,
    marginTop: 4,
  },
  pluginPostLinkPressed: {
    opacity: 0.7,
  },
  pluginPostLinkText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  statusChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '100%',
    minHeight: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: spacing.sm,
  },
  statusChipText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
  monitorBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  monitorBadgeText: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '600',
  },
  monitorBadgeMuted: {
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  monitorBadgeMutedText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: {
    flex: 1,
    gap: 2,
    maxWidth: '100%',
    minWidth: 0,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  cardSubtitle: {
    color: colors.textMuted,
    fontSize: 12,
  },
  cardDeleted: {
    color: colors.danger,
  },
  actionCards: {
    alignSelf: 'stretch',
    gap: spacing.xs,
    paddingTop: 4,
  },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '100%',
    paddingLeft: 2,
  },
  taskText: {
    flexShrink: 1,
    color: colors.textFaint,
    fontSize: 10,
  },
  viewer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  viewerHeader: {
    minHeight: layout.iconButton,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.sm,
  },
  viewerClose: {
    minWidth: layout.iconButton,
    minHeight: layout.iconButton,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
  },
  viewerClosePressed: {
    opacity: 0.7,
  },
  viewerImage: {
    flex: 1,
    width: '100%',
    minWidth: 0,
  },
  });
