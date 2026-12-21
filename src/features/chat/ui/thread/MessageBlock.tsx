import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useStyles } from '@/shared/theme/context';

import { bubbleWidth, gap } from './layout';

type MessageBlockProps = {
  /** Time separator, Buddy identity, or any row that sits before the message. */
  leading?: ReactNode;
  context?: ReactNode;
  body: ReactNode;
  cards?: ReactNode;
  work?: ReactNode;
  actions?: ReactNode;
  followUps?: ReactNode;
  runPosition?: 'single' | 'first' | 'middle' | 'last';
};

/** Fixed assistant-message slots; callers fill them, nothing else renders. */
export const MessageBlock = memo(function MessageBlock({
  leading,
  context,
  body,
  cards,
  work,
  actions,
  followUps,
  runPosition = 'single',
}: MessageBlockProps) {
  const styles = useStyles(makeStyles);
  const tight = runPosition === 'middle' || runPosition === 'last';

  return (
    <View style={[styles.block, tight && styles.tight]}>
      {leading ? <View testID="message-slot-leading">{leading}</View> : null}
      {context ? <View testID="message-slot-context">{context}</View> : null}
      <View testID="message-slot-body">{body}</View>
      {cards ? (
        <View style={styles.cards} testID="message-slot-cards">
          {cards}
        </View>
      ) : null}
      {work ? <View testID="message-slot-work">{work}</View> : null}
      {actions ? <View testID="message-slot-actions">{actions}</View> : null}
      {followUps ? <View testID="message-slot-followups">{followUps}</View> : null}
    </View>
  );
});

const makeStyles = () =>
  StyleSheet.create({
    block: {
      alignSelf: 'stretch',
      gap: gap.inRun,
      minWidth: 0,
      width: '100%',
    },
    tight: {
      marginTop: gap.inRun - gap.betweenRuns,
    },
    cards: {
      alignSelf: 'flex-start',
      maxWidth: bubbleWidth.assistant,
      width: '100%',
    },
  });
