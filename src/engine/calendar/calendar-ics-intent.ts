/**
 * Pure helpers shared by the chat attachment picker, the agent controller and
 * the local fallback. Keeping them free of native imports lets the intent
 * router load them on every turn without touching the notification or file
 * modules.
 */

const ICS_MIME_TYPES = new Set(['text/calendar', 'application/ics']);

export function isIcsMimeType(mimeType: string | null | undefined): boolean {
  const value = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  return ICS_MIME_TYPES.has(value);
}

export function isIcsFileName(name: string | null | undefined): boolean {
  return /\.ics$/i.test((name ?? '').trim());
}

export function isCalendarIcsAttachment(attachment: {
  name: string;
  mimeType: string;
}): boolean {
  return isIcsMimeType(attachment.mimeType) || isIcsFileName(attachment.name);
}

/**
 * True when a message asks to add the attached calendar file. An attachment-only
 * message is treated as an import because attaching an ICS file is already the
 * user's intent.
 */
export function isCalendarImportIntent(text: string): boolean {
  const value = text.replace(/\s+/g, ' ').trim();

  if (!value) {
    return true;
  }

  // A message built from an attachment with no typed text is attachment-only.
  if (/^\[Attached document:/i.test(value)) {
    return true;
  }

  if (/\b(?:import|ingest)\b/i.test(value)) {
    return true;
  }

  const calendarSubject = /\b(?:calendar|events?|meetings?|appointments?|ics|ical)\b/i.test(
    value
  );
  const addVerb = /\b(?:add|merge|load|daal(?:o|do|de)?|daal\s+do|add\s+kar(?:o|do)?)\b/i.test(
    value
  );

  if (calendarSubject && addVerb) {
    return true;
  }

  // "ye file add kar do" is unambiguous when an ICS attachment is present.
  return (
    /\b(?:file|attachment)\b/i.test(value) &&
    /\b(?:import|add|merge|load|daal(?:o|do|de)?)\b/i.test(value)
  );
}

/** True when the user wants a shareable calendar file. */
export function isCalendarExportIntent(text: string): boolean {
  const value = text.replace(/\s+/g, ' ').trim();

  if (!value) {
    return false;
  }

  // An attachment-only message is an import, never an export request.
  if (/^\[Attached document:/i.test(value)) {
    return false;
  }

  const calendarSubject = /\b(?:calendar|events?|ics|ical)\b/i.test(value);

  if (
    calendarSubject &&
    /\b(?:export|download|backup|save|share)\b/i.test(value)
  ) {
    return true;
  }

  if (
    /\b(?:calendar|events?)\b/i.test(value) &&
    /\b(?:ics|ical|file)\b/i.test(value) &&
    /\b(?:bana(?:o|do)?|nikal(?:o|do)?|de(?:do)?|share)\b/i.test(value)
  ) {
    return true;
  }

  return (
    /\b(?:ics|ical)\b/i.test(value) &&
    /\b(?:bana(?:o|do)?|export|download|nikal(?:o|do)?|share)\b/i.test(value)
  );
}
