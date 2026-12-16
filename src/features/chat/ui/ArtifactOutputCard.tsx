import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { memo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ArtifactStore } from '@/engine/artifacts/store';
import {
  artifactTypeLabel,
  type ArtifactDetail,
  type ArtifactRef,
  type ArtifactType,
} from '@/engine/artifacts/types';
import { useSession } from '@/platform/auth/context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

import { CardBase } from '@/features/chat/ui/thread/CardBase';

import { artifactPreview, type ArtifactPreview } from './artifactPreview';
import { formatUpdatedAt } from './artifactUpdatedAt';

type ArtifactState =
  | { status: 'loading' }
  | { status: 'ready'; artifact: ArtifactDetail }
  | { status: 'deleted' }
  | { status: 'error' };

type ArtifactOutputCardProps = {
  artifact: ArtifactRef;
};

function PreviewLines({ preview }: { preview: Extract<ArtifactPreview, { kind: 'text' | 'code' }> }) {
  const styles = useStyles(makeStyles);

  if (preview.lines.length === 0) {
    return (
      <AppText tone="faint" variant="caption">
        No preview
      </AppText>
    );
  }

  return (
    <View style={styles.lines} testID={`artifact-preview-${preview.kind}`}>
      {preview.lines.map((line, index) => (
        <AppText
          key={`${index}-${line.slice(0, 12)}`}
          numberOfLines={1}
          tone="muted"
          variant={preview.kind === 'code' ? 'code' : 'caption'}
        >
          {line}
        </AppText>
      ))}
    </View>
  );
}

function Bars({ values }: { values: number[] }) {
  const styles = useStyles(makeStyles);
  const max = Math.max(...values, 1);

  return (
    <View style={styles.bars} testID="artifact-preview-bars">
      {values.map((value, index) => (
        <View key={index} style={[styles.bar, { height: 8 + (value / max) * 24 }]} />
      ))}
    </View>
  );
}

function Preview({ preview, type }: { preview: ArtifactPreview | null; type: ArtifactType }) {
  const styles = useStyles(makeStyles);

  if (!preview) {
    return (
      <View style={styles.previewCentered} testID="artifact-preview-graphic">
        <Ionicons name="document-text-outline" size={24} color={styles.iconMuted.color} />
      </View>
    );
  }

  if (preview.kind === 'bars') {
    return <Bars values={preview.values} />;
  }

  if (preview.kind === 'graphic') {
    return (
      <View style={styles.previewCentered} testID="artifact-preview-graphic">
        <Ionicons name="image-outline" size={26} color={styles.iconMuted.color} />
        <AppText tone="faint" variant="caption">
          {artifactTypeLabel(type)}
        </AppText>
      </View>
    );
  }

  return <PreviewLines preview={preview} />;
}

function LoadingPreview() {
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.lines} testID="artifact-preview-loading">
      <View style={[styles.skeleton, styles.skeletonLong]} />
      <View style={[styles.skeleton, styles.skeletonShort]} />
      <View style={[styles.skeleton, styles.skeletonMedium]} />
    </View>
  );
}

/** One output card under an assistant reply, with a static preview and state. */
export const ArtifactOutputCard = memo(function ArtifactOutputCard({
  artifact,
}: ArtifactOutputCardProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [state, setState] = useState<ArtifactState>({ status: 'loading' });

  useEffect(() => {
    if (userId === null) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const found = await new ArtifactStore(db).get(userId, artifact.id);

        if (!cancelled) {
          setState(found ? { status: 'ready', artifact: found } : { status: 'deleted' });
        }
      } catch {
        if (!cancelled) {
          setState({ status: 'error' });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [artifact.id, db, userId]);

  const label = artifactTypeLabel(artifact.type);
  const updated =
    state.status === 'ready' ? formatUpdatedAt(state.artifact.updatedAt) : '';
  const subtitle =
    state.status === 'loading'
      ? 'Loading preview...'
      : state.status === 'deleted'
        ? 'Deleted'
        : state.status === 'error'
          ? 'Preview unavailable'
          : updated || `${label} · v${artifact.version}`;
  const deleted = state.status === 'deleted';
  const loading = state.status === 'loading';
  const accessibilityLabel = deleted
    ? `Artifact ${artifact.title} was deleted`
    : loading
      ? `Loading artifact ${artifact.title}`
      : state.status === 'error'
        ? `Open artifact ${artifact.title}, preview unavailable`
        : `Open artifact ${artifact.title}, ${label} version ${artifact.version}${updated ? `, ${updated}` : ''}`;

  return (
    <CardBase
      accessibilityRole="none"
      contentStyle={styles.cardContent}
      padding={0}
      style={styles.cardShell}
    >
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: deleted || loading }}
      disabled={deleted || loading}
      onPress={() => router.push({ pathname: '/artifact', params: { id: artifact.id } })}
      style={({ pressed }) => [styles.card, pressed && !deleted && styles.pressed]}
      testID={`artifact-card-${artifact.id}`}
    >
      <View style={styles.preview}>
        {loading ? (
          <LoadingPreview />
        ) : deleted ? (
          <View style={styles.previewCentered} testID="artifact-preview-deleted">
            <Ionicons name="trash-outline" size={22} color={styles.iconMuted.color} />
            <AppText tone="faint" variant="caption">
              Deleted
            </AppText>
          </View>
        ) : state.status === 'error' ? (
          <View style={styles.previewCentered} testID="artifact-preview-error">
            <Ionicons name="alert-circle-outline" size={22} color={colors.warning} />
            <AppText tone="faint" variant="caption">
              Preview unavailable
            </AppText>
          </View>
        ) : (
          <Preview preview={artifactPreview(artifact.type, state.artifact.content)} type={artifact.type} />
        )}
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaText}>
          <AppText numberOfLines={1} style={styles.title} variant="bodySmall">
            {artifact.title}
          </AppText>
          <AppText numberOfLines={1} tone="faint" variant="caption">
            {subtitle}
          </AppText>
        </View>
        {deleted || loading ? null : (
          <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
        )}
      </View>
    </Pressable>
    </CardBase>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    cardShell: {
      overflow: 'hidden',
    },
    cardContent: {
      gap: 0,
    },
    card: {
      overflow: 'hidden',
    },
    preview: {
      backgroundColor: colors.surfaceAlt,
      gap: 4,
      justifyContent: 'center',
      minHeight: 72,
      padding: spacing.sm,
    },
    previewCentered: {
      alignItems: 'center',
      gap: 4,
      justifyContent: 'center',
      minHeight: 48,
    },
    lines: {
      gap: 4,
      justifyContent: 'center',
      minHeight: 48,
    },
    bars: {
      alignItems: 'flex-end',
      flexDirection: 'row',
      gap: spacing.xs,
      height: 40,
      paddingHorizontal: 2,
    },
    bar: {
      backgroundColor: colors.accent,
      borderRadius: radius.sm,
      flex: 1,
      maxWidth: 18,
      minWidth: 6,
      opacity: 0.8,
    },
    metaRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs + 2,
    },
    metaText: {
      flex: 1,
      gap: 1,
      minWidth: 0,
    },
    title: {
      fontWeight: '600',
    },
    skeleton: {
      backgroundColor: colors.border,
      borderRadius: radius.sm,
      height: 8,
    },
    skeletonLong: {
      width: '82%',
    },
    skeletonMedium: {
      width: '64%',
    },
    skeletonShort: {
      width: '44%',
    },
    pressed: {
      opacity: 0.8,
    },
    iconMuted: {
      color: colors.textMuted,
    },
  });
