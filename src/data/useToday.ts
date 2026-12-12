import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { IsoDate } from '@/domain/dates';
import { calendarAt, dateAt } from '@/domain/zonedDates';
import { readClock } from '@/services/deviceClock';

const listeners = new Set<() => void>();
let watcher: ReturnType<typeof watchClock> | undefined;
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
  return {
    refresh,
    stop() {
      clearTimeout(timer);
      subscription.remove();
    },
  };
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) watcher = watchClock();
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) {
      watcher?.stop();
      watcher = undefined;
      calendar = undefined;
    }
  };
}

// Primitive snapshots keep unrelated subscribers stable across the 09:00 cutoff.
function isCurrent(value: ReturnType<typeof readCalendar>) {
  const now = Date.now();
  return now >= value.nowMs && now < value.nextBoundary;
}

function current() {
  // A render may precede the timer after a clock jump or a suspended JS thread.
  if (calendar && isCurrent(calendar)) return calendar;
  return readCalendar();
}

function useClockValue<T>(snapshot: () => T) {
  const value = useSyncExternalStore(subscribe, snapshot, snapshot);
  // Keep snapshot reads pure. The first commit after a clock jump resets the shared timer.
  useEffect(() => {
    if (calendar && !isCurrent(calendar)) watcher?.refresh();
  });
  return value;
}

const today = () => current().today;
const earliestDay = () => current().earliestDay;
const zone = () => current().timeZone;

export function useToday(): IsoDate {
  return useClockValue(today);
}

export function useTimeZone() {
  return useClockValue(zone);
}

export function useLocalDate(instant: string | null): IsoDate | null {
  const timeZone = useTimeZone();
  return instant === null ? null : dateAt(Date.parse(instant), timeZone);
}

export function useEarliestReminderDay(): IsoDate {
  return useClockValue(earliestDay);
}
