import { getCalendars } from 'expo-localization';
import { requireNativeModule } from 'expo';
import * as Notifications from 'expo-notifications';
import Storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

import * as zonedDates from '@/domain/zonedDates';
import { createPet } from '@/data/pets';
import { createVaccination } from '@/data/vaccinations';
import { setSetting } from '@/data/settings';
import { db } from '@/db/client';
import { pets, settings, vaccinations } from '@/db/schema';

import { ensureNotificationPermission, getNotificationPermission, requestReminderSync, syncReminders } from './reminders';

jest.mock('@/db/client', () => ({ db: jest.requireActual('@/data/testDb').createTestDb() }));
jest.mock('expo', () => ({ ...jest.requireActual('expo'), requireNativeModule: jest.fn() }));
jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: jest.fn(),
  setItemSync: jest.fn(),
  removeItemSync: jest.fn(),
}));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  cancelAllScheduledNotificationsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  AndroidImportance: { DEFAULT: 3 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

const [calendar] = getCalendars();
const n = jest.mocked(Notifications);
const granted = { status: 'granted', granted: true, canAskAgain: true, expires: 'never' } as never;
const denied = { status: 'denied', granted: false, canAskAgain: false, expires: 'never' } as never;
const undetermined = { status: 'undetermined', granted: false, canAskAgain: true, expires: 'never' } as never;

// 2026-11-12 08:00 local (UTC-3 in the test environment): before that day's 09:00.
const MORNING = new Date(2026, 10, 12, 8, 0, 0);

function addPet(name = 'Thor', status: 'active' | 'archived' = 'active') {
  const pet = createPet(db, { name, species: 'dog' });
  if (status === 'archived') db.update(pets).set({ status: 'archived' }).run();
  return pet;
}

const bodies = () => n.scheduleNotificationAsync.mock.calls.map(([request]) => request.content.body);
const triggerDates = () =>
  n.scheduleNotificationAsync.mock.calls.map(([request]) => (request.trigger as { date: Date }).date);

describe('syncReminders', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: MORNING, doNotFake: ['setImmediate', 'nextTick'] });
    jest.resetAllMocks();
    jest.mocked(getCalendars).mockReturnValue([calendar]);
    db.delete(pets).run();
    db.delete(settings).run();
    n.getPermissionsAsync.mockResolvedValue(granted);
    n.requestPermissionsAsync.mockResolvedValue(granted);
    n.getAllScheduledNotificationsAsync.mockResolvedValue([]);
    n.cancelScheduledNotificationAsync.mockResolvedValue(undefined);
    n.cancelAllScheduledNotificationsAsync.mockResolvedValue(undefined);
    n.scheduleNotificationAsync.mockResolvedValue('id');
    n.setNotificationChannelAsync.mockResolvedValue(null);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([
    ['2026-11-12', '14:00'],
    ['2027-03-14', '13:00'],
    ['2027-11-07', '14:00'],
  ])('uses the New York cutoff and actual trigger instant on %s', async (day, hour) => {
    jest.mocked(getCalendars).mockReturnValue([{ ...calendar, timeZone: 'America/New_York' }]);
    const cutoff = new Date(`${day}T${hour}:00Z`);
    jest.setSystemTime(cutoff.getTime() - 1000);
    createVaccination(db, { petId: addPet().id, vaccineName: 'V10', appliedOn: '2025-01-01', nextDueOn: day });
    await syncReminders();
    expect(triggerDates()).toEqual([cutoff]);
    n.scheduleNotificationAsync.mockClear();
    jest.setSystemTime(cutoff);
    await syncReminders();
    expect(triggerDates()).toEqual([]);
  });

  it('keeps an inexact alarm pending delivery when scheduling completes after 09:00', async () => {
    jest.setSystemTime(new Date('2026-11-12T11:59:59Z'));
    createVaccination(db, { petId: addPet().id, vaccineName: 'V10', appliedOn: '2025-01-01', nextDueOn: '2026-11-12' });
    n.scheduleNotificationAsync.mockImplementationOnce(async (request) => {
      jest.setSystemTime(new Date('2026-11-12T12:00:00.001Z'));
      const pending = { ...request, identifier: 'pending' } as Notifications.NotificationRequest;
      n.getAllScheduledNotificationsAsync.mockResolvedValue([pending, { ...pending, identifier: 'duplicate' }]);
      return 'pending';
    });
    await requestReminderSync();
    expect(n.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(n.cancelScheduledNotificationAsync.mock.calls).toEqual([['duplicate']]);
    expect(triggerDates()).toEqual([new Date('2026-11-12T12:00Z')]);
  });

  it('schedules both reminders for a future dose at the fixed clock and uses the reminders channel', async () => {
    jest.setSystemTime(new Date('2026-11-12T08:00:00-03:00'));
    createVaccination(db, { petId: addPet('Thor').id, vaccineName: 'Polivalente V10', appliedOn: '2025-11-12', nextDueOn: '2026-11-19' });

    await syncReminders();

    expect(triggerDates()).toEqual([
      new Date('2026-11-12T12:00:00.000Z'),
      new Date('2026-11-19T12:00:00.000Z'),
    ]);
    expect(n.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    expect(n.scheduleNotificationAsync.mock.calls.map(([request]) => request.trigger)).toEqual([
      expect.objectContaining({ channelId: 'reminders' }),
      expect.objectContaining({ channelId: 'reminders' }),
    ]);
  });

  it('keeps existing alarms on conversion failure', async () => {
    createVaccination(db, { petId: addPet().id, vaccineName: 'V10', appliedOn: '2025-01-01', nextDueOn: '2026-11-15' });
    jest.spyOn(zonedDates, 'fireAt').mockImplementation(() => { throw new Error('conversion failed'); });
    await syncReminders();
    expect(n.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    expect(triggerDates()).toEqual([]);
  });

  it('replans in the new zone when the native cancellation spans a zone change', async () => {
    createVaccination(db, { petId: addPet().id, vaccineName: 'V10', appliedOn: '2025-01-01', nextDueOn: '2026-11-12' });
    n.cancelAllScheduledNotificationsAsync.mockImplementationOnce(async () => {
      jest.mocked(getCalendars).mockReturnValue([{ ...calendar, timeZone: 'America/New_York' }]);
    });
    await requestReminderSync();
    expect(n.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(2);
    expect(triggerDates()).toEqual([new Date('2026-11-12T14:00Z')]);
  });

  it('drops expired triggers and reconciles again if cancellation crosses the cutoff', async () => {
    createVaccination(db, { petId: addPet().id, vaccineName: 'V10', appliedOn: '2025-01-01', nextDueOn: '2026-11-12' });
    n.cancelAllScheduledNotificationsAsync.mockImplementationOnce(async () => {
      jest.setSystemTime(new Date('2026-11-12T12:00Z'));
    });
    await requestReminderSync();
    expect(n.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(2);
    expect(triggerDates()).toEqual([]);
  });

  it('cancels everything and schedules one notification per reminder, at 09:00 local, with the spec texts', async () => {
    const pet = addPet('Thor');
    createVaccination(db, { petId: pet.id, vaccineName: 'Antirrábica', appliedOn: '2025-12-02', nextDueOn: '2026-12-02' });

    await syncReminders();

    expect(n.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(bodies()).toEqual(['Thor: Antirrábica vence em 7 dias', 'Thor: Antirrábica vence hoje']);
    expect(triggerDates().map((d) => d.toISOString())).toEqual(['2026-11-25T12:00:00.000Z', '2026-12-02T12:00:00.000Z']);
    const [first] = n.scheduleNotificationAsync.mock.calls[0];
    expect(first.trigger).toMatchObject({ type: 'date', channelId: 'reminders' });
    expect(n.cancelAllScheduledNotificationsAsync.mock.invocationCallOrder[0]).toBeLessThan(
      n.scheduleNotificationAsync.mock.invocationCallOrder[0],
    );
  });

  it('uses the singular for 1 day and follows the configured offsets', async () => {
    setSetting(db, 'reminder_offsets_days', [1]);
    const pet = addPet('Mel');
    createVaccination(db, { petId: pet.id, vaccineName: 'V10', appliedOn: '2025-12-02', nextDueOn: '2026-12-02' });

    await syncReminders();

    expect(bodies()).toEqual(['Mel: V10 vence em 1 dia']);
    expect(triggerDates().map((d) => d.toISOString())).toEqual(['2026-12-01T12:00:00.000Z']);
  });

  it('does not schedule reminders of an archived pet, a disabled record or a record without next dose', async () => {
    const archived = addPet('Velho', 'archived');
    createVaccination(db, { petId: archived.id, vaccineName: 'A', appliedOn: '2025-12-02', nextDueOn: '2026-12-02' });
    const active = createPet(db, { name: 'Thor', species: 'dog' });
    createVaccination(db, { petId: active.id, vaccineName: 'B', appliedOn: '2025-12-02', nextDueOn: '2026-12-02', remindersEnabled: false });
    createVaccination(db, { petId: active.id, vaccineName: 'C', appliedOn: '2025-12-02' });

    await syncReminders();

    expect(n.cancelAllScheduledNotificationsAsync).toHaveBeenCalled();
    expect(n.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules a reminder due today when 09:00 is still ahead', async () => {
    const pet = addPet();
    createVaccination(db, { petId: pet.id, vaccineName: 'Antirrábica', appliedOn: '2025-11-12', nextDueOn: '2026-11-12' });

    await syncReminders();

    expect(bodies()).toEqual(['Thor: Antirrábica vence hoje']);
  });

  it('skips a reminder whose 09:00 has already passed today, without firing it right away', async () => {
    jest.setSystemTime(new Date(2026, 10, 12, 9, 30, 0));
    const pet = addPet();
    createVaccination(db, { petId: pet.id, vaccineName: 'Antirrábica', appliedOn: '2025-11-12', nextDueOn: '2026-11-12' });
    createVaccination(db, { petId: pet.id, vaccineName: 'V10', appliedOn: '2025-11-13', nextDueOn: '2026-11-13' });

    await syncReminders();

    expect(bodies()).toEqual(['Thor: V10 vence hoje']);
    expect(triggerDates().every((d) => d.getTime() > Date.now())).toBe(true);
  });

  it('also skips at exactly 09:00, when the fire instant is not in the future', async () => {
    jest.setSystemTime(new Date(2026, 10, 12, 9, 0, 0));
    const pet = addPet();
    createVaccination(db, { petId: pet.id, vaccineName: 'Antirrábica', appliedOn: '2025-11-12', nextDueOn: '2026-11-12' });

    await syncReminders();

    expect(n.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('keeps the 50 nearest reminders even when today already passed 09:00', async () => {
    jest.setSystemTime(new Date(2026, 10, 12, 10, 0, 0));
    const pet = addPet();
    for (let i = 0; i < 60; i++) {
      const due = new Date(Date.UTC(2026, 10, 12 + i, 12)).toISOString().slice(0, 10);
      createVaccination(db, { petId: pet.id, vaccineName: `Vacina ${String(i).padStart(2, '0')}`, appliedOn: '2025-11-01', nextDueOn: due });
    }
    setSetting(db, 'reminder_offsets_days', [0]);

    await syncReminders();

    expect(n.scheduleNotificationAsync).toHaveBeenCalledTimes(50);
    // Today's reminder passed 09:00, so the window starts tomorrow and still holds 50.
    expect(bodies()[0]).toBe('Thor: Vacina 01 vence hoje');
  });

  it('schedules nothing and does not throw when the permission is denied', async () => {
    n.getPermissionsAsync.mockResolvedValue(denied);
    const pet = addPet();
    createVaccination(db, { petId: pet.id, vaccineName: 'Antirrábica', appliedOn: '2025-12-02', nextDueOn: '2026-12-02' });

    await expect(syncReminders()).resolves.toBeUndefined();

    expect(n.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('keeps scheduling the other items when one schedule call fails', async () => {
    const pet = addPet();
    createVaccination(db, { petId: pet.id, vaccineName: 'Antirrábica', appliedOn: '2025-12-02', nextDueOn: '2026-12-02' });
    n.scheduleNotificationAsync.mockRejectedValueOnce(new Error('native failure'));

    await expect(syncReminders()).resolves.toBeUndefined();

    expect(n.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['cancel', () => n.cancelAllScheduledNotificationsAsync.mockRejectedValue(new Error('x'))],
    ['permission read', () => n.getPermissionsAsync.mockRejectedValue(new Error('x'))],
    ['channel', () => n.setNotificationChannelAsync.mockRejectedValue(new Error('x'))],
    ['handler', () => n.setNotificationHandler.mockImplementation(() => { throw new Error('x'); })],
  ])('never throws when the %s step fails', async (_name, breakIt) => {
    breakIt();
    await expect(syncReminders()).resolves.toBeUndefined();
  });

  it('never throws when the database cannot be read', async () => {
    jest.spyOn(db, 'select').mockImplementation(() => {
      throw new Error('db closed');
    });
    await expect(syncReminders()).resolves.toBeUndefined();
  });

  it('creates the Android channel, with a pt-BR name, and not on iOS', async () => {
    await syncReminders();
    expect(n.setNotificationChannelAsync).not.toHaveBeenCalled();

    jest.replaceProperty(Platform, 'OS', 'android');
    await syncReminders();
    expect(n.setNotificationChannelAsync).toHaveBeenCalledWith('reminders', {
      name: 'Lembretes de vacina',
      importance: 3,
    });
  });

  it('serializes overlapping requests, and a change made after the first run read the data is not lost', async () => {
    const pet = addPet();
    createVaccination(db, { petId: pet.id, vaccineName: 'Antirrábica', appliedOn: '2025-12-02', nextDueOn: '2026-12-02' });
    const events: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held = false;
    n.cancelAllScheduledNotificationsAsync.mockImplementation(async () => {
      events.push('cancel');
    });
    n.scheduleNotificationAsync.mockImplementation(async (request) => {
      const date = (request.trigger as { date: Date }).date.toISOString().slice(0, 10);
      events.push(`schedule ${date}`);
      // The first run has already read the data when it reaches its first schedule call: hold it there.
      if (!held) {
        held = true;
        await gate;
      }
      return 'id';
    });

    const first = requestReminderSync();
    await new Promise((r) => setImmediate(r));
    expect(events).toEqual(['cancel', 'schedule 2026-11-25']);
    // The tutor edits the record while the first run is in flight, and more requests arrive.
    db.update(vaccinations).set({ nextDueOn: '2026-12-09' }).run();
    const second = requestReminderSync();
    const third = requestReminderSync();
    await new Promise((r) => setImmediate(r));
    expect(events).toEqual(['cancel', 'schedule 2026-11-25']); // nothing interleaves while it is held

    release();
    await Promise.all([first, second, third]);

    expect(events).toEqual([
      'cancel',
      'schedule 2026-11-25',
      'schedule 2026-12-02',
      'cancel',
      'schedule 2026-12-02',
      'schedule 2026-12-09',
    ]);
    expect(n.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(2);
  });

  it('uses the local date as today at 22:00, when the UTC date is already the next day', async () => {
    jest.setSystemTime(new Date(2026, 10, 12, 22, 0, 0));
    expect(new Date().toISOString().slice(0, 10)).toBe('2026-11-13');
    const pet = addPet();
    createVaccination(db, { petId: pet.id, vaccineName: 'Antirrábica', appliedOn: '2025-11-13', nextDueOn: '2026-11-13' });
    createVaccination(db, { petId: pet.id, vaccineName: 'V10', appliedOn: '2025-11-12', nextDueOn: '2026-11-12' });

    await syncReminders();

    // Tomorrow (the 13th) 09:00 is ahead; the 12th at 09:00 is behind us. A UTC "today" would drop the 13th.
    expect(bodies()).toEqual(['Thor: Antirrábica vence hoje']);
    expect(triggerDates().map((d) => d.toISOString())).toEqual(['2026-11-13T12:00:00.000Z']);
  });
});

describe('ensureNotificationPermission', () => {
  afterEach(() => jest.restoreAllMocks());

  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(requireNativeModule).mockReturnValue({ requestAsync: jest.fn().mockResolvedValue('granted') } as never);
    n.requestPermissionsAsync.mockResolvedValue(granted);
    n.setNotificationChannelAsync.mockResolvedValue(null);
    n.getAllScheduledNotificationsAsync.mockResolvedValue([]);
    n.cancelScheduledNotificationAsync.mockResolvedValue(undefined);
    n.cancelAllScheduledNotificationsAsync.mockResolvedValue(undefined);
    n.scheduleNotificationAsync.mockResolvedValue('id');
  });

  const askable = { status: 'denied', granted: false, canAskAgain: true, expires: 'never' } as never;

  function android(api: number) {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(api);
    const values = new Map<string, string>();
    jest.mocked(Storage.getItemSync).mockImplementation((key) => values.get(key) ?? null);
    jest.mocked(Storage.setItemSync).mockImplementation((key, value) => { values.set(key, String(value)); });
    jest.mocked(Storage.removeItemSync).mockImplementation((key) => values.delete(key));
    n.getPermissionsAsync.mockResolvedValue(askable);
  }

  function nativePrompt(result: 'granted' | 'denied' | 'dismissed' | Error) {
    const requestAsync = jest.fn().mockImplementation(() => result instanceof Error ? Promise.reject(result) : Promise.resolve(result));
    jest.mocked(requireNativeModule).mockReturnValue({ requestAsync } as never);
    return requestAsync;
  }

  it('asks on Android 13 despite initial denied and respects a refusal even if still askable', async () => {
    android(33);
    const nativeRequest = nativePrompt('denied');
    await expect(getNotificationPermission()).resolves.toBe('denied');
    expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
    await Promise.all([ensureNotificationPermission(), ensureNotificationPermission()]);
    await expect(ensureNotificationPermission()).resolves.toBe(false);
    expect(nativeRequest).toHaveBeenCalledTimes(1);
    n.getPermissionsAsync.mockResolvedValue(granted);
    await expect(ensureNotificationPermission()).resolves.toBe(true);
  });

  it('retries a failed Android request and schedules on grant', async () => {
    android(37);
    nativePrompt(new Error('no activity'));
    await expect(ensureNotificationPermission()).resolves.toBe(false);
    n.getPermissionsAsync.mockResolvedValueOnce(askable).mockResolvedValue(granted);
    const retryRequest = nativePrompt('granted');
    await expect(ensureNotificationPermission()).resolves.toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(retryRequest).toHaveBeenCalledTimes(1);
    expect(n.cancelAllScheduledNotificationsAsync).toHaveBeenCalled();
  });

  it('does not ask after a read error, a system block or on older Android with notifications off', async () => {
    android(37);
    n.getPermissionsAsync.mockRejectedValueOnce(new Error('read')).mockResolvedValueOnce(denied);
    await ensureNotificationPermission();
    await ensureNotificationPermission();
    android(32);
    await ensureNotificationPermission();
    expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('does not reinterpret an askable iOS denial', async () => {
    n.getPermissionsAsync.mockResolvedValue(askable);
    await ensureNotificationPermission();
    expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('asks the first time and reports the answer', async () => {
    n.getPermissionsAsync.mockResolvedValue(undetermined);

    await expect(ensureNotificationPermission()).resolves.toBe(true);

    expect(n.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('reports false when the user refuses', async () => {
    n.getPermissionsAsync.mockResolvedValue(undetermined);
    n.requestPermissionsAsync.mockResolvedValue(denied);

    await expect(ensureNotificationPermission()).resolves.toBe(false);
  });

  it('does not ask again once the user answered', async () => {
    n.getPermissionsAsync.mockResolvedValue(denied);
    await expect(ensureNotificationPermission()).resolves.toBe(false);

    n.getPermissionsAsync.mockResolvedValue(granted);
    await expect(ensureNotificationPermission()).resolves.toBe(true);

    expect(n.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    n.getPermissionsAsync.mockResolvedValue(undetermined);
    n.requestPermissionsAsync.mockRejectedValue(new Error('x'));
    await expect(ensureNotificationPermission()).resolves.toBe(false);
  });

  it('creates the Android channel before asking, which Android 13 needs for the prompt', async () => {
    android(33);
    n.getPermissionsAsync.mockResolvedValue(askable);
    const nativeRequest = nativePrompt('granted');

    await ensureNotificationPermission();

    expect(n.setNotificationChannelAsync.mock.invocationCallOrder[0]).toBeLessThan(
      nativeRequest.mock.invocationCallOrder[0],
    );
  });

  it('retries a dismissed Android prompt, but remembers a denial, and schedules both future reminders on grant', async () => {
    db.delete(pets).run();
    db.delete(settings).run();
    android(33);
    jest.useFakeTimers({ now: new Date('2026-11-12T08:00:00-03:00'), doNotFake: ['setImmediate', 'nextTick'] });
    n.getPermissionsAsync.mockResolvedValue(askable);
    const requestAsync = jest.fn().mockResolvedValueOnce('dismissed').mockImplementationOnce(() => {
      n.getPermissionsAsync.mockResolvedValue(granted);
      return Promise.resolve('granted');
    });
    jest.mocked(requireNativeModule).mockReturnValue({ requestAsync } as never);
    createVaccination(db, { petId: addPet('Thor').id, vaccineName: 'Polivalente V10', appliedOn: '2025-11-12', nextDueOn: '2026-11-19' });

    await expect(ensureNotificationPermission()).resolves.toBe(false);
    await expect(ensureNotificationPermission()).resolves.toBe(true);
    await new Promise((resolve) => setImmediate(resolve));

    expect(requestAsync).toHaveBeenCalledTimes(2);
    expect(n.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    expect(triggerDates()).toEqual([new Date('2026-11-12T12:00:00.000Z'), new Date('2026-11-19T12:00:00.000Z')]);
    expect(n.scheduleNotificationAsync.mock.calls.every(([request]) => (request.trigger as { channelId: string }).channelId === 'reminders')).toBe(true);
  });

  it('schedules the reminders right after the permission is newly granted', async () => {
    n.getPermissionsAsync.mockResolvedValueOnce(undetermined).mockResolvedValue(granted);

    await ensureNotificationPermission();
    await new Promise((resolve) => setImmediate(resolve));

    expect(n.cancelAllScheduledNotificationsAsync).toHaveBeenCalled();
  });
});

describe('getNotificationPermission', () => {
  it.each([
    [granted, 'granted'],
    [denied, 'denied'],
    [undetermined, 'undetermined'],
  ])('maps the system answer to %#', async (answer, expected) => {
    n.getPermissionsAsync.mockResolvedValue(answer);
    await expect(getNotificationPermission()).resolves.toBe(expected);
  });

  it('falls back to undetermined when the system cannot be read', async () => {
    n.getPermissionsAsync.mockRejectedValue(new Error('x'));
    await expect(getNotificationPermission()).resolves.toBe('undetermined');
  });
});
