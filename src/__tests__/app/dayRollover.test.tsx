import { act, fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

import BackupScreen from '@/app/backup';
import HomeScreen from '@/app/index';
import WalletScreen from '@/app/pets/[petId]/index';
import VaccinationDetailScreen from '@/app/vaccinations/[id]/index';
import NewVaccinationScreen from '@/app/vaccinations/new';
import { setSetting } from '@/data/settings';
import { newPet } from '@/data/testHelpers';
import { createVaccination } from '@/data/vaccinations';
import { db } from '@/db/client';
import { pets, settings } from '@/db/schema';

jest.mock('@/db/client', () => ({ db: jest.requireActual('@/data/testLive').createLiveTestDb() }));
jest.mock('@/services/reminders', () => ({ getNotificationPermission: jest.fn().mockResolvedValue('granted') }));
// Keep the same row references across the day change, as in the app without a write.
jest.mock('drizzle-orm/expo-sqlite', () => ({
  ...jest.requireActual('drizzle-orm/expo-sqlite'),
  useLiveQuery: (...args: unknown[]) => jest.requireActual('@/data/testLive').useAsyncLiveQuery(...args),
}));

const routes = {
  index: HomeScreen,
  backup: BackupScreen,
  'pets/[petId]/index': WalletScreen,
  'vaccinations/[id]/index': VaccinationDetailScreen,
  'vaccinations/new': NewVaccinationScreen,
};

async function advance(ms = 1000) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe('local midnight without database writes', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-11-13T02:59:59Z'), doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
    db.delete(pets).run();
    db.delete(settings).run();
    setSetting(db, 'last_backup_at', '2026-10-29T15:00:00.000Z');
  });
  afterEach(() => jest.useRealTimers());

  it('updates the pet badge, age and backup warning together', async () => {
    const pet = newPet(db, { birthOn: '2024-11-13' });
    createVaccination(db, { petId: pet.id, vaccineName: 'V10', appliedOn: '2025-11-12', nextDueOn: '2026-11-12' });
    await renderRouter(routes);
    expect(screen.getByText('1 vacina vence em breve')).toBeOnTheScreen();
    expect(screen.queryByText(/Seu último backup/)).toBeNull();

    await advance();

    expect(screen.getByText('1 vacina vencida')).toBeOnTheScreen();
    expect(screen.getByText('Cão · 2 anos')).toBeOnTheScreen();
    expect(screen.getByText('Seu último backup tem 15 dias')).toBeOnTheScreen();
  });

  it.each(['wallet', 'detail'])('updates the status and label in the %s', async (page) => {
    const pet = newPet(db);
    const record = createVaccination(db, {
      petId: pet.id, vaccineName: 'V10', appliedOn: '2025-11-12', nextDueOn: '2026-11-12',
    });
    const initialUrl = page === 'wallet' ? `/pets/${pet.id}` : `/vaccinations/${record.id}`;
    await renderRouter(routes, { initialUrl });
    expect(screen.getByText('Vence hoje')).toBeOnTheScreen();

    await advance();

    expect(screen.getByText('Vencida há 1 dia')).toBeOnTheScreen();
  });

  it('updates the age of the last backup', async () => {
    await renderRouter(routes, { initialUrl: '/backup' });
    expect(screen.getByText('29/10/2026 (há 14 dias)')).toBeOnTheScreen();
    await advance();
    expect(screen.getByText('29/10/2026 (há 15 dias)')).toBeOnTheScreen();
  });

  it('updates only the untouched default application date', async () => {
    const pet = newPet(db);
    await renderRouter(routes, { initialUrl: `/vaccinations/new?petId=${pet.id}` });
    const applied = () => screen.getByLabelText('Data de aplicação');
    expect(applied()).toHaveDisplayValue('12/11/2026');
    await advance();
    expect(applied()).toHaveDisplayValue('13/11/2026');

    await fireEvent.changeText(applied(), '10112026');
    await advance(86_400_000);
    expect(applied()).toHaveDisplayValue('10/11/2026');
  });
});
