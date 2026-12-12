import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { IsoDate } from '@/domain/dates';
import { calendarAt, dateAt } from '@/domain/zonedDates';
import { readClock } from '@/services/deviceClock';

const listeners = new Set<() => void>();
let stop: (() => void) | undefined;
let calendar: ReturnType<typeof readCalendar> | undefined;

function readCalendar() {
  const { nowMs, timeZone } = readClock();
  return { nowMs, ...calendarAt(nowMs, timeZone) };
}

function watchClock() {
  let timer: ReturnType<typeof setTimeout>;

  function schedule() {
    calendar = readCalendar();
    timer = setTimeout(refresh, Math.max(0, calendar.nextBoundary - Date.now()));
  }

  function refresh() {
    clearTimeout(timer);
    schedule();
    listeners.forEach((notify) => notify());
  }

  schedule();
  const subscription = AppState.addEventListener('change', (state) => {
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
      calendar = undefined;
    }
  };
}

// Primitive snapshots keep unrelated subscribers stable across the 09:00 cutoff.
function current() {
  // A render may precede the timer after a clock jump or a suspended JS thread.
  const now = Date.now();
  if (calendar && now >= calendar.nowMs && now < calendar.nextBoundary) return calendar;
  return readCalendar();
}

const today = () => current().today;
const earliestDay = () => current().earliestDay;
const zone = () => current().timeZone;

export function useToday(): IsoDate {
  return useSyncExternalStore(subscribe, today, today);
}

export function useTimeZone() {
  return useSyncExternalStore(subscribe, zone, zone);
}

export function useLocalDate(instant: string | null): IsoDate | null {
  const timeZone = useTimeZone();
  return instant === null ? null : dateAt(Date.parse(instant), timeZone);
}

export function useEarliestReminderDay(): IsoDate {
  return useSyncExternalStore(subscribe, earliestDay, earliestDay);
}
