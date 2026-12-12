import { act, fireEvent } from '@testing-library/react-native';
import { getCalendars } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import BackupScreen from '@/app/backup';
import HomeScreen from '@/app/index';
import NewPetScreen from '@/app/pets/new';
import ArchivePetScreen from '@/app/pets/[petId]/archive';
import WalletScreen from '@/app/pets/[petId]/index';
import VaccinationDetailScreen from '@/app/vaccinations/[id]/index';
import NewVaccinationScreen from '@/app/vaccinations/new';
import { setSetting } from '@/data/settings';
import { newPet } from '@/data/testHelpers';
import { createVaccination } from '@/data/vaccinations';
import { db } from '@/db/client';
import { pets, settings, vaccinations } from '@/db/schema';

jest.mock('@/db/client', () => ({ db: jest.requireActual('@/data/testLive').createLiveTestDb() }));
jest.mock('@/services/reminders', () => ({
  getNotificationPermission: jest.fn().mockResolvedValue('granted'),
  ensureNotificationPermission: jest.fn().mockResolvedValue(true),
}));
// Keep the same row references across the day change, as in the app without a write.
jest.mock('drizzle-orm/expo-sqlite', () => ({
  ...jest.requireActual('drizzle-orm/expo-sqlite'),
  useLiveQuery: (...args: unknown[]) => jest.requireActual('@/data/testLive').useAsyncLiveQuery(...args),
}));

const routes = {
  index: HomeScreen,
  'pets/new': NewPetScreen,
  'pets/[petId]/archive': ArchivePetScreen,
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

function dueToday() {
  const pet = newPet(db);
  const record = createVaccination(db, {
    petId: pet.id, vaccineName: 'V10', appliedOn: '2025-11-12', nextDueOn: '2026-11-12',
  });
  return { pet, record };
}

const [defaultCalendar] = getCalendars();

function changeZone(timeZone: string) {
  jest.mocked(getCalendars).mockReturnValue([{ ...defaultCalendar, timeZone }]);
}

function observeAppState() {
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'change') listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  });
  return (state: AppStateStatus) => act(async () => {
    listeners.forEach((listener) => listener(state));
  });
}

describe('local clock changes without database writes', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-11-13T02:59:59Z'), doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
    db.delete(pets).run();
    db.delete(settings).run();
    setSetting(db, 'last_backup_at', '2026-10-29T15:00:00.000Z');
  });
  afterEach(() => {
    jest.mocked(getCalendars).mockReturnValue([defaultCalendar]);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each(['birth', 'archive'])('validates the %s date against the device day', async (field) => {
    changeZone('UTC');
    jest.setSystemTime(new Date('2026-11-13T00:30:00Z'));
    const birth = field === 'birth';
    const initialUrl = birth ? '/pets/new' : `/pets/${newPet(db).id}/archive`;
    await renderRouter(routes, { initialUrl });
    if (birth) await fireEvent.changeText(screen.getByLabelText('Nome'), 'Thor');
    else await fireEvent.press(screen.getByRole('radio', { name: 'Outro' }));
    const date = () => screen.getByLabelText(birth ? 'Data de nascimento (opcional)' : 'Data (opcional)');
    const submit = () => fireEvent.press(screen.getByRole('button', { name: birth ? 'Salvar' : 'Confirmar baixa' }));
    await fireEvent.changeText(date(), '14112026');
    await submit();
    expect(screen.getByText('A data não pode ser futura.')).toBeOnTheScreen();
    await fireEvent.changeText(date(), '13112026');
    await submit();
    expect(db.select().from(pets).get()?.[birth ? 'birthOn' : 'archivedOn']).toBe('2026-11-13');
  });

  it('accepts the suggested application date when the device is already a day ahead', async () => {
    changeZone('UTC');
    jest.setSystemTime(new Date('2026-11-13T00:30:00Z'));
    const pet = newPet(db);
    await renderRouter(routes, { initialUrl: `/vaccinations/new?petId=${pet.id}` });
    expect(screen.getByLabelText('Data de aplicação')).toHaveDisplayValue('13/11/2026');
    await fireEvent.changeText(screen.getByLabelText('Vacina'), 'Leptospirose');
    await fireEvent.press(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.queryByText('A data não pode ser futura.')).toBeNull();
    expect(db.select().from(vaccinations).get()?.appliedOn).toBe('2026-11-13');
  });

  it.each([
    ['2027-03-14', '05:00', 8],
    ['2027-11-07', '04:00', 10],
  ] as const)('updates the mounted detail at 09:00 in New York on %s', async (day, midnight, hours) => {
    changeZone('America/New_York');
    jest.setSystemTime(new Date(`${day}T${midnight}:00Z`));
    const record = createVaccination(db, {
      petId: newPet(db).id, vaccineName: 'V10', appliedOn: '2026-01-01', nextDueOn: day,
    });
    await renderRouter(routes, { initialUrl: `/vaccinations/${record.id}` });
    await advance(hours * 3_600_000 - 1000);
    expect(screen.getByText('No dia')).toBeOnTheScreen();
    await advance();
    expect(screen.queryByText('No dia')).toBeNull();
    expect(screen.getByText('Vence hoje')).toBeOnTheScreen();
  });

  it('removes the same-day reminder at 09:00 while the detail stays open', async () => {
    jest.setSystemTime(new Date(2026, 10, 12, 8, 59, 59));
    const { record } = dueToday();
    await renderRouter(routes, { initialUrl: `/vaccinations/${record.id}` });
    expect(screen.getByText('No dia')).toBeOnTheScreen();
    expect(screen.getByText('Vence hoje')).toBeOnTheScreen();

    await advance();

    expect(screen.queryByText('No dia')).toBeNull();
    expect(screen.getByText('Todas as datas de lembrete já passaram.')).toBeOnTheScreen();
    expect(screen.getByText('Vence hoje')).toBeOnTheScreen();
  });

  it('reschedules the reminder cutoff in the new zone even if Date still uses the old one', async () => {
    const emit = observeAppState();
    jest.setSystemTime(new Date('2026-11-12T13:59:59Z')); // 10:59:59 in São Paulo, 08:59:59 in New York.
    const { record } = dueToday();
    await renderRouter(routes, { initialUrl: `/vaccinations/${record.id}` });
    expect(screen.queryByText('No dia')).toBeNull();

    await emit('background');
    changeZone('America/New_York');
    await emit('active');
    expect(screen.getByText('No dia')).toBeOnTheScreen();
    await advance();
    expect(screen.queryByText('No dia')).toBeNull();
    expect(screen.getByText('Vence hoje')).toBeOnTheScreen();
  });

  it.each(['backup', 'banner', 'first record'])('refreshes the %s after changing zones on the same day', async (view) => {
    const emit = observeAppState();
    const at = '2026-10-29T02:00:00.000Z'; // 28/10 in São Paulo, 29/10 in UTC.
    jest.setSystemTime(new Date(at));
    newPet(db);
    setSetting(db, 'last_backup_at', view === 'first record' ? null : at);
    setSetting(db, 'last_change_at', '2026-11-01T15:00:00.000Z');
    jest.setSystemTime(new Date('2026-11-12T15:00:00Z'));
    await renderRouter(routes, { initialUrl: view === 'backup' ? '/backup' : '/' });
    const warning = view === 'first record' ? 'Você ainda não fez backup' : 'Seu último backup tem 15 dias';
    expect(screen.getByText(view === 'backup' ? '28/10/2026 (há 15 dias)' : warning)).toBeOnTheScreen();

    await emit('background');
    // Android can report a new system zone while JavaScript Date still uses the old one.
    changeZone('UTC');
    await emit('active');

    if (view === 'backup') {
      expect(screen.getByText('29/10/2026 (há 14 dias)')).toBeOnTheScreen();
    } else {
      expect(screen.queryByText(warning)).toBeNull();
    }
  });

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
    const { pet, record } = dueToday();
    const initialUrl = page === 'wallet' ? `/pets/${pet.id}` : `/vaccinations/${record.id}`;
    await renderRouter(routes, { initialUrl });
    expect(screen.getByText('Vence hoje')).toBeOnTheScreen();

    await advance();

    expect(screen.getByText('Vencida há 1 dia')).toBeOnTheScreen();
  });

  it('updates the open wallet after several days in the background', async () => {
    const emit = observeAppState();
    const { pet } = dueToday();
    await renderRouter(routes, { initialUrl: `/pets/${pet.id}` });
    expect(screen.getByText('Vence hoje')).toBeOnTheScreen();

    await emit('background');
    jest.setSystemTime(new Date(2026, 10, 16, 10));
    await emit('active');

    expect(screen.getByText('Vencida há 4 dias')).toBeOnTheScreen();
  });

  it('updates the age of the last backup', async () => {
    await renderRouter(routes, { initialUrl: '/backup' });
    expect(screen.getByText('29/10/2026 (há 14 dias)')).toBeOnTheScreen();
    await advance();
    expect(screen.getByText('29/10/2026 (há 15 dias)')).toBeOnTheScreen();
  });

  it('refreshes both untouched dates on submit even before a pending timer runs', async () => {
    const pet = newPet(db);
    await renderRouter(routes, { initialUrl: `/vaccinations/new?petId=${pet.id}` });
    await fireEvent.press(screen.getByRole('button', { name: 'Antirrábica' }));
    expect(screen.getByLabelText('Próxima dose')).toHaveDisplayValue('12/11/2027');
    jest.setSystemTime(new Date('2026-11-13T03:00:01Z'));
    await fireEvent.press(screen.getByRole('button', { name: 'Salvar' }));
    expect(db.select().from(vaccinations).get()).toMatchObject({
      appliedOn: '2026-11-13', nextDueOn: '2027-11-13',
    });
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
    await fireEvent.changeText(applied(), '');
    await advance(86_400_000);
    expect(applied()).toHaveDisplayValue('');
  });
});
