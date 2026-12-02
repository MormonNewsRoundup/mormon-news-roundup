import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { DAILY_EMAIL_FORM_URL, dailyEmailEnabled } from '@/constants/config';
import {
  brevoFormBody,
  dailyEmailPromptBlocksOthers,
  emptyDailyEmailRecord,
  isValidEmail,
  shouldShowDailyEmailPrompt,
  withDailyEmailOpenDay,
  withDailyEmailShown,
  type DailyEmailRecord,
} from '@/lib/dailyEmailPolicy';
import { localDayKey } from '@/lib/reviewPolicy';

const STORAGE_KEY = 'mnr.dailyEmail.v1';
const REVIEW_KEY = 'mnr.review.v1';
const INTERSTITIAL_KEY = 'mnr.interstitial.v1';

let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

const listeners = new Set<() => void>();

/** Settings and the Latest card both listen, so a signup in one hides the other. */
export function subscribeDailyEmailChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

function parseRecord(raw: string | null, now: number): DailyEmailRecord {
  if (!raw) return emptyDailyEmailRecord(now);
  try {
    const value = JSON.parse(raw) as Partial<DailyEmailRecord>;
    if (!value || typeof value.installedAt !== 'number') return emptyDailyEmailRecord(now);
    return {
      installedAt: value.installedAt,
      openDays: Array.isArray(value.openDays) ? value.openDays.filter((day) => typeof day === 'string') : [],
      subscribed: value.subscribed === true,
      dismissed: value.dismissed === true,
      shownDay: typeof value.shownDay === 'string' ? value.shownDay : null,
      lastShownAt: typeof value.lastShownAt === 'number' ? value.lastShownAt : null,
      shows: typeof value.shows === 'number' && value.shows > 0 ? Math.floor(value.shows) : 0,
    };
  } catch {
    return emptyDailyEmailRecord(now);
  }
}

async function readRecord(now: number): Promise<DailyEmailRecord> {
  return parseRecord(await AsyncStorage.getItem(STORAGE_KEY), now);
}

async function writeRecord(record: DailyEmailRecord): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(record));
}

async function readTime(key: string, field: string): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const value = (JSON.parse(raw) as Record<string, unknown>)[field];
    return typeof value === 'number' ? value : null;
  } catch {
    return null;
  }
}

/** True once this phone has signed up. */
export function isDailyEmailSubscribed(): Promise<boolean> {
  return enqueue(async () => (await readRecord(Date.now())).subscribed);
}

/**
 * Called when Latest opens. Counts the day, then says whether the light
 * signup card should be on screen. Never true when the signup is not set up.
 */
export function checkDailyEmailPrompt(now = new Date()): Promise<boolean> {
  return enqueue(async () => {
    if (!dailyEmailEnabled()) return false;
    const today = localDayKey(now);
    const record = await readRecord(now.getTime());
    const counted = withDailyEmailOpenDay(record, today);
    const other = {
      reviewRequestedAt: await readTime(REVIEW_KEY, 'lastRequestedAt'),
      interstitialShownAt: await readTime(INTERSTITIAL_KEY, 'lastShownAt'),
    };
    const show = shouldShowDailyEmailPrompt(counted, now.getTime(), today, other);
    const next = show ? withDailyEmailShown(counted, now.getTime(), today) : counted;
    if (next !== record) await writeRecord(next);
    return show;
  });
}

/** True while the signup card is showing today, so the review sheet and full-screen ad wait. */
export function dailyEmailPromptIsUp(now = new Date()): Promise<boolean> {
  return enqueue(async () => {
    if (!dailyEmailEnabled()) return false;
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    return dailyEmailPromptBlocksOthers(parseRecord(raw, now.getTime()), localDayKey(now));
  });
}

export function dismissDailyEmailPrompt(): Promise<void> {
  return enqueue(async () => {
    const record = await readRecord(Date.now());
    await writeRecord({ ...record, dismissed: true });
    notify();
  });
}

export type SignupResult = { ok: true } | { ok: false; message: string };

/**
 * Sends the address to the Brevo hosted form. Brevo then emails a
 * confirmation link (double opt-in) and adds the address to the daily list.
 */
export async function signUpForDailyEmail(email: string): Promise<SignupResult> {
  if (!dailyEmailEnabled()) return { ok: false, message: 'The daily email is not available yet.' };
  if (!isValidEmail(email)) return { ok: false, message: 'Please enter a valid email address.' };
  try {
    const web = Platform.OS === 'web';
    const response = await fetch(DAILY_EMAIL_FORM_URL.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: brevoFormBody(email),
      // The website cannot read Brevo's reply across origins. The post still lands.
      ...(web ? { mode: 'no-cors' as RequestMode } : null),
    });
    if (!web && !response.ok) {
      return { ok: false, message: 'That did not go through. Please try again in a minute.' };
    }
    if (!web) {
      const text = await response.text().catch(() => '');
      try {
        const body = JSON.parse(text) as { success?: boolean };
        if (body && body.success === false) {
          return { ok: false, message: 'That did not go through. Please check the address and try again.' };
        }
      } catch {
        // Brevo may answer with a page instead of JSON. A 2xx still means it was accepted.
      }
    }
    await enqueue(async () => {
      const record = await readRecord(Date.now());
      await writeRecord({ ...record, subscribed: true });
    });
    notify();
    return { ok: true };
  } catch {
    return { ok: false, message: 'No connection. Please try again when you are online.' };
  }
}
