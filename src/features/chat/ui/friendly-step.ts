/**
 * Turns a tool name into a calm, human step. Never returns the tool name itself:
 * the person sees what is being done, not the machinery.
 */
const STEPS: readonly [RegExp, string][] = [
  [/^(untrusted_content_check|sensitive_check)/, 'Checking what it can trust'],
  [/^(json_transform|table_summarize|dedupe_compare|date_time_math)/, 'Working through your data'],
  [/^outbound_hold/, 'Holding a message'],
  [/^task_wait/, 'Waiting for the task'],
  [/^ask_user/, 'Asking you'],
  [/^(send_email|email_|gmail_)/, 'Drafting the email'],
  [/^calendar_/, 'Checking your calendar'],
  [/^(create_task|update_task|complete_task|list_tasks|delete_task)/, 'Updating your tasks'],
  [/^(web_search|search_web)/, 'Searching the web'],
  [/^artifact_/, 'Writing the document'],
  [/^memory_/, 'Noting that for later'],
  [/^(channels_|channel_)/, 'Checking your channels'],
  [/^(file_|read_file|search_files|fs__|sandbox_)/, 'Reading your files'],
  [/^skill_propose/, 'Preparing a skill for your approval'],
  [/^(delegate_task|skill_)/, 'Working through the steps'],
];

export function friendlyStepLabel(toolName?: string | null): string {
  const name = (toolName ?? '').trim();

  if (!name) {
    return 'Working on it…';
  }

  for (const [pattern, label] of STEPS) {
    if (pattern.test(name)) {
      return label;
    }
  }

  return 'Working on it…';
}
