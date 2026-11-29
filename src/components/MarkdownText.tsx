import { StyleSheet, Text, View } from 'react-native';

import { useStyles, type AppTheme } from '@/context/theme';
import { parseChatMarkdown, type ChatMarkdownSpan } from '@/lib/chat-markdown';
import { fonts, radius, spacing } from '@/theme';

type MarkdownTextProps = {
  content: string;
  muted?: boolean;
};

function Spans({ spans, styles }: { spans: ChatMarkdownSpan[]; styles: ReturnType<typeof makeStyles> }) {
  return (
    <>
      {spans.map((span, index) => {
        if (span.style === 'code') {
          return (
            <Text key={index} selectable style={styles.inlineCode}>
              {span.text}
            </Text>
          );
        }

        if (span.style === 'bold') {
          return (
            <Text key={index} selectable style={styles.bold}>
              {span.text}
            </Text>
          );
        }

        if (span.style === 'italic') {
          return (
            <Text key={index} selectable style={styles.italic}>
              {span.text}
            </Text>
          );
        }

        return (
          <Text key={index} selectable>
            {span.text}
          </Text>
        );
      })}
    </>
  );
}

/** Renders the safe chat Markdown model as selectable native text. */
export function MarkdownText({ content, muted = false }: MarkdownTextProps) {
  const styles = useStyles(makeStyles);
  const blocks = parseChatMarkdown(content);

  return (
    <View accessibilityRole="text">
      {blocks.map((block, blockIndex) => {
        if (block.type === 'code') {
          return (
            <View key={blockIndex} style={styles.codeBlock}>
              {block.language ? <Text style={styles.codeLanguage}>{block.language}</Text> : null}
              <Text selectable style={styles.code}>
                {block.text}
              </Text>
            </View>
          );
        }

        if (block.type === 'list') {
          return (
            <View key={blockIndex} style={styles.list}>
              {block.items.map((item, itemIndex) => (
                <Text key={itemIndex} selectable style={[styles.listItem, muted && styles.muted]}>
                  {block.ordered ? `${itemIndex + 1}. ` : '• '}
                  <Spans spans={item} styles={styles} />
                </Text>
              ))}
            </View>
          );
        }

        if (block.type === 'quote') {
          return (
            <Text key={blockIndex} selectable style={[styles.quote, muted && styles.muted]}>
              <Spans spans={block.spans} styles={styles} />
            </Text>
          );
        }

        if (block.type === 'heading') {
          return (
            <Text
              key={blockIndex}
              selectable
              style={[
                styles.heading,
                block.level === 2 && styles.headingTwo,
                block.level === 3 && styles.headingThree,
                muted && styles.muted,
              ]}
            >
              <Spans spans={block.spans} styles={styles} />
            </Text>
          );
        }

        return (
          <Text
            key={blockIndex}
            selectable
            style={[styles.paragraph, muted && styles.muted]}
          >
            <Spans spans={block.spans} styles={styles} />
          </Text>
        );
      })}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    paragraph: {
      color: colors.text,
      fontSize: 16,
      lineHeight: 24,
    },
    heading: {
      color: colors.text,
      fontSize: 20,
      fontWeight: '700',
      lineHeight: 28,
      paddingTop: spacing.xs,
    },
    headingTwo: {
      fontSize: 18,
      lineHeight: 26,
    },
    headingThree: {
      fontSize: 16,
      lineHeight: 24,
    },
    list: {
      gap: 2,
    },
    listItem: {
      color: colors.text,
      fontSize: 16,
      lineHeight: 24,
      paddingLeft: spacing.xs,
    },
    quote: {
      borderLeftColor: colors.accent,
      borderLeftWidth: 2,
      color: colors.textMuted,
      fontSize: 15,
      lineHeight: 23,
      paddingLeft: spacing.sm,
    },
    codeBlock: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.sm,
      marginVertical: spacing.xs,
      padding: spacing.sm,
    },
    codeLanguage: {
      color: colors.textFaint,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.8,
      paddingBottom: 2,
      textTransform: 'uppercase',
    },
    code: {
      color: colors.text,
      fontFamily: fonts.mono,
      fontSize: 13,
      lineHeight: 19,
    },
    inlineCode: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: 4,
      color: colors.text,
      fontFamily: fonts.mono,
      fontSize: 14,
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
