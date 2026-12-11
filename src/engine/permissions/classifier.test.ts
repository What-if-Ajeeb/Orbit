import { describe, expect, it } from 'vitest';

import { classifyToolAction, fingerprintForV2 } from '@/engine/permissions/classifier';
import type { AgentIdentity } from '@/engine/permissions/types';

const AGENT: AgentIdentity = {
  id: 'research',
  name: 'Research Agent',
  role: 'specialist',
  description: 'Reads connected sources.',
  icon: 'search',
};

function classify(toolName: string) {
  return classifyToolAction({
    toolName,
    args: { query: 'release notes' },
    agent: AGENT,
    projectId: 'project-1',
    projectLabel: 'Orbit',
  });
}

describe('demand plugin tool classification', () => {
  it('keeps discovery read-only and auto-approved', () => {
    const action = classify('orbit_plugin_discover');

    expect(action.risk).toBe('low');
    expect(action.autoApprove).toBe(true);
    expect(action.metadata).toMatchObject({ pluginDemand: true });
  });

  it('lets the plugin approval dialog decide installation and grants', () => {
    const action = classify('orbit_plugin_request');

    expect(action.risk).toBe('medium');
    expect(action.autoApprove).toBe(true);
    expect(action.metadata).toMatchObject({ pluginDemand: true, approvalGated: true });
  });
});

describe('artifact permission classification', () => {
  it('keeps artifact append local, low-risk and auto-approved', () => {
    const action = classifyArgs('artifact_append', { id: 'art_1', content: 'more' });

    expect(action.risk).toBe('low');
    expect(action.autoApprove).toBe(true);
    expect(action.category).toBe('database_operations');
    expect(action.actions).toContain('Append content to art_1');
    expect(action.metadata).toMatchObject({ localOnly: true, noNetwork: true });
  });
});

describe('calendar permission classification', () => {
  it('keeps local calendar reads and writes low-risk and auto-approved', () => {
    const search = classifyArgs('calendar_search', { from: '2026-01-01T00:00:00Z' });
    const create = classifyArgs('calendar_create', {
      title: 'Team standup',
      start: '2026-01-02T09:00:00',
    });
    const update = classifyArgs('calendar_update', {
      eventId: 'evt_1',
      start: '2026-01-02T10:00:00',
    });

    for (const action of [search, create, update]) {
      expect(action.risk).toBe('low');
      expect(action.autoApprove).toBe(true);
      expect(action.category).toBe('database_operations');
      expect(action.metadata).toMatchObject({ localOnly: true, noNetwork: true });
    }
  });

  it('requires fresh approval for local calendar deletion and never saves it', () => {
    const action = classifyArgs('calendar_delete', { eventId: 'evt_1' });

    expect(action.risk).toBe('high');
    expect(action.freshConfirmation).toBe(true);
    expect(action.allowAlways).toBe(false);
    expect(action.target.label).toBe('Orbit Calendar');
    expect(action.metadata).toMatchObject({ destructive: true, localOnly: true });
    expect(action.actions.join(' ')).toContain('Delete event evt_1');
  });
});

describe('agent action proposal permission classification', () => {
  it('keeps approval card preparation local, low-risk and auto-approved', () => {
    const action = classifyArgs('agent_action_propose', {
      kind: 'calendar',
      payload: {
        title: 'Meeting',
        start: '2026-12-06T12:00:00Z',
        end: '2026-12-06T13:00:00Z',
      },
    });

    expect(action.risk).toBe('low');
    expect(action.autoApprove).toBe(true);
    expect(action.category).toBe('database_operations');
    expect(action.metadata).toMatchObject({ localOnly: true, noNetwork: true, sideEffect: 'local_draft' });
    expect(action.actions.join(' ')).toContain('approval draft');
  });
});

describe('Google permission classification', () => {
  it('requires explicit approval for content reads', () => {
    const action = classify('google_gmail_read');

    expect(action.risk).toBe('medium');
    expect(action.autoApprove).toBe(false);
    expect(action.metadata).toMatchObject({ connection: 'google', sensitive: true });
  });

  it('requires explicit approval for writes', () => {
    const action = classify('google_drive_trash');

    expect(action.risk).toBe('high');
    expect(action.autoApprove).toBe(false);
  });

  it('binds saved approvals to the connected account', () => {
    const first = classifyToolAction({
      toolName: 'google_gmail_read',
      args: { messageId: 'message-1' },
      agent: AGENT,
      projectId: 'project-1',
      projectLabel: 'Orbit',
      accountKey: 'gmail:one@example.com',
    });
    const second = classifyToolAction({
      toolName: 'google_gmail_read',
      args: { messageId: 'message-1' },
      agent: AGENT,
      projectId: 'project-1',
      projectLabel: 'Orbit',
      accountKey: 'gmail:two@example.com',
    });

    expect(first.scopeKey).not.toBe(second.scopeKey);
    expect(first.target.detail).toBe('gmail:one@example.com');
    expect(second.target.detail).toBe('gmail:two@example.com');
  });

  it('never saves an approval when the connected account is unknown', () => {
    const action = classify('google_gmail_read');

    expect(action.freshConfirmation).toBe(true);
    expect(action.allowAlways).toBe(false);
    expect(action.narrowable).toBe(false);
  });
});

describe('Slack permission classification', () => {
  it('requires explicit approval for public channel metadata reads', () => {
    const action = classify('slack_channels_list');

    expect(action.risk).toBe('medium');
    expect(action.autoApprove).toBe(false);
    expect(action.category).toBe('external_api');
    expect(action.metadata).toMatchObject({ connection: 'slack', sensitive: true });
    expect(action.scopeKey).toContain('slack:');
  });
});

describe('sandbox file tool classification', () => {
  it('classifies the mediated write as a fresh file write', () => {
    const action = classifyArgs(
      'plugin__orbit_builtin_sandbox__sandbox_write_file',
      { path: 'orbit/note.txt', content: 'hello' }
    );

    expect(action.category).toBe('file_write');
    expect(action.risk).toBe('medium');
    expect(action.freshConfirmation).toBe(true);
    expect(action.allowAlways).toBe(false);
    expect(action.metadata).toMatchObject({ sandbox: true, operation: 'file.write' });
  });

  it('classifies list, stat and search as sandbox file reads', () => {
    for (const toolName of [
      'sandbox_list_files',
      'sandbox_stat_file',
      'sandbox_search_files',
    ]) {
      const action = classifyArgs(toolName, { path: 'orbit/notes', query: 'todo' });

      expect(action.category).toBe('file_read');
      expect(action.risk).toBe('low');
      expect(action.metadata).toMatchObject({ sandbox: true });
    }
  });
});

function classifyArgs(toolName: string, args: Record<string, unknown>) {
  return classifyToolAction({
    toolName,
    args,
    agent: AGENT,
    projectId: 'project-1',
    projectLabel: 'Orbit',
    accountKey: 'gmail:test@example.com',
  });
}

describe('agent safety risk taxonomy', () => {
  it('does not promote email reads to critical', () => {
    const read = classifyArgs('google_gmail_search', { query: 'in:inbox' });
    const readEmail = classifyArgs('read_email', { id: 'message-1' });

    expect(read.risk).toBe('medium');
    expect(read.freshConfirmation).toBe(false);
    expect(readEmail.risk).not.toBe('critical');
  });

  it('always requires fresh confirmation for external sending', () => {
    const action = classifyArgs('google_gmail_send', {
      to: 'someone@example.com',
      subject: 'Hello',
      body: 'Drafted by an agent',
    });

    expect(action.risk).toBe('critical');
    expect(action.freshConfirmation).toBe(true);
    expect(action.allowAlways).toBe(false);
    expect(action.external).toBe(true);
    expect(action.reversible).toBe(false);
    expect(action.target.label).toBe('someone@example.com');
    expect(action.actions.join(' ')).toContain('Drafted by an agent');
    expect(action.consequences.join(' ')).toMatch(/leave this device/);
  });

  it('requires fresh confirmation for payments and permanent deletion', () => {
    const payment = classifyArgs('payment_send', { amount: 25, currency: 'USD', recipient: 'Shop' });
    const deletion = classifyArgs('purge_account_data', { permanent: true, id: 'account-7' });

    expect(payment.risk).toBe('critical');
    expect(payment.freshConfirmation).toBe(true);
    expect(payment.target.detail).toContain('25 USD');
    expect(deletion.risk).toBe('critical');
    expect(deletion.reversible).toBe(false);
    expect(deletion.target.label).toBe('account-7');
  });

  it('treats local hard task deletion as permanent and critical', () => {
    const action = classifyArgs('delete_task', { task_id: 42 });

    expect(action.risk).toBe('critical');
    expect(action.freshConfirmation).toBe(true);
    expect(action.allowAlways).toBe(false);
  });

  it('keeps reversible file operations scoped and narrowable', () => {
    const trash = classifyArgs('file_trash', { path: '/documents/report.md' });
    const restore = classifyArgs('file_restore', { trash_id: 'trash_1' });

    expect(trash.risk).toBe('high');
    expect(trash.reversible).toBe(true);
    expect(trash.narrowable).toBe(true);
    expect(trash.allowAlways).toBe(false);
    expect(restore.risk).toBe('medium');
    expect(restore.narrowable).toBe(true);
    expect(restore.reversible).toBe(true);
  });
});

describe('approval fingerprints', () => {
  it('keeps v1 truncation for compatibility but hashes the full input in v2', () => {
    const prefix = 'x'.repeat(8_100);
    const first = classifyArgs('file_read', { path: 'orbit/note.txt', blob: `${prefix}A` });
    const second = classifyArgs('file_read', { path: 'orbit/note.txt', blob: `${prefix}B` });

    expect(first.fingerprint).toBe(second.fingerprint);
    expect(first.fingerprintV2).toMatch(/^[0-9a-f]{64}$/);
    expect(first.fingerprintV2).not.toBe(second.fingerprintV2);
  });

  it('includes the active policy version in v2', () => {
    const input = {
      toolName: 'file_read',
      args: { path: 'orbit/note.txt' },
      agent: AGENT,
      projectId: 'project-1',
      projectLabel: 'Orbit',
    };

    expect(fingerprintForV2(input, 'file_read:orbit/note.txt', 'policy-a')).not.toBe(
      fingerprintForV2(input, 'file_read:orbit/note.txt', 'policy-b')
    );
  });
});
