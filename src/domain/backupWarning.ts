import { diffDays, todayLocal, type IsoDate } from './dates';

/** Whole local calendar days from an instant to `today`. */
export function backupAgeDays(instant: string, today: IsoDate): number {
  return diffDays(today, todayLocal(new Date(instant)));
}

export interface BackupWarningInput {
  lastBackupAt: string | null;
  lastChangeAt: string | null;
  /** Earliest creation instant among the records; used when there was never a backup. */
  firstRecordAt: string | null;
  today: IsoDate;
  warningDays: number;
}

/**
 * The backup is stale when more than `warningDays` local days have passed since
 * the last backup (or since the first record, if there never was one) AND
 * something changed after that backup.
 */
export function shouldWarnBackup({ lastBackupAt, lastChangeAt, firstRecordAt, today, warningDays }: BackupWarningInput): boolean {
  if (lastBackupAt === null) {
    // Without a backup, any record is unsaved data.
    return firstRecordAt !== null && backupAgeDays(firstRecordAt, today) > warningDays;
  }
  if (backupAgeDays(lastBackupAt, today) <= warningDays) return false;
  return lastChangeAt !== null && new Date(lastChangeAt).getTime() > new Date(lastBackupAt).getTime();
}
