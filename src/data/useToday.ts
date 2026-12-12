import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { todayLocal, type IsoDate } from '@/domain/dates';
import { earliestReminderDay, reminderFireDate } from '@/domain/reminders';

// All mounted screens share one timer. Each snapshot is a calendar date, so
// only reminder previews update at the firing time and only dates at midnight.
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;

function watchClock() {
  let timer: ReturnType<typeof setTimeout>;

  function schedule() {
    const now = new Date();
    const midnight = new Date(now).setHours(24, 0, 0, 0);
    const cutoff = reminderFireDate(earliestReminderDay(now)).getTime();
    timer = setTimeout(refresh, Math.min(midnight, cutoff) - now.getTime());
  }

  function refresh() {
    clearTimeout(timer);
    schedule();
    listeners.forEach((notify) => notify());
  }

  schedule();
  const subscription = AppState.addEventListener('change', (state) => {
    // Timers may have been suspended, or the device clock or time zone changed.
    if (state === 'active') refresh();
  });
  return () => {
    clearTimeout(timer);
    subscription.remove();
  };
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) stop = watchClock();
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) {
      stop?.();
      stop = undefined;
    }
  };
}

export function useToday(): IsoDate {
  return useSyncExternalStore(subscribe, todayLocal, todayLocal);
}

export function useEarliestReminderDay(): IsoDate {
  return useSyncExternalStore(subscribe, earliestReminderDay, earliestReminderDay);
}
