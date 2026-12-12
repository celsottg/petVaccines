import { Temporal } from '@js-temporal/polyfill';

import { addDays, todayLocal, type IsoDate } from './dates';

const FIRE_HOUR = 9;

// null is the last resort when neither the device nor Intl supplies a usable zone.
export function dateAt(ms: number, timeZone: string | null): IsoDate {
  if (!timeZone) return todayLocal(new Date(ms));
  return Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

function localTime(day: IsoDate, hour: number): number {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, hour).getTime();
}

/** Compatible disambiguation picks the earlier repeat and moves through gaps.
 * A whole missing day must not create a second alarm on the following day. */
export function fireAt(day: IsoDate, timeZone: string | null): number | null {
  const ms = timeZone
    ? Temporal.PlainDate.from(day).toPlainDateTime({ hour: FIRE_HOUR }).toZonedDateTime(timeZone).epochMilliseconds
    : localTime(day, FIRE_HOUR);
  return dateAt(ms, timeZone) === day ? ms : null;
}

export function calendarAt(nowMs: number, timeZone: string | null) {
  const today = dateAt(nowMs, timeZone);
  const tomorrow = addDays(today, 1);
  const cutoff = fireAt(today, timeZone);
  const beforeCutoff = cutoff !== null && nowMs < cutoff;
  // Omitting plainTime resolves the first valid instant even when midnight is missing.
  const midnight = timeZone
    ? Temporal.PlainDate.from(tomorrow).toZonedDateTime(timeZone).epochMilliseconds
    : localTime(tomorrow, 0);
  return {
    timeZone,
    today,
    earliestDay: beforeCutoff ? today : tomorrow,
    nextBoundary: beforeCutoff ? Math.min(midnight, cutoff) : midnight,
  };
}
