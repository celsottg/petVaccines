import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus, PermissionStatus, SchedulableTriggerInputTypes } from 'expo-notifications';
import Storage from 'expo-sqlite/kv-store';
import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

import { catalogMatcher } from '@/catalog';
import { getSettings } from '@/data/settings';
import { db } from '@/db/client';
import { pets, vaccinations } from '@/db/schema';
import { planZonedReminders, type PlannedReminder } from '@/domain/reminders';
import { calendarAt } from '@/domain/zonedDates';
import { t } from '@/i18n';

import { readClock } from './deviceClock';
import { createSerialRunner } from './serialRunner';

// Device-local, independent of the settings replaced by a wallet restore.
const PROMPT_KEY = 'android.notificationPermissionDenied';
const CHANNEL_ID = 'reminders';
let permissionRequest: Promise<boolean> | undefined;
/** iOS keeps at most 64 scheduled local notifications; stay well under it. */
const MAX_SCHEDULED = 50;

export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

function isGranted(answer: Notifications.NotificationPermissionsStatus): boolean {
  return answer.granted || answer.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

// Android 13 only shows the permission prompt once a channel exists, so this runs before asking too.
async function prepare(): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: t('reminders.channel.name'),
      importance: AndroidImportance.DEFAULT,
    });
  }
}

/** What the system currently allows. Never throws; when it cannot be read the answer is `undetermined`. */
export async function getNotificationPermission(): Promise<NotificationPermission> {
  try {
    const answer = await Notifications.getPermissionsAsync();
    if (isGranted(answer)) return 'granted';
    return answer.status === PermissionStatus.UNDETERMINED ? 'undetermined' : 'denied';
  } catch {
    return 'undetermined';
  }
}

/**
 * Asks for the notification permission only if the user was never asked. An
 * earlier answer, either way, is respected and not asked again. When the
 * permission is newly granted the reminders are scheduled right away. Never throws.
 */
export function ensureNotificationPermission(): Promise<boolean> {
  if (permissionRequest) return permissionRequest;
  const request = requestNotificationPermission();
  permissionRequest = request;
  void request.finally(() => { permissionRequest = undefined; });
  return request;
}

async function requestNotificationPermission(): Promise<boolean> {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (isGranted(current)) return true;
    const androidRuntime = Platform.OS === 'android' && Platform.Version >= 33;
    if (!androidRuntime && (!current.canAskAgain || current.status !== PermissionStatus.UNDETERMINED)) return false;
    if (androidRuntime && Storage.getItemSync(PROMPT_KEY)) return false;
    await prepare();
    let allowed: boolean;
    if (androidRuntime) {
      const native = requireNativeModule<{ requestAsync(): Promise<'granted' | 'denied' | 'dismissed'> }>('NotificationPermission');
      const result = await native.requestAsync();
      if (result === 'denied') Storage.setItemSync(PROMPT_KEY, '1');
      allowed = result === 'granted';
    } else {
      allowed = isGranted(await Notifications.requestPermissionsAsync());
    }
    if (allowed) void requestReminderSync();
    return allowed;
  } catch {
    return false;
  }
}

function reminderBody(reminder: PlannedReminder): string {
  const params = { pet: reminder.petName, vaccine: reminder.vaccineName };
  return reminder.daysBefore === 0
    ? t('reminders.notification.today', params)
    : t('reminders.notification.inDays', { ...params, count: reminder.daysBefore });
}

function matches(request: Notifications.NotificationRequest, reminder: PlannedReminder, fireMs: number) {
  const { data, title, body } = request.content;
  return data?.vaccinationId === reminder.vaccinationId && data.fireMs === fireMs &&
    title === t('reminders.notification.title') && body === reminderBody(reminder);
}

/** Reconcile up to 50 reminders, including alarms still awaiting native delivery. */
export async function syncReminders(): Promise<void> {
  try {
    await prepare();
    const permission = await getNotificationPermission();
    if (permission !== 'granted') {
      if (permission === 'denied') await Notifications.cancelAllScheduledNotificationsAsync();
      return;
    }

    const pending = await Notifications.getAllScheduledNotificationsAsync();
    const { nowMs, timeZone } = readClock();
    const { today, earliestDay, nextBoundary } = calendarAt(nowMs, timeZone);
    const planned = planZonedReminders({
      pets: db.select().from(pets).all(),
      vaccinations: db.select().from(vaccinations).all(),
      offsetsDays: getSettings(db).reminderOffsetsDays,
      today: pending.length ? today : earliestDay,
      limit: MAX_SCHEDULED,
      matcherFor: catalogMatcher,
    }, timeZone, (item, fireMs) =>
      // Android may deliver an inexact alarm after 09:00. Keep it, but never create a past alarm.
      item.fireOn >= earliestDay || pending.some((request) => matches(request, item, fireMs)),
    );

    const obsolete = new Set(pending);
    const missing = planned.filter((item) => {
      const existing = pending.find((request) => matches(request, item, item.fireMs));
      if (!existing) return true;
      obsolete.delete(existing);
      return false;
    });

    // Reconcile on the next serial pass. Awaiting our own runner would deadlock.
    function stale() {
      const clock = readClock();
      if (clock.timeZone === timeZone && clock.nowMs >= nowMs && clock.nowMs < nextBoundary) return false;
      void requestReminderSync();
      return true;
    }

    // A failed conversion above leaves the last known-good alarms intact.
    if (stale()) return;
    if (obsolete.size === pending.length) {
      await Notifications.cancelAllScheduledNotificationsAsync();
    } else {
      for (const request of obsolete) {
        if (stale()) return;
        await Notifications.cancelScheduledNotificationAsync(request.identifier);
      }
    }
    for (const reminder of missing) {
      if (stale()) return;
      try {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: t('reminders.notification.title'),
            body: reminderBody(reminder),
            data: { vaccinationId: reminder.vaccinationId, fireMs: reminder.fireMs },
          },
          trigger: {
            type: SchedulableTriggerInputTypes.DATE,
            date: new Date(reminder.fireMs),
            channelId: CHANNEL_ID,
          },
        });
      } catch {
        // One failing item must not stop the others; the next run tries again.
      }
    }
    stale(); // The last native call may also have crossed a boundary.
  } catch {
    // Reminders are a convenience: the app keeps working and the next run retries.
  }
}

/** The single entry point for reconciling reminders: runs never overlap and the last request wins. */
export const requestReminderSync = createSerialRunner(syncReminders);
