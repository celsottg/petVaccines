import { renderRouter, screen } from 'expo-router/testing-library';

import NewVaccinationScreen from '@/app/vaccinations/new';
import { newPet } from '@/data/testHelpers';
import { createVaccination } from '@/data/vaccinations';
import { db } from '@/db/client';
import { pets } from '@/db/schema';
import { addDays, todayLocal } from '@/domain/dates';
import { formatBrDate } from '@/domain/dateInput';

jest.mock('@/db/client', () => ({ db: jest.requireActual('@/data/testLive').createLiveTestDb() }));
// The rows arrive after the render, as in the app (the default test hook answers at once).
jest.mock('drizzle-orm/expo-sqlite', () => ({
  ...jest.requireActual('drizzle-orm/expo-sqlite'),
  useLiveQuery: (...args: unknown[]) => jest.requireActual('@/data/testLive').useAsyncLiveQuery(...args),
}));
jest.mock('@/services/files', () => ({
  photoUri: (file: string) => `file:///docs/photos/${file}`,
  petPhotoUri: (file: string) => `file:///docs/pets/${file}`,
  deleteFiles: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/services/photos', () => ({ preparePhoto: jest.fn() }));
jest.mock('@/services/reminders', () => ({
  ensureNotificationPermission: jest.fn().mockResolvedValue(true),
  getNotificationPermission: jest.fn().mockResolvedValue('granted'),
}));

describe('Nova vacina screen while the booster source is loading', () => {
  beforeEach(() => {
    db.delete(pets).run();
  });

  it('waits for the previous record and starts with its vaccine and the suggested next dose', async () => {
    const pet = newPet(db, { species: 'dog' });
    const old = createVaccination(db, {
      petId: pet.id,
      catalogId: 'br-dog-rabies',
      vaccineName: 'Antirrábica',
      appliedOn: '2025-11-12',
      nextDueOn: '2026-11-12',
    });

    await renderRouter(
      { 'vaccinations/new': NewVaccinationScreen, index: () => null },
      { initialUrl: `/vaccinations/new?${new URLSearchParams({ petId: pet.id, fromVaccinationId: old.id })}` },
    );

    expect((await screen.findByLabelText('Vacina')).props.value).toBe('Antirrábica');
    expect(screen.getByLabelText('Próxima dose').props.value).toBe(formatBrDate(addDays(todayLocal(), 365)));
  });
});
