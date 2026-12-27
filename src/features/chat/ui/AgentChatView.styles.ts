import { StyleSheet } from 'react-native';

import type { AppTheme } from '@/shared/theme/context';
import { fonts, layout, radius, spacing } from '@/shared/theme/theme';

import { column, gap, space } from './thread/layout';

export const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    flex: {
      flex: 1,
    },
    contentWide: {
      width: '100%',
      maxWidth: layout.contentMaxWidth,
      alignSelf: 'center',
    },
    headerBanners: {
      paddingHorizontal: spacing.md,
    },
    menuBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(20, 20, 19, 0.28)',
      alignItems: 'flex-end',
      justifyContent: 'flex-start',
      paddingTop: 72,
      paddingRight: spacing.md,
    },
    menuCard: {
      minWidth: 220,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: 6,
      gap: 2,
    },
    menuItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 10,
      borderRadius: radius.sm,
    },
    menuText: {
      color: colors.text,
      fontSize: 14,
    },
    menuItemDisabled: {
      opacity: 0.5,
    },
    modeBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      paddingVertical: spacing.sm + 2,
      paddingHorizontal: spacing.md,
      marginTop: spacing.sm,
    },
    modeBannerText: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    listWrap: {
      flex: 1,
      minHeight: 0,
      minWidth: 0,
    },
    buddyOverlay: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: spacing.sm,
      paddingHorizontal: spacing.md,
      zIndex: 10,
    },
    messageContent: {
      width: '100%',
      flexGrow: 1,
      paddingHorizontal: column.phoneGutter,
      paddingTop: space.lg,
      paddingBottom: space.lg,
      gap: gap.betweenRuns,
    },
    landscapeMessageContent: {
      paddingHorizontal: column.phoneGutter,
      paddingTop: space.sm,
      paddingBottom: space.md,
      gap: gap.betweenRuns,
    },
    loading: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    loadingText: {
      color: colors.textMuted,
      fontSize: 14,
    },
    empty: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xl,
      gap: spacing.sm,
    },
    emptyIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 28,
      fontWeight: '600',
      letterSpacing: -0.3,
      textAlign: 'center',
      marginTop: spacing.md,
    },
    emptyText: {
      color: colors.textMuted,
      fontSize: 15,
      lineHeight: 22,
      textAlign: 'center',
      maxWidth: 330,
    },
    composerWrap: {
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      flexShrink: 0,
      paddingHorizontal: spacing.md,
      paddingTop: 4,
      gap: 4,
    },
    landscapeComposer: {
      paddingHorizontal: spacing.sm,
      paddingTop: 2,
      gap: 2,
    },
    taskBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    buddyNotice: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
      borderRadius: radius.md,
      borderWidth: 1,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    buddyNoticeText: {
      color: colors.accent,
      fontSize: 12,
      lineHeight: 16,
    },
    taskCopy: {
      flex: 1,
      gap: 2,
    },
    taskTitle: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    taskReason: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 15,
    },
    stoppedBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    stoppedText: {
      flex: 1,
      color: colors.danger,
      fontSize: 11,
      lineHeight: 15,
    },
    resumeButton: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
    },
    resumeText: {
      color: colors.accent,
      fontSize: 11,
      fontWeight: '700',
    },
    pressed: {
      opacity: 0.8,
    },
  });
