import { getCalendars } from 'expo-localization';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { todayLocal, type IsoDate } from '@/domain/dates';
import { earliestReminderDay, reminderFireDate } from '@/domain/reminders';

// All mounted screens share one timer. Each subscriber updates only when its calendar date changes.
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;

function watchClock() {
  let timer: ReturnType<typeof setTimeout>;

  function schedule() {
    const now = localClock();
    const midnight = new Date(now).setHours(24, 0, 0, 0);
    const cutoff = reminderFireDate(earliestReminderDay(now)).getTime();
    timer = setTimeout(refresh, Math.min(midnight, cutoff) - now.getTime());
  }

  function refresh() {
    clearTimeout(timer);
    calendar = deviceCalendar();
    schedule();
    listeners.forEach((notify) => notify());
  }

  calendar = deviceCalendar();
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
      calendar = null;
    }
  };
}

// On Android, Date can retain the process's original zone after the system zone changes.
// Re-read the native calendar on resume and use its rules at the instant being displayed.
function deviceCalendar() {
  const zone = getCalendars()[0]?.timeZone;
  if (!zone) return null;
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric',
      hour12: false, hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
  } catch {
    // A device can report a time zone identifier unavailable to the JS runtime.
    return null;
  }
}

let calendar: Intl.DateTimeFormat | null = null;

// Feed the existing local-calendar rules the device's wall time. This value
// is only for calendar arithmetic, never a timestamp to persist or schedule.
function localClock(date = new Date()): Date {
  const formatter = calendar ?? deviceCalendar();
  if (!formatter) return date;
  const parts = formatter.formatToParts(date);
  const number = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  // Some 24-hour formats represent midnight as 24:00 on the same date.
  return new Date(
    number('year'), number('month') - 1, number('day'),
    number('hour') % 24, number('minute'), number('second'), date.getMilliseconds(),
  );
}

const readToday = () => todayLocal(localClock());
const readReminderDay = () => earliestReminderDay(localClock());

export function useToday(): IsoDate {
  return useSyncExternalStore(subscribe, readToday, readToday);
}

/** A time zone change can shift the local day of a past instant even if today stays the same. */
export function useLocalDate(instant: string | null): IsoDate | null {
  const read = () => instant === null ? null : todayLocal(localClock(new Date(instant)));
  return useSyncExternalStore(subscribe, read, read);
}

export function useEarliestReminderDay(): IsoDate {
  return useSyncExternalStore(subscribe, readReminderDay, readReminderDay);
}
