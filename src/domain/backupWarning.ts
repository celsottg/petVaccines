export interface BackupWarningInput {
  lastBackupAt: string | null;
  lastChangeAt: string | null;
  /** Local days since the last backup, or since the first record if there is no backup. */
  ageDays: number;
  warningDays: number;
}

/** After the warning period, warn only if some data has not been backed up. */
export function shouldWarnBackup({ lastBackupAt, lastChangeAt, ageDays, warningDays }: BackupWarningInput): boolean {
  if (ageDays <= warningDays) return false;
  if (lastBackupAt === null) return true;
  return lastChangeAt !== null && new Date(lastChangeAt).getTime() > new Date(lastBackupAt).getTime();
}
