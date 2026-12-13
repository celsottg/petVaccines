import { fireEvent } from '@testing-library/react-native';
import { eq } from 'drizzle-orm';
import { renderRouter, screen } from 'expo-router/testing-library';
import { router } from 'expo-router';
import * as RN from 'react-native';
import { View } from 'react-native';

import HomeScreen from '@/app/index';
import { db } from '@/db/client';
import { pets, settings, vaccinations } from '@/db/schema';
import { createPet } from '@/data/pets';
import { createVaccination } from '@/data/vaccinations';
import { theme } from '@/theme';

jest.mock('@/db/client', () => ({ db: jest.requireActual('@/data/testLive').createLiveTestDb() }));

describe('Meus pets screen — states', () => {
  beforeEach(() => {
    db.delete(pets).run();
    db.delete(settings).run();
  });
  afterEach(() => jest.restoreAllMocks());

  it('shows the empty state texts', async () => {
    await renderRouter({ index: HomeScreen });
    expect(screen.getByText('Nenhum pet cadastrado')).toBeOnTheScreen();
    expect(screen.getByText(/Cadastre seu cão ou gato/)).toBeOnTheScreen();
  });

  it('exposes the title as an accessibility header', async () => {
    await renderRouter({ index: HomeScreen });
    expect(screen.getByRole('header', { name: 'Meus pets' })).toBeOnTheScreen();
  });

  it('opens backup from BackupBanner when the global router is unavailable', async () => {
    const pet = createPet(db, { name: 'Luna', species: 'dog' });
    const vaccination = createVaccination(db, {
      petId: pet.id,
      vaccineName: 'V10',
      appliedOn: '2024-01-01',
      nextDueOn: null,
    });
    const staleCreatedAt = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();
    db.update(pets).set({ createdAt: staleCreatedAt }).where(eq(pets.id, pet.id)).run();
    db.update(vaccinations).set({ createdAt: staleCreatedAt }).where(eq(vaccinations.id, vaccination.id)).run();
    await renderRouter({ index: HomeScreen, backup: () => <View testID="backup-screen" /> });
    jest.spyOn(router, 'push').mockImplementation(() => {
      throw new Error('Global router is not mounted');
    });
    expect(screen.getByRole('button', { name: 'Fazer backup agora' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Fazer backup agora' }));

    expect(screen).toHavePathname('/backup');
    expect(screen.getByTestId('backup-screen')).toBeOnTheScreen();
  });

  it('opens a pet wallet from its card when the global router is unavailable', async () => {
    const pet = createPet(db, { name: 'Thor', species: 'dog' });
    await renderRouter({ index: HomeScreen, 'pets/[petId]/index': () => <View testID="pet-wallet" /> });
    jest.spyOn(router, 'push').mockImplementation(() => {
      throw new Error('Global router is not mounted');
    });

    await fireEvent.press(screen.getByRole('button', { name: /Thor/ }));

    expect(screen).toHavePathname(`/pets/${pet.id}`);
    expect(screen.getByTestId('pet-wallet')).toBeOnTheScreen();
  });

  it.each(['light', 'dark'] as const)('renders in %s mode with theme background and primary button', async (mode) => {
    jest.spyOn(RN, 'useColorScheme').mockReturnValue(mode);
    await renderRouter({ index: HomeScreen });
    const btn = screen.getByRole('button', { name: 'Adicionar pet' });
    expect(btn).toHaveStyle({ backgroundColor: theme.colors[mode].primary });
  });
});
