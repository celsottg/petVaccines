import { getCalendars } from 'expo-localization';

import { dateAt } from '@/domain/zonedDates';

function usableZone(zone: string | null | undefined): zone is string {
  if (!zone) return false;
  try {
    dateAt(0, zone);
    return true;
  } catch {
    return false;
  }
}

// Android's JS runtime can retain the old zone after a device settings change.
function deviceZone(): string | null {
  try {
    const zone = getCalendars()[0]?.timeZone;
    if (usableZone(zone)) return zone;
  } catch {
    // Try the runtime zone below.
  }
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (usableZone(zone)) return zone;
  } catch {
    // Fall back to local Date methods for this reading only.
  }
  return null;
}

export function readClock() {
  const timeZone = deviceZone();
  return { timeZone, nowMs: Date.now() };
}

export function readToday() {
  const { nowMs, timeZone } = readClock();
  return dateAt(nowMs, timeZone);
}
