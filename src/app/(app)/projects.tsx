import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SidebarButton , useBottomContentInset } from '@/features/navigation';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { artifactTypeLabel, ArtifactStore, type ArtifactSummary } from '@/engine/artifacts/index';
import { getChatStore, type Conversation } from '@/engine/chat/chat';
import { MASTER_AGENT } from '@/engine/permissions/index';
import { listTasks, type Task } from '@/engine/tasks/tasks';
import { WorkflowStore, type WorkflowRun } from '@/engine/agent-runtime/workflows';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

type ProjectFile = {
  key: string;
  name: string;
  conversationId: number;
  kind: 'image' | 'document';
};

type ResultRow = {
  id: string;
  title: string;
  detail: string;
  href: Href;
  icon: keyof typeof Ionicons.glyphMap;
};

function conversationLink(conversationId: number, params: Record<string, string | number> = {}): Href {
  const query = Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');

  return `/chat?c=${conversationId}${query ? `&${query}` : `&t=${Date.now()}`}` as Href;
}

function shortDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

type WorkspaceRowProps = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
  badge?: string;
  onPress: () => void;
};

function WorkspaceRow({ icon, title, detail, badge, onPress }: WorkspaceRowProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={18} color={colors.accent} />
      </View>
      <View style={styles.rowText}>
        <AppText numberOfLines={1} style={styles.rowTitle}>
          {title}
        </AppText>
        <AppText numberOfLines={1} style={styles.rowDetail}>
          {detail}
        </AppText>
      </View>
      {badge ? <AppText style={styles.rowBadge}>{badge}</AppText> : null}
      <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
    </Pressable>
  );
}

export default function ProjectsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const { open } = useSidebar();
  const { user } = useSession();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomContentInset();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [files, setFiles] = useState<ProjectFile[]>([]);

  const load = useCallback(async () => {
    if (!user) {
      return;
    }

    setRefreshing(true);
    setError(null);

    try {
      const chat = getChatStore(db);
      const [nextConversations, nextTasks, nextArtifacts, nextRuns] = await Promise.all([
        chat.listConversations(user.id, 20, MASTER_AGENT.id),
        listTasks(db, user.id, { status: 'all', limit: 20 }),
        new ArtifactStore(db).list(user.id, 30),
        new WorkflowStore(db).listRuns(user.id, 20),
      ]);

      const messageLists = await Promise.all(
        nextConversations.slice(0, 8).map((conversation) =>
          chat.listMessages(user.id, conversation.id, 40).catch(() => [])
        )
      );
      const seen = new Set<string>();
      const nextFiles: ProjectFile[] = [];

      messageLists.forEach((messages, index) => {
        const conversationId = nextConversations[index].id;

        messages.forEach((message) => {
          (message.attachments ?? []).forEach((attachment) => {
            const key = `${conversationId}:${attachment.name}`;

            if (!seen.has(key)) {
              seen.add(key);
              nextFiles.push({
                key,
                name: attachment.name,
                conversationId,
                kind: attachment.kind,
              });
            }
          });
        });
      });

      setConversations(nextConversations);
      setTasks(nextTasks);
      setArtifacts(nextArtifacts);
      setRuns(nextRuns);
      setFiles(nextFiles.slice(0, 10));
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'The workspace could not be loaded.'
      );
    } finally {
      setRefreshing(false);
    }
  }, [db, user]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const openTasks = tasks.filter((task) => task.status === 'open').length;
  const results: ResultRow[] = [
    ...artifacts.slice(0, 4).map((artifact) => ({
      id: `artifact-${artifact.id}`,
      title: artifact.title,
      detail: `${artifactTypeLabel(artifact.type)} · updated ${shortDate(artifact.updatedAt)}`,
      href: `/artifact?id=${encodeURIComponent(artifact.id)}` as Href,
      icon: 'document-outline' as const,
    })),
    ...runs
      .filter((run) => run.conversationId !== null)
      .slice(0, 4)
      .map((run) => ({
        id: `run-${run.id}`,
        title: run.workflowName,
        detail: `${run.status} · ${shortDate(run.startedAt)} · ${run.summary.slice(0, 80)}`,
        href: conversationLink(run.conversationId as number),
        icon: 'flash-outline' as const,
      })),
  ];
  const isEmpty =
    !error &&
    conversations.length === 0 &&
    tasks.length === 0 &&
    artifacts.length === 0 &&
    runs.length === 0 &&
    files.length === 0;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.md, paddingBottom: bottomInset },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load()} tintColor={colors.accent} />
        }
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          eyebrow="WORKSPACE"
          title="Projects"
          subtitle="Chats, files, tasks and research results in one place."
          left={<SidebarButton onPress={open} />}
        />

        <View style={styles.projectCard}>
          <View style={styles.projectHeading}>
            <View style={styles.projectIcon}>
              <Ionicons name="briefcase" size={22} color={colors.onInverse} />
            </View>
            <View style={styles.projectText}>
              <AppText style={styles.projectName}>Orbit workspace</AppText>
              <AppText style={styles.projectScope}>Scope used for agent tools and approvals</AppText>
            </View>
            <StatusPill label="Active" tone="accent" showDot />
          </View>

          <View style={styles.counts}>
            <View style={styles.count}>
              <AppText style={styles.countValue}>{conversations.length}</AppText>
              <AppText style={styles.countLabel}>Chats</AppText>
            </View>
            <View style={styles.count}>
              <AppText style={styles.countValue}>{openTasks}</AppText>
              <AppText style={styles.countLabel}>Open tasks</AppText>
            </View>
            <View style={styles.count}>
              <AppText style={styles.countValue}>{artifacts.length}</AppText>
              <AppText style={styles.countLabel}>Files</AppText>
            </View>
            <View style={styles.count}>
              <AppText style={styles.countValue}>{runs.length}</AppText>
              <AppText style={styles.countLabel}>Runs</AppText>
            </View>
          </View>

          <View style={styles.quickActions}>
            <Button
              label="Open workspace chat"
              onPress={() => router.navigate(`/chat?n=1&t=${Date.now()}` as Href)}
            />
            <Button
              label="Agent activity"
              variant="secondary"
              onPress={() => router.navigate('/permissions?tab=activity' as Href)}
            />
          </View>
        </View>

        {error ? <AppText style={styles.error}>{error}</AppText> : null}

        {isEmpty ? (
          <EmptyState
            icon="briefcase-outline"
            title="Your workspace is ready"
            message="Start a chat, create a task, or ask the agent to research something. Real results will collect here."
            actionLabel="Start a chat"
            onAction={() => router.navigate(`/chat?n=1&t=${Date.now()}` as Href)}
          />
        ) : null}

        {conversations.length > 0 ? (
          <View style={styles.section}>
            <AppText accessibilityRole="header" style={styles.sectionTitle}>
              Conversations
            </AppText>
            {conversations.slice(0, 5).map((conversation) => (
              <WorkspaceRow
                key={conversation.id}
                icon="chatbubble-outline"
                title={conversation.title}
                detail={`${conversation.messageCount} messages · ${shortDate(conversation.updatedAt)}`}
                onPress={() => router.navigate(conversationLink(conversation.id))}
              />
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => router.navigate('/conversations' as Href)}
              style={({ pressed }) => [styles.seeAll, pressed && styles.rowPressed]}
            >
              <AppText style={styles.seeAllText}>All conversations</AppText>
            </Pressable>
          </View>
        ) : null}

        {tasks.length > 0 ? (
          <View style={styles.section}>
            <AppText accessibilityRole="header" style={styles.sectionTitle}>
              Tasks
            </AppText>
            {tasks.slice(0, 4).map((task) => (
              <WorkspaceRow
                key={task.id}
                icon={task.status === 'done' ? 'checkmark-circle-outline' : 'checkbox-outline'}
                title={task.title}
                detail={task.notes ?? (task.dueAt ? `Due ${shortDate(task.dueAt)}` : 'No due date')}
                badge={task.status === 'done' ? 'Done' : undefined}
                onPress={() => router.navigate('/tasks')}
              />
            ))}
          </View>
        ) : null}

        {files.length > 0 ? (
          <View style={styles.section}>
            <AppText accessibilityRole="header" style={styles.sectionTitle}>
              Files & attachments
            </AppText>
            {files.slice(0, 6).map((file) => (
              <WorkspaceRow
                key={file.key}
                icon={file.kind === 'image' ? 'image-outline' : 'document-text-outline'}
                title={file.name}
                detail={file.kind === 'image' ? 'Image shared in chat' : 'Document shared in chat'}
                onPress={() => router.navigate(conversationLink(file.conversationId))}
              />
            ))}
          </View>
        ) : null}

        {results.length > 0 ? (
          <View style={styles.section}>
            <AppText accessibilityRole="header" style={styles.sectionTitle}>
              Research & results
            </AppText>
            {results.map((result) => (
              <WorkspaceRow
                key={result.id}
                icon={result.icon}
                title={result.title}
                detail={result.detail}
                onPress={() => router.navigate(result.href)}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      paddingHorizontal: layout.gutter,
      paddingTop: spacing.md,
      gap: spacing.lg,
    },
    projectCard: {
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: radius.lg,
      padding: spacing.lg,
      gap: spacing.lg,
    },
    projectHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    projectIcon: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    projectText: {
      flex: 1,
      gap: 4,
    },
    projectName: {
      color: colors.text,
      ...typography.section,
    },
    projectScope: {
      color: colors.textMuted,
      ...typography.caption,
    },
    counts: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    count: {
      flex: 1,
      alignItems: 'center',
      gap: 2,
    },
    countValue: {
      color: colors.text,
      ...typography.title,
    },
    countLabel: {
      color: colors.textMuted,
      ...typography.caption,
    },
    quickActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    error: {
      color: colors.danger,
      ...typography.bodySmall,
    },
    section: {
      gap: 2,
    },
    sectionTitle: {
      color: colors.text,
      ...typography.section,
      marginBottom: spacing.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: layout.touchTarget + 4,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      paddingVertical: spacing.sm,
    },
    rowPressed: {
      opacity: 0.75,
    },
    rowIcon: {
      width: 32,
      height: 32,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: {
      flex: 1,
      gap: 2,
    },
    rowTitle: {
      color: colors.text,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    rowDetail: {
      color: colors.textMuted,
      ...typography.caption,
    },
    rowBadge: {
      color: colors.accent,
      ...typography.caption,
      fontWeight: '700',
    },
    seeAll: {
      minHeight: layout.touchTarget,
      alignItems: 'flex-start',
      justifyContent: 'center',
    },
    seeAllText: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '600',
    },
  });
