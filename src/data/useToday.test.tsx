import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { useEarliestReminderDay, useToday } from './useToday';

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe('local calendar clock', () => {
  let emit: (state: AppStateStatus) => void;
  const remove = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2027-01-01T02:59:59Z') });
    remove.mockClear();
    jest.spyOn(AppState, 'addEventListener').mockClear().mockImplementation((_type, listener) => {
      emit = listener;
      return { remove };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('crosses consecutive local midnights, including the new year', async () => {
    const { result } = await renderHook(useToday);
    await advance(999);
    expect(result.current).toBe('2026-12-31');
    await advance(1);
    expect(result.current).toBe('2027-01-01');
    await advance(86_400_000);
    expect(result.current).toBe('2027-01-02');
  });

  it('reads the clock again on resume and reschedules for the new midnight', async () => {
    const { result } = await renderHook(useToday);
    await act(async () => emit('background'));
    jest.setSystemTime(new Date('2027-01-06T02:59:50Z'));
    await act(async () => emit('active'));
    expect(result.current).toBe('2027-01-05');
    await advance(10_000);
    expect(result.current).toBe('2027-01-06');
  });

  it('advances the preview at the reminder cutoff without changing today', async () => {
    jest.setSystemTime(new Date(2026, 10, 12, 8, 59, 59));
    const { result } = await renderHook(() => [useToday(), useEarliestReminderDay()]);
    expect(result.current).toEqual(['2026-11-12', '2026-11-12']);
    await advance(1000);
    expect(result.current).toEqual(['2026-11-12', '2026-11-13']);
  });

  it('rearms the cutoff after a render observes a clock jump before the old timer', async () => {
    jest.setSystemTime(new Date(2026, 10, 12, 8));
    const { result, rerender } = await renderHook(() => useEarliestReminderDay());
    jest.setSystemTime(new Date(2026, 11, 2, 8, 59, 59));
    await rerender({});
    expect(result.current).toBe('2026-12-02');
    await advance(1000);
    expect(result.current).toBe('2026-12-03');
  });

  it('shares the subscription until the last consumer unmounts', async () => {
    const first = await renderHook(useToday);
    const second = await renderHook(useToday);
    expect(AppState.addEventListener).toHaveBeenCalledTimes(1);
    await first.unmount();
    expect(remove).not.toHaveBeenCalled();
    await advance(1000);
    expect(second.result.current).toBe('2027-01-01');
    await second.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(0);
    expect(jest.getTimerCount()).toBe(0);
  });
});
