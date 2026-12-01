import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import {
  canRequestReview,
  emptyReviewRecord,
  localDayKey,
  withOpenDay,
  withStory,
  type ReviewRecord,
} from '@/lib/reviewPolicy';

const STORAGE_KEY = 'mnr.review.v1';

let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function appVersion(): string {
  return Constants.nativeAppVersion || Constants.expoConfig?.version || '0';
}

function parseRecord(raw: string | null, now: number): ReviewRecord {
  if (!raw) return emptyReviewRecord(now);
  try {
    const value = JSON.parse(raw) as Partial<ReviewRecord>;
    if (!value || typeof value.installedAt !== 'number') return emptyReviewRecord(now);
    return {
      installedAt: value.installedAt,
      openDays: Array.isArray(value.openDays) ? value.openDays.filter((day) => typeof day === 'string') : [],
      storyIds: Array.isArray(value.storyIds) ? value.storyIds.filter((id) => typeof id === 'string') : [],
      lastRequestedAt: typeof value.lastRequestedAt === 'number' ? value.lastRequestedAt : null,
      lastRequestedVersion: typeof value.lastRequestedVersion === 'string' ? value.lastRequestedVersion : null,
    };
  } catch {
    return emptyReviewRecord(now);
  }
}

async function readRecord(now: number): Promise<ReviewRecord> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  return parseRecord(raw, now);
}

async function writeRecord(record: ReviewRecord): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(record));
}

/** Count this calendar day. Does not show a review sheet. */
export function recordAppOpen(now = new Date()): Promise<void> {
  return enqueue(async () => {
    const record = await readRecord(now.getTime());
    const next = withOpenDay(record, localDayKey(now));
    if (next !== record) await writeRecord(next);
  });
}

/** Count a story the person actually opened. Does not show a review sheet. */
export function recordStoryOpened(storyId: string): Promise<void> {
  return enqueue(async () => {
    const now = Date.now();
    const record = await readRecord(now);
    const next = withStory(record, storyId);
    if (next !== record) await writeRecord(next);
  });
}

async function requestNativeReview(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  const StoreReview = await import('expo-store-review');
  const available = await StoreReview.isAvailableAsync();
  if (!available) return false;
  const action = await StoreReview.hasAction();
  if (!action) return false;
  await StoreReview.requestReview();
  return true;
}

/**
 * Call only after the person has left a story and the feed is on screen again.
 * Apple may still choose not to show the sheet.
 */
export function maybeRequestReview(now = new Date()): Promise<boolean> {
  return enqueue(async () => {
    if (Platform.OS !== 'ios') return false;
    const record = await readRecord(now.getTime());
    const version = appVersion();
    if (!canRequestReview(record, now.getTime(), version)) return false;
    const asked = await requestNativeReview();
    if (!asked) return false;
    await writeRecord({
      ...record,
      lastRequestedAt: now.getTime(),
      lastRequestedVersion: version,
    });
    return true;
  });
}

/** Development builds only. Skips the day and story gates so the sheet can be tried. */
export function requestReviewForDevelopment(): Promise<boolean> {
  if (!__DEV__) return Promise.resolve(false);
  return requestNativeReview();
}
