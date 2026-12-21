import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { announce } from '@/platform/observability/announcements';
import { parseChatMarkdown, type ChatMarkdownSpan } from '@/engine/chat/chat-markdown';
import { fonts, radius, spacing } from '@/shared/theme/theme';

type MarkdownTextProps = {
  content: string;
  muted?: boolean;
};

/** Only parser-approved http(s)/mailto URLs reach this handler. */
function openLink(url: string): void {
  void Linking.openURL(url).catch(() => announce('Could not open link'));
}

function Spans({ spans, styles }: { spans: ChatMarkdownSpan[]; styles: ReturnType<typeof makeStyles> }) {
  return (
    <>
      {spans.map((span, index) => {
        const url = span.url;

        if (span.style === 'link' && url) {
          return (
            <AppText
              key={index}
              accessibilityRole="link"
              onPress={() => openLink(url)}
              style={styles.link}
            >
              {span.text}
            </AppText>
          );
        }

        if (span.style === 'code') {
          return (
            <AppText key={index} style={styles.inlineCode}>
              {span.text}
            </AppText>
          );
        }

        if (span.style === 'bold') {
          return (
            <AppText key={index} style={styles.bold}>
              {span.text}
            </AppText>
          );
        }

        if (span.style === 'italic') {
          return (
            <AppText key={index} style={styles.italic}>
              {span.text}
            </AppText>
          );
        }

        return (
          <AppText key={index}>
            {span.text}
          </AppText>
        );
      })}
    </>
  );
}

function CodeBlock({
  language,
  text,
  styles,
}: {
  language: string | null;
  text: string;
  styles: ReturnType<typeof makeStyles>;
}) {
  const { colors } = useAppTheme();

  async function copy() {
    try {
      await Clipboard.setStringAsync(text);
      announce('Code copied');
    } catch {
      announce('Could not copy code');
    }
  }

  return (
    <View style={styles.codeBlock}>
      <View style={styles.codeHeader}>
        <AppText style={styles.codeLanguage}>{language ?? 'code'}</AppText>
        <Pressable
          accessibilityLabel="Copy code"
          accessibilityRole="button"
          hitSlop={6}
          onPress={() => void copy()}
          style={({ pressed }) => [styles.copyButton, pressed && styles.copyPressed]}
        >
          <Ionicons name="copy-outline" size={13} color={colors.textMuted} />
          <AppText style={styles.copyText}>Copy</AppText>
        </Pressable>
      </View>
      <ScrollView
        horizontal
        style={styles.codeScroll}
        contentContainerStyle={styles.codeContent}
        showsHorizontalScrollIndicator
      >
        <AppText style={styles.code}>{text}</AppText>
      </ScrollView>
    </View>
  );
}

function TableBlock({
  header,
  rows,
  styles,
  muted,
}: {
  header: ChatMarkdownSpan[][];
  rows: ChatMarkdownSpan[][][];
  styles: ReturnType<typeof makeStyles>;
  muted: boolean;
}) {
  const renderCell = (spans: ChatMarkdownSpan[], index: number, isHeader: boolean) => (
    <View key={index} style={[styles.tableCell, isHeader && styles.tableHeaderCell]}>
      <AppText style={[styles.tableText, isHeader && styles.tableHeaderText, muted && styles.muted]}>
        <Spans spans={spans} styles={styles} />
      </AppText>
    </View>
  );

  return (
    <ScrollView horizontal style={styles.tableScroll} showsHorizontalScrollIndicator>
      <View style={styles.table}>
        <View style={[styles.tableRow, styles.tableHeaderRow]}>
          {header.map((cell, index) => renderCell(cell, index, true))}
        </View>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.tableRow}>
            {row.map((cell, cellIndex) => renderCell(cell, cellIndex, false))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

/** Renders the safe chat Markdown model as bounded native text. */
export function MarkdownText({ content, muted = false }: MarkdownTextProps) {
  const styles = useStyles(makeStyles);
  const blocks = parseChatMarkdown(content);

  return (
    <View accessibilityRole="text" style={styles.root}>
      {blocks.map((block, blockIndex) => {
        if (block.type === 'code') {
          return (
            <CodeBlock
              key={blockIndex}
              language={block.language}
              text={block.text}
              styles={styles}
            />
          );
        }

        if (block.type === 'table') {
          return (
            <TableBlock
              key={blockIndex}
              header={block.header}
              rows={block.rows}
              styles={styles}
              muted={muted}
            />
          );
        }

        if (block.type === 'list') {
          return (
            <View key={blockIndex} style={styles.list}>
              {block.items.map((item, itemIndex) => (
                <AppText key={itemIndex} style={[styles.listItem, muted && styles.muted]}>
                  {block.ordered ? `${itemIndex + 1}. ` : '• '}
                  <Spans spans={item} styles={styles} />
                </AppText>
              ))}
            </View>
          );
        }

        if (block.type === 'quote') {
          return (
            <AppText key={blockIndex} style={[styles.quote, muted && styles.muted]}>
              <Spans spans={block.spans} styles={styles} />
            </AppText>
          );
        }

        if (block.type === 'heading') {
          return (
            <AppText
              key={blockIndex}
              style={[
                styles.heading,
                block.level === 2 && styles.headingTwo,
                block.level === 3 && styles.headingThree,
                muted && styles.muted,
              ]}
            >
              <Spans spans={block.spans} styles={styles} />
            </AppText>
          );
        }

        return (
          <AppText
            key={blockIndex}
            style={[styles.paragraph, muted && styles.muted]}
          >
            <Spans spans={block.spans} styles={styles} />
          </AppText>
        );
      })}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      maxWidth: '100%',
      minWidth: 0,
      flexShrink: 1,
    },
    paragraph: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 15,
      lineHeight: 22,
      maxWidth: '100%',
      minWidth: 0,
    },
    heading: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 18,
      fontWeight: '700',
      lineHeight: 24,
      maxWidth: '100%',
      minWidth: 0,
      paddingTop: spacing.xs,
    },
    headingTwo: {
      fontSize: 16,
      lineHeight: 22,
    },
    headingThree: {
      fontSize: 15,
      lineHeight: 21,
    },
    list: {
      gap: 4,
      maxWidth: '100%',
      minWidth: 0,
    },
    listItem: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 15,
      lineHeight: 22,
      maxWidth: '100%',
      minWidth: 0,
      paddingLeft: spacing.xs,
    },
    quote: {
      borderLeftColor: colors.accent,
      borderLeftWidth: 2,
      color: colors.textMuted,
      flexShrink: 1,
      fontSize: 14,
      lineHeight: 21,
      maxWidth: '100%',
      minWidth: 0,
      paddingLeft: spacing.sm,
    },
    link: {
      color: colors.accent,
      textDecorationLine: 'underline',
    },
    tableScroll: {
      maxWidth: '100%',
    },
    table: {
      borderColor: colors.border,
      borderRadius: radius.sm,
      borderWidth: StyleSheet.hairlineWidth,
      marginVertical: spacing.xs,
      overflow: 'hidden',
    },
    tableRow: {
      flexDirection: 'row',
    },
    tableHeaderRow: {
      backgroundColor: colors.surfaceAlt,
    },
    tableCell: {
      borderRightColor: colors.border,
      borderRightWidth: StyleSheet.hairlineWidth,
      maxWidth: 220,
      minWidth: 96,
      paddingHorizontal: spacing.sm,
      paddingVertical: 8,
    },
    tableHeaderCell: {
      minWidth: 96,
    },
    tableText: {
      color: colors.text,
      fontSize: 13,
      lineHeight: 19,
    },
    tableHeaderText: {
      color: colors.textMuted,
      fontWeight: '700',
    },
    codeBlock: {
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      marginVertical: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
      overflow: 'hidden',
    },
    codeScroll: {
      maxWidth: '100%',
    },
    codeContent: {
      flexGrow: 1,
      padding: spacing.sm,
    },
    codeHeader: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: 8,
      paddingTop: 8,
    },
    codeLanguage: {
      color: colors.textFaint,
      flexShrink: 1,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.8,
      textTransform: 'uppercase',
    },
    copyButton: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 4,
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: 8,
    },
    copyText: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    copyPressed: {
      opacity: 0.7,
    },
    code: {
      color: colors.text,
      fontFamily: fonts.mono,
      fontSize: 13,
      lineHeight: 20,
    },
    inlineCode: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: 4,
      color: colors.text,
      fontFamily: fonts.mono,
      fontSize: 13,
      paddingHorizontal: 3,
    },
    bold: {
      fontWeight: '700',
    },
    italic: {
      fontStyle: 'italic',
    },
    muted: {
      color: colors.textMuted,
    },
  });
