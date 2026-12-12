import { shouldWarnBackup } from './backupWarning';

const backup = {
  lastBackupAt: '2026-10-27T12:00:00Z',
  lastChangeAt: '2026-11-10T12:00:00Z',
  ageDays: 16,
  warningDays: 14,
};

describe('shouldWarnBackup', () => {
  it('warns when the backup is old and something changed since', () => {
    expect(shouldWarnBackup(backup)).toBe(true);
  });

  it.each([null, '2026-10-20T12:00:00Z', backup.lastBackupAt])(
    'does not warn without a change strictly after the backup (last change %s)',
    (lastChangeAt) => {
      expect(shouldWarnBackup({ ...backup, lastChangeAt })).toBe(false);
    },
  );

  it.each([
    [10, false],
    [14, false],
    [15, true],
  ] as const)('checks the threshold for a backup made %i days ago', (ageDays, expected) => {
    expect(shouldWarnBackup({ ...backup, ageDays })).toBe(expected);
  });

  it.each([
    [7, false],
    [14, false],
    [15, true],
  ] as const)('checks the threshold for a first record created %i days ago without a backup', (ageDays, expected) => {
    expect(shouldWarnBackup({ ...backup, lastBackupAt: null, lastChangeAt: null, ageDays })).toBe(expected);
  });
});
