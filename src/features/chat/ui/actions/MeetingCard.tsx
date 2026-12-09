import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import type { AgentActionRecord } from '@/engine/agent-actions/types';
import { radius, spacing } from '@/shared/theme/theme';

import { ApprovalCardNote } from './ApprovalCardNote';

type Props = {
  action: AgentActionRecord;
  busy: string | null;
  error: string | null;
  onAddToCalendar: () => void;
  onEdit: (payload: Record<string, unknown>) => void;
  onOpenDetails: () => void;
};

type MeetingPayload = {
  title: string;
  start: string;
  end: string;
  location: string;
  notes: string;
};

type MeetingResult = {
  eventId: string;
  whenLabel: string;
  title: string;
  location: string;
  notes: string;
};

type EditorState = {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  notes: string;
};

function text(value: unknown, max = 5_000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function meetingPayload(payload: Record<string, unknown>): MeetingPayload {
  return {
    title: text(payload.title, 200) || text(payload.summary, 200),
    start: text(payload.start, 100),
    end: text(payload.end, 100),
    location: text(payload.location, 500),
    notes: text(payload.notes, 5_000) || text(payload.description, 5_000),
  };
}

function meetingResult(result: string | null): MeetingResult {
  try {
    const parsed = JSON.parse(result ?? '') as {
      event?: {
        id?: unknown;
        when_label?: unknown;
        title?: unknown;
        location?: unknown;
        notes?: unknown;
      };
    };
    const event = parsed.event;

    return {
      eventId: text(event?.id, 200),
      whenLabel: text(event?.when_label, 200),
      title: text(event?.title, 200),
      location: text(event?.location, 500),
      notes: text(event?.notes, 5_000),
    };
  } catch {
    return { eventId: '', whenLabel: '', title: '', location: '', notes: '' };
  }
}

function parseDate(value: string): Date | null {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatDate(value: string): string {
  const date = parseDate(value);

  if (!date) {
    return value || 'Not set';
  }

  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatTime(value: string): string {
  const date = parseDate(value);

  if (!date) {
    return value || 'Not set';
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function formatDuration(start: string, end: string): string {
  const startDate = parseDate(start);
  const endDate = parseDate(end);

  if (!startDate || !endDate || endDate <= startDate) {
    return '';
  }

  const minutes = Math.round((endDate.getTime() - startDate.getTime()) / 60_000);

  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

function localDateInput(value: string): string {
  const date = parseDate(value);

  if (!date) {
    return '';
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function localTimeInput(value: string): string {
  const date = parseDate(value);

  if (!date) {
    return '';
  }

  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function combineDateAndTime(dateKey: string, timeKey: string): string | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  const time = /^(\d{1,2}):(\d{2})$/.exec(timeKey.trim());

  if (!date || !time) {
    return null;
  }

  const value = new Date(
    Number(date[1]),
    Number(date[2]) - 1,
    Number(date[3]),
    Number(time[1]),
    Number(time[2]),
    0,
    0
  );

  return Number.isNaN(value.getTime()) ? null : value.toISOString();
}

function inviteText(meeting: MeetingPayload, result: MeetingResult): string {
  const title = result.title || meeting.title || 'Meeting';
  const when = result.whenLabel || `${formatDate(meeting.start)} · ${formatTime(meeting.start)}`;
  const location = result.location || meeting.location;
  const notes = result.notes || meeting.notes;
  const id = result.eventId;

  return [
    title,
    when,
    location ? `Location: ${location}` : '',
    notes ? `Notes: ${notes}` : '',
    id ? `Meeting ID: ${id}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function firstUrl(...values: string[]): string | null {
  for (const value of values) {
    const match = value.match(/https?:\/\/[^\s,;]+/i);
    if (match?.[0]) {
      return match[0].replace(/[).]+$/, '');
    }
  }

  return null;
}

export function MeetingCard({
  action,
  busy,
  error,
  onAddToCalendar,
  onEdit,
  onOpenDetails,
}: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();
  const meeting = meetingPayload(action.payload);
  const result = meetingResult(action.result);
  const completed = action.status === 'completed';
  const executing = action.status === 'executing' || busy === 'adding';
  const canConfirm =
    action.status === 'draft' ||
    action.status === 'approved' ||
    action.status === 'awaiting_approval';
  const [editorVisible, setEditorVisible] = useState(false);
  const [editor, setEditor] = useState<EditorState>({
    title: '',
    date: '',
    startTime: '',
    endTime: '',
    location: '',
    notes: '',
  });
  const [editorError, setEditorError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  function openEditor() {
    setEditor({
      title: meeting.title,
      date: localDateInput(meeting.start),
      startTime: localTimeInput(meeting.start),
      endTime: localTimeInput(meeting.end),
      location: meeting.location,
      notes: meeting.notes,
    });
    setEditorError(null);
    setEditorVisible(true);
  }

  function saveEditor() {
    const title = editor.title.trim();
    const start = combineDateAndTime(editor.date, editor.startTime);
    const end = combineDateAndTime(editor.date, editor.endTime);

    if (!title) {
      setEditorError('Add a meeting title.');
      return;
    }
    if (!start || !end) {
      setEditorError('Use a valid date (YYYY-MM-DD) and times (HH:MM).');
      return;
    }
    if (new Date(end) <= new Date(start)) {
      setEditorError('The end time must be after the start time.');
      return;
    }

    onEdit({
      title,
      start,
      end,
      ...(editor.location.trim() ? { location: editor.location.trim() } : {}),
      ...(editor.notes.trim() ? { notes: editor.notes.trim() } : {}),
    });
    setEditorVisible(false);
  }

  async function copyInvite() {
    await Clipboard.setStringAsync(inviteText(meeting, result));
    setCopied(true);
  }

  function joinMeeting() {
    const url = firstUrl(result.location, result.notes, meeting.location, meeting.notes);

    if (url) {
      void Linking.openURL(url).catch(() =>
        Alert.alert('Could not open the meeting link', 'Copy the invite instead.')
      );
      return;
    }

    void Clipboard.setStringAsync(inviteText(meeting, result));
    Alert.alert(
      'No join link yet',
      'This meeting has no video link. Orbit copied the invite details instead.'
    );
  }

  function openCalendar() {
    router.push({
      pathname: '/calendar',
      params: result.eventId ? { eventId: result.eventId } : {},
    });
  }

  return (
    <View
      accessibilityLabel={`Meeting card: ${meeting.title || 'Meeting'}`}
      accessibilityRole="summary"
      style={styles.card}
    >
      <View style={styles.header}>
        <View style={styles.icon}>
          <Ionicons name="calendar-outline" size={18} color={colors.accent} />
        </View>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>MEETING</Text>
          <Text numberOfLines={2} style={styles.headerTitle}>
            {meeting.title || 'Meeting'}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Open full action details"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onOpenDetails}
          style={styles.moreButton}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={colors.textFaint} />
        </Pressable>
      </View>

      <View style={styles.details}>
        <DetailRow label="Title" value={meeting.title || 'Meeting'} />
        <DetailRow label="Date" value={formatDate(meeting.start)} />
        <DetailRow
          label="Time"
          value={
            meeting.end
              ? `${formatTime(meeting.start)} – ${formatTime(meeting.end)}`
              : formatTime(meeting.start)
          }
          hint={formatDuration(meeting.start, meeting.end)}
        />
        <DetailRow label="Location" value={meeting.location || '—'} />
        <DetailRow label="Notes" value={meeting.notes || '—'} />
      </View>

      {completed ? (
        <View style={styles.successBox}>
          <View style={styles.successTitleRow}>
            <Ionicons name="checkmark-circle" size={18} color={colors.success} />
            <Text style={styles.successTitle}>Meeting added to your calendar!</Text>
          </View>
          <Pressable
            accessibilityLabel="Copy meeting ID"
            accessibilityRole="button"
            onPress={() => void copyInvite()}
            style={({ pressed }) => [styles.idRow, pressed && styles.pressed]}
          >
            <Text style={styles.idLabel}>Meeting ID</Text>
            <Text numberOfLines={1} style={styles.idValue}>
              {result.eventId || action.id}
            </Text>
            <Ionicons
              name={copied ? 'checkmark' : 'copy-outline'}
              size={14}
              color={colors.textMuted}
            />
          </Pressable>

          <View style={styles.successActions}>
            <Pressable
              accessibilityLabel="Join meeting"
              accessibilityRole="button"
              onPress={joinMeeting}
              style={({ pressed }) => [styles.pillButton, pressed && styles.pressed]}
            >
              <Ionicons name="videocam-outline" size={15} color={colors.text} />
              <Text style={styles.pillText}>Join Meeting</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="View in calendar"
              accessibilityRole="button"
              onPress={openCalendar}
              style={({ pressed }) => [styles.pillButton, pressed && styles.pressed]}
            >
              <Ionicons name="calendar-outline" size={15} color={colors.text} />
              <Text style={styles.pillText}>View in Calendar</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Copy meeting invite"
              accessibilityRole="button"
              onPress={() => void copyInvite()}
              style={({ pressed }) => [styles.pillButton, pressed && styles.pressed]}
            >
              <Ionicons name="copy-outline" size={15} color={colors.text} />
              <Text style={styles.pillText}>{copied ? 'Copied' : 'Copy Invite'}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {!completed && (action.status === 'rejected' || action.status === 'cancelled') ? (
        <View style={styles.noteBox}>
          <Ionicons name="information-circle-outline" size={15} color={colors.textMuted} />
          <Text style={styles.noteText}>Nothing was added to your calendar.</Text>
        </View>
      ) : null}

      {!completed && action.status === 'failed' ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
          <Text style={styles.errorText}>
            {action.error || 'The meeting could not be added.'}
          </Text>
        </View>
      ) : null}

      {!completed && error ? (
        <View style={styles.errorBox}>
          <Ionicons name="warning-outline" size={15} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {!completed && canConfirm ? (
        <View style={styles.actions}>
          <Pressable
            accessibilityLabel="Edit meeting details"
            accessibilityRole="button"
            disabled={busy !== null}
            onPress={openEditor}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            {busy === 'editing' ? (
              <ActivityIndicator color={colors.text} size="small" />
            ) : (
              <>
                <Ionicons name="create-outline" size={16} color={colors.text} />
                <Text style={styles.secondaryText}>Edit</Text>
              </>
            )}
          </Pressable>
          <Pressable
            accessibilityLabel="Add meeting to calendar"
            accessibilityRole="button"
            disabled={busy !== null || executing}
            onPress={onAddToCalendar}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
              (busy !== null || executing) && styles.disabled,
            ]}
          >
            {executing ? (
              <ActivityIndicator color={colors.onInverse} size="small" />
            ) : (
              <>
                <Ionicons name="checkmark" size={17} color={colors.onInverse} />
                <Text style={styles.primaryText}>Add to Calendar</Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}

      {!completed && !canConfirm && action.status !== 'failed' ? (
        <View style={styles.noteBox}>
          <Ionicons name="time-outline" size={15} color={colors.textMuted} />
          <Text style={styles.noteText}>
            {action.status === 'executing'
              ? 'Adding this meeting to your calendar…'
              : 'This meeting card is no longer active.'}
          </Text>
        </View>
      ) : null}

      <Modal
        animationType="slide"
        onRequestClose={() => setEditorVisible(false)}
        transparent
        visible={editorVisible}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={styles.modalTitle}>
                Edit meeting
              </Text>
              <Pressable
                accessibilityLabel="Close meeting editor"
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => setEditorVisible(false)}
              >
                <Ionicons name="close" size={20} color={colors.textMuted} />
              </Pressable>
            </View>
            <Text style={styles.modalCopy}>
              Saving changes resets approval, so review the updated details before adding it.
            </Text>
            <ScrollView
              contentContainerStyle={styles.form}
              keyboardShouldPersistTaps="handled"
              style={styles.formScroll}
            >
              <Field
                label="Title"
                onChangeText={(title) => setEditor((current) => ({ ...current, title }))}
                placeholder="Meeting title"
                value={editor.title}
              />
              <Field
                label="Date"
                onChangeText={(date) => setEditor((current) => ({ ...current, date }))}
                placeholder="YYYY-MM-DD"
                value={editor.date}
              />
              <View style={styles.timeRow}>
                <View style={styles.timeField}>
                  <Field
                    label="Start"
                    onChangeText={(startTime) =>
                      setEditor((current) => ({ ...current, startTime }))
                    }
                    placeholder="HH:MM"
                    value={editor.startTime}
                  />
                </View>
                <View style={styles.timeField}>
                  <Field
                    label="End"
                    onChangeText={(endTime) => setEditor((current) => ({ ...current, endTime }))}
                    placeholder="HH:MM"
                    value={editor.endTime}
                  />
                </View>
              </View>
              <Field
                label="Location"
                onChangeText={(location) => setEditor((current) => ({ ...current, location }))}
                placeholder="Room, address or video link"
                value={editor.location}
              />
              <Field
                label="Notes"
                multiline
                onChangeText={(notes) => setEditor((current) => ({ ...current, notes }))}
                placeholder="Agenda or context"
                value={editor.notes}
              />
              {editorError ? <Text style={styles.formError}>{editorError}</Text> : null}
            </ScrollView>
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setEditorVisible(false)}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={saveEditor}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.primaryText}>Save changes</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <ApprovalCardNote />
    </View>
  );
}

function DetailRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>
        {value}
        {hint ? <Text style={styles.detailHint}> ({hint})</Text> : null}
      </Text>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  multiline?: boolean;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        style={[styles.input, multiline && styles.inputMultiline]}
        value={value}
      />
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    card: {
      alignSelf: 'stretch',
      maxWidth: 440,
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      padding: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    icon: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.accentSoft,
    },
    headerCopy: {
      flex: 1,
      gap: 1,
    },
    eyebrow: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1.2,
    },
    headerTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 20,
    },
    moreButton: {
      padding: 4,
    },
    details: {
      gap: 7,
      paddingVertical: 2,
    },
    detailRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    detailLabel: {
      width: 70,
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    detailValue: {
      flex: 1,
      color: colors.text,
      fontSize: 13,
      lineHeight: 18,
    },
    detailHint: {
      color: colors.textMuted,
    },
    actions: {
      flexDirection: 'row',
      gap: spacing.xs,
      paddingTop: 2,
    },
    secondaryButton: {
      minHeight: 42,
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.sm,
    },
    secondaryText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    primaryButton: {
      minHeight: 42,
      flex: 1.45,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.inverse,
      paddingHorizontal: spacing.sm,
    },
    primaryText: {
      color: colors.onInverse,
      fontSize: 13,
      fontWeight: '700',
    },
    disabled: {
      opacity: 0.6,
    },
    pressed: {
      opacity: 0.78,
    },
    successBox: {
      gap: spacing.sm,
      borderRadius: radius.sm,
      backgroundColor: colors.successSoft,
      padding: spacing.sm,
    },
    successTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    successTitle: {
      flex: 1,
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
      lineHeight: 18,
    },
    idRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    idLabel: {
      color: colors.textMuted,
      fontSize: 12,
    },
    idValue: {
      flex: 1,
      color: colors.text,
      fontFamily: 'monospace',
      fontSize: 12,
    },
    successActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    pillButton: {
      minHeight: 34,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
    },
    pillText: {
      color: colors.text,
      fontSize: 11,
      fontWeight: '600',
    },
    noteBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    noteText: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.dangerSoft,
      padding: spacing.sm,
    },
    errorText: {
      flex: 1,
      color: colors.danger,
      fontSize: 12,
      lineHeight: 17,
    },
    modalBackdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
    },
    modalCard: {
      maxHeight: '90%',
      gap: spacing.sm,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      backgroundColor: colors.surface,
      padding: spacing.md,
      paddingBottom: spacing.lg,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    modalTitle: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
    },
    modalCopy: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    formScroll: {
      flexShrink: 1,
    },
    form: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    field: {
      gap: 4,
    },
    fieldLabel: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
    },
    input: {
      minHeight: 40,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      color: colors.text,
      fontSize: 14,
      paddingHorizontal: spacing.sm,
      paddingVertical: 8,
    },
    inputMultiline: {
      minHeight: 72,
      textAlignVertical: 'top',
    },
    timeRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    timeField: {
      flex: 1,
    },
    formError: {
      color: colors.danger,
      fontSize: 12,
      lineHeight: 17,
    },
    modalActions: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
  });
