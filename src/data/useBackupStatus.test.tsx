import { act, renderHook } from '@testing-library/react-native';

import { db } from '@/db/client';
import { pets, settings } from '@/db/schema';

import { setSetting } from './settings';
import { newPet, newVaccination } from './testHelpers';
import { useBackupStatus } from './useBackupStatus';

jest.mock('@/db/client', () => ({ db: jest.requireActual('@/data/testLive').createLiveTestDb() }));

describe('useBackupStatus', () => {
  beforeEach(() => {
    db.delete(pets).run();
    db.delete(settings).run();
  });

  it('counts a vaccination registered after the last backup while the hook stays mounted', async () => {
    const backupAt = '2026-11-05T12:00:00.000Z';
    const beforeBackup = '2026-11-01T10:00:00.000Z';
    const afterBackup = '2026-11-06T10:00:00.000Z';

    jest.useFakeTimers({ now: new Date(beforeBackup) });
    try {
      const pet = newPet(db);
      newVaccination(db, pet.id);
      setSetting(db, 'last_backup_at', backupAt);
      const { result } = await renderHook(() => useBackupStatus());
      expect(result.current.vaccinationsSince).toBe(0);

      await act(async () => {
        jest.setSystemTime(new Date(afterBackup));
        newVaccination(db, pet.id, 'Giárdia');
      });

      expect(result.current.vaccinationsSince).toBe(1);
      expect(result.current.counts.vaccinations).toBe(2);
    } finally {
      jest.useRealTimers();
    }
  });
});
