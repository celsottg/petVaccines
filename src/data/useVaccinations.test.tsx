import { renderHook, waitFor } from '@testing-library/react-native';

import { db } from '@/db/client';
import { pets } from '@/db/schema';

import { newPet, newVaccination } from './testHelpers';
import { useVaccinationDetail } from './useVaccinations';

jest.mock('@/db/client', () => ({ db: jest.requireActual('@/data/testLive').createLiveTestDb() }));
// The rows arrive after the render, as in the app (the default test hook answers at once).
jest.mock('drizzle-orm/expo-sqlite', () => ({
  ...jest.requireActual('drizzle-orm/expo-sqlite'),
  useLiveQuery: (...args: unknown[]) => jest.requireActual('@/data/testLive').useAsyncLiveQuery(...args),
}));

describe('useVaccinationDetail', () => {
  beforeEach(() => {
    db.delete(pets).run();
  });

  it('is never loaded without the detail of a record that exists', async () => {
    const pet = newPet(db);
    const vaccination = newVaccination(db, pet.id);
    const renders: { loaded: boolean; hasDetail: boolean }[] = [];

    const { result } = await renderHook(() => {
      const state = useVaccinationDetail(vaccination.id);
      renders.push({ loaded: state.loaded, hasDetail: state.detail !== undefined });
      return state;
    });
    await waitFor(() => expect(result.current.detail).toBeDefined());

    expect(result.current.loaded).toBe(true);
    expect(result.current.detail?.vaccination.id).toBe(vaccination.id);
    expect(result.current.detail?.isCurrent).toBe(true);
    expect(renders.filter((render) => render.loaded && !render.hasDetail)).toEqual([]);
  });

  it('is loaded with no detail when the record does not exist', async () => {
    const { result } = await renderHook(() => useVaccinationDetail('missing'));

    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(result.current.detail).toBeUndefined();
  });
});
