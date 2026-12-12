import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { PermissionExplainer } from '@/shared/ui/PermissionExplainer';
import { RiskBadge } from '@/shared/ui/RiskBadge';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

/** The four read-only tools shipped by the `orbit.data-toolkit` plugin (P01). */
export type DataToolkitToolId =
  | 'json_transform'
  | 'table_summarize'
  | 'dedupe_compare'
  | 'date_time_math';

export type DataToolkitTool = {
  /** Stable engine tool id, never shown to the person. */
  id: DataToolkitToolId;
  /** Plain-language name, e.g. "Reshape JSON". */
  name: string;
  /** One line saying what it does, without jargon. */
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
};

/** Every Data Toolkit tool is a local read: it works through data and nothing changes. */
export const DATA_TOOLKIT_TOOLS: readonly DataToolkitTool[] = [
  {
    id: 'json_transform',
    name: 'Reshape JSON',
    description: 'Tidy, reformat or pull out fields from JSON text.',
    icon: 'code-slash-outline',
  },
  {
    id: 'table_summarize',
    name: 'Summarize a table',
    description: 'Turn rows into a short summary with counts and totals.',
    icon: 'grid-outline',
  },
  {
    id: 'dedupe_compare',
    name: 'Find duplicates',
    description: 'Spot repeated rows or compare two lists for differences.',
    icon: 'copy-outline',
  },
  {
    id: 'date_time_math',
    name: 'Work out dates',
    description: 'Add or subtract dates, durations and time zones.',
    icon: 'calendar-outline',
  },
];

type DataToolkitToolRowProps = {
  tool: DataToolkitTool;
  /** Highlights the row that is open in the run card. */
  selected?: boolean;
  /** Omit for a static row; when set the row becomes a button. */
  onPress?: (tool: DataToolkitTool) => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * One Data Toolkit tool: name, one plain line, and a Read-only badge. The row
 * is a single accessible button when it can be opened, so the spoken label
 * carries the risk level too instead of relying on the badge alone.
 */
export function DataToolkitToolRow({
  tool,
  selected = false,
  onPress,
  style,
}: DataToolkitToolRowProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const label = `${tool.name}. ${tool.description} Read-only; nothing changes.`;

  const content = (
    <>
      <View style={styles.iconWrap}>
        <Ionicons name={tool.icon} size={18} color={colors.accent} />
      </View>
      <View style={styles.copy}>
        <AppText variant="body" style={styles.name}>
          {tool.name}
        </AppText>
        <AppText variant="caption" tone="muted">
          {tool.description}
        </AppText>
        <RiskBadge level="read-only" style={styles.badge} />
      </View>
      {onPress ? (
        <Ionicons name="chevron-forward" size={16} color={colors.textFaint} style={styles.chevron} />
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={label}
        style={[styles.row, style]}
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens this tool. Nothing runs until you start it."
      accessibilityState={{ selected }}
      onPress={() => onPress(tool)}
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        pressed && styles.pressed,
        style,
      ]}
    >
      {content}
    </Pressable>
  );
}

type DataToolkitToolListProps = {
  tools?: readonly DataToolkitTool[];
  selectedToolId?: DataToolkitToolId | null;
  onSelectTool?: (tool: DataToolkitTool) => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * The Data Toolkit section: a calm list of read-only tools plus one plain
 * permission line for the data they work through. No tool runs from here.
 */
export function DataToolkitToolList({
  tools = DATA_TOOLKIT_TOOLS,
  selectedToolId = null,
  onSelectTool,
  style,
}: DataToolkitToolListProps) {
  const styles = useStyles(makeStyles);

  return (
    <View style={[styles.section, style]}>
      <View style={styles.header}>
        <AppText variant="section">Data Toolkit</AppText>
        <AppText variant="caption" tone="muted">
          Four small tools that work through data you share.
        </AppText>
      </View>

      <View style={styles.list}>
        {tools.map((tool) => (
          <DataToolkitToolRow
            key={tool.id}
            tool={tool}
            selected={selectedToolId === tool.id}
            onPress={onSelectTool}
          />
        ))}
      </View>

      <PermissionExplainer scope="read-files" />
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    section: {
      alignSelf: 'stretch',
      gap: spacing.sm,
    },
    header: {
      gap: 2,
      paddingHorizontal: 2,
    },
    list: {
      gap: spacing.xs,
    },
    row: {
      minHeight: layout.touchTarget,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      padding: spacing.sm,
    },
    rowSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    iconWrap: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.accentSoft,
    },
    copy: {
      flex: 1,
      gap: 2,
    },
    name: {
      fontWeight: '600',
    },
    badge: {
      marginTop: 4,
    },
    chevron: {
      marginTop: spacing.xs,
    },
    pressed: {
      opacity: 0.78,
    },
  });
