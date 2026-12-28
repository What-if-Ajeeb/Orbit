/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { BackupError } from '@/platform/backup/backup-errors';
import { EncryptedBackupGroup } from '@/features/settings/ui/EncryptedBackupGroup';

jest.setTimeout(30000);

const mockDb = {};
const mockCreateEncryptedBackup = jest.fn();
const mockDecodeImportedBackup = jest.fn();
const mockEncryptBackupPayload = jest.fn(async () => ({ encrypted: true }));
const mockFormatBackupSummary = jest.fn(() => '1 conversation, 2 messages');
const mockPickBackupFile = jest.fn();
const mockRestoreBackupPayload = jest.fn();
const mockShareBackupFile = jest.fn(async () => undefined);
const mockValidateBackupPassword = jest.fn((password: string) =>
  password.length < 8 ? 'Backup password must be at least 8 characters.' : null
);
const mockWriteBackupFile = jest.fn(async () => ({
  uri: 'file:///cache/backups/orbit-backup.orbitbackup',
  fileName: 'orbit-backup.orbitbackup',
  mimeType: 'application/octet-stream',
}));

jest.mock('expo-sqlite', () => ({
  useSQLiteContext: () => mockDb,
}));

jest.mock('@/platform/backup/backup-crypto', () => ({
  decryptBackupFile: jest.fn(),
  encryptBackupPayload: (...args: unknown[]) => mockEncryptBackupPayload(...args),
  validateBackupPassword: (password: string) => mockValidateBackupPassword(password),
}));

jest.mock('@/platform/backup/backup-format', () => ({
  serializeEncryptedBackup: (value: unknown) => JSON.stringify(value),
}));

jest.mock('@/platform/backup/backup-service', () => ({
  createEncryptedBackup: (...args: unknown[]) => mockCreateEncryptedBackup(...args),
  decodeImportedBackup: (...args: unknown[]) => mockDecodeImportedBackup(...args),
  formatBackupSummary: (...args: unknown[]) => mockFormatBackupSummary(...args),
  pickBackupFile: (...args: unknown[]) => mockPickBackupFile(...args),
  restoreBackupPayload: (...args: unknown[]) => mockRestoreBackupPayload(...args),
  shareBackupFile: (...args: unknown[]) => mockShareBackupFile(...args),
  writeBackupFile: (...args: unknown[]) => mockWriteBackupFile(...args),
}));

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, {
      glyphMap: { 'eye-outline': true, 'eye-off-outline': true },
    }),
  };
});

jest.mock('lucide-react-native', () => {
  const { View } = require('react-native');
  const Icon = () => <View />;

  return {
    ChevronRight: Icon,
    HardDrive: Icon,
    LockKeyhole: Icon,
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#000',
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f00',
    accentSoft: '#400',
    danger: '#f00',
    dangerSoft: '#400',
    success: '#0f0',
    successSoft: '#040',
    warning: '#fa0',
    warningSoft: '#440',
    inverse: '#fff',
    onInverse: '#000',
  };

  const glass = { border: '#333', fill: '#111' };

  return {
    useAppTheme: () => ({ colors, glass, isLight: false }),
    useStyles: (factory: (theme: { colors: typeof colors; glass: typeof glass }) => unknown) =>
      factory({ colors, glass }),
  };
});

const summary = {
  exportedAt: 1000,
  conversations: 1,
  messages: 2,
  tasks: 0,
  memories: 0,
  calendarEvents: 0,
};

async function renderGroup(
  overrides: Partial<React.ComponentProps<typeof EncryptedBackupGroup>> = {}
) {
  const props = {
    userId: 1,
    disabled: false,
    onBusyChange: jest.fn(),
    onFinished: jest.fn(),
    onError: jest.fn(),
    ...overrides,
  };

  const view = await render(<EncryptedBackupGroup {...props} />);
  return { props, view };
}

describe('Encrypted backup settings group', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('validates the export password before encrypting', async () => {
    const { props, view } = await renderGroup();

    await fireEvent.press(view.getByLabelText(/Export encrypted backup/));

    await fireEvent.changeText(view.getByLabelText('Backup password'), 'short');
    await fireEvent.changeText(view.getByLabelText('Confirm password'), 'short');

    await fireEvent.press(view.getByText('Encrypt & share'));

    expect(view.getByText('Backup password must be at least 8 characters.')).toBeTruthy();
    expect(mockCreateEncryptedBackup).not.toHaveBeenCalled();
    expect(props.onFinished).not.toHaveBeenCalled();
  });

  it('rejects mismatched export passwords', async () => {
    const { props, view } = await renderGroup();

    await fireEvent.press(view.getByLabelText(/Export encrypted backup/));
    await fireEvent.changeText(
      view.getByLabelText('Backup password'),
      'correct horse battery'
    );
    await fireEvent.changeText(view.getByLabelText('Confirm password'), 'something else');
    await fireEvent.press(view.getByText('Encrypt & share'));

    expect(view.getByText('Passwords do not match.')).toBeTruthy();
    expect(mockCreateEncryptedBackup).not.toHaveBeenCalled();
    expect(props.onFinished).not.toHaveBeenCalled();
  });

  it('exports and shares an encrypted backup file', async () => {
    mockCreateEncryptedBackup.mockResolvedValue({
      fileName: 'orbit-backup.orbitbackup',
      content: '{"encrypted":true}',
      summary,
    });
    const { props, view } = await renderGroup();

    await fireEvent.press(view.getByLabelText(/Export encrypted backup/));
    await fireEvent.changeText(
      view.getByLabelText('Backup password'),
      'correct horse battery'
    );
    await fireEvent.changeText(
      view.getByLabelText('Confirm password'),
      'correct horse battery'
    );
    await fireEvent.press(view.getByText('Encrypt & share'));

    await waitFor(() => expect(mockShareBackupFile).toHaveBeenCalledTimes(1));
    expect(mockCreateEncryptedBackup).toHaveBeenCalledWith(
      mockDb,
      1,
      'correct horse battery',
      expect.any(Function)
    );
    expect(mockWriteBackupFile).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: 'orbit-backup.orbitbackup' })
    );
    expect(props.onFinished).toHaveBeenCalledWith(
      'Encrypted backup created: 1 conversation, 2 messages.'
    );
    expect(props.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it('shows wrong-password errors without restoring data', async () => {
    mockPickBackupFile.mockResolvedValue('{"format":"orbit-encrypted-backup"}');
    mockDecodeImportedBackup.mockRejectedValue(
      new BackupError(
        'wrong-password',
        'The password is incorrect or the backup file is corrupted.'
      )
    );
    const { props, view } = await renderGroup();

    await fireEvent.press(view.getByLabelText(/Import encrypted backup/));
    await fireEvent.changeText(view.getByLabelText('Backup password'), 'wrong password');
    await fireEvent.press(view.getByText('Choose backup file'));

    await waitFor(() =>
      expect(
        view.getByText('The password is incorrect or the backup file is corrupted.')
      ).toBeTruthy()
    );
    expect(mockRestoreBackupPayload).not.toHaveBeenCalled();
    expect(props.onFinished).not.toHaveBeenCalled();
    expect(props.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it('asks for confirmation and restores the decrypted payload', async () => {
    const payload = { format: 'orbit-backup', version: 1, exportedAt: 1000, data: {} };
    mockPickBackupFile.mockResolvedValue('{"format":"orbit-encrypted-backup"}');
    mockDecodeImportedBackup.mockResolvedValue({ payload, summary });
    mockRestoreBackupPayload.mockResolvedValue(summary);
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      const restore = buttons?.find((button) => button.text === 'Restore');
      restore?.onPress?.();
    });
    const { props, view } = await renderGroup();

    await fireEvent.press(view.getByLabelText(/Import encrypted backup/));
    await fireEvent.changeText(
      view.getByLabelText('Backup password'),
      'correct horse battery'
    );
    await fireEvent.press(view.getByText('Choose backup file'));

    await waitFor(() =>
      expect(mockRestoreBackupPayload).toHaveBeenCalledWith(mockDb, 1, payload)
    );
    expect(Alert.alert).toHaveBeenCalledWith(
      'Replace current account data?',
      expect.stringContaining('Other accounts are not affected.'),
      expect.any(Array),
      expect.objectContaining({ cancelable: true })
    );
    expect(props.onFinished).toHaveBeenCalledWith(
      'Backup restored: 1 conversation, 2 messages.'
    );
    expect(props.onBusyChange).toHaveBeenLastCalledWith(false);
  });
});
