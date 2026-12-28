export type BackupErrorCode =
  | 'invalid-format'
  | 'invalid-payload'
  | 'wrong-password'
  | 'file-too-large'
  | 'empty-file';

export class BackupError extends Error {
  readonly code: BackupErrorCode;

  constructor(code: BackupErrorCode, message: string) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
  }
}
