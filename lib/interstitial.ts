import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  afterInterstitialShown,
  emptyInterstitialRecord,
  interstitialDecision,
  markFirstSessionOver,
  recordInterstitialTap,
  shouldPreloadInterstitial,
  type InterstitialRecord,
} from '@/lib/interstitialPolicy';
import { localDayKey } from '@/lib/reviewPolicy';
import { canUseNativeAds } from '@/lib/runtime';

const STORAGE_KEY = 'mnr.interstitial.v1';
const ADS_REMOVED_KEY = 'mnr.adsRemoved.v1';

let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function parseRecord(raw: string | null, now: number): InterstitialRecord {
  if (!raw) return emptyInterstitialRecord(now);
  try {
    const value = JSON.parse(raw) as Partial<InterstitialRecord>;
    if (!value || typeof value.installedAt !== 'number') return emptyInterstitialRecord(now);
    return {
      installedAt: value.installedAt,
      firstSessionOver: value.firstSessionOver === true,
      taps: typeof value.taps === 'number' && value.taps > 0 ? Math.floor(value.taps) : 0,
      day: typeof value.day === 'string' ? value.day : localDayKey(new Date(now)),
      shownOnDay: typeof value.shownOnDay === 'number' && value.shownOnDay > 0 ? Math.floor(value.shownOnDay) : 0,
      lastShownAt: typeof value.lastShownAt === 'number' ? value.lastShownAt : null,
    };
  } catch {
    return emptyInterstitialRecord(now);
  }
}

async function readRecord(now: number): Promise<InterstitialRecord> {
  return parseRecord(await AsyncStorage.getItem(STORAGE_KEY), now);
}

async function writeRecord(record: InterstitialRecord): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(record));
}

async function adsRemoved(): Promise<boolean> {
  return (await AsyncStorage.getItem(ADS_REMOVED_KEY)) === '1';
}

function preloadIfNeeded(record: InterstitialRecord, now: number): void {
  if (!canUseNativeAds()) return;
  if (!shouldPreloadInterstitial(record, now)) return;
  void import('@/lib/interstitialPresenter').then((presenter) => presenter.preloadInterstitial());
}

/** Remember install time. Does not show an ad. */
export function noteInterstitialInstall(now = new Date()): Promise<void> {
  return enqueue(async () => {
    const existing = await AsyncStorage.getItem(STORAGE_KEY);
    if (existing) return;
    await writeRecord(emptyInterstitialRecord(now.getTime()));
  });
}

/** The first foreground run is over once the app leaves the foreground. */
export function noteInterstitialBackground(): Promise<void> {
  return enqueue(async () => {
    const now = Date.now();
    const record = await readRecord(now);
    const next = markFirstSessionOver(record);
    if (next !== record) await writeRecord(next);
  });
}

/** Story opens, tab switches, link taps, and pull-to-refresh. */
export function recordMeaningfulTap(now = new Date()): Promise<void> {
  return enqueue(async () => {
    const record = await readRecord(now.getTime());
    const next = recordInterstitialTap(record);
    await writeRecord(next);
    if (!(await adsRemoved())) preloadIfNeeded(next, now.getTime());
  });
}

/**
 * Call only after a story has closed and the list is on screen again.
 * If a review sheet was just requested, pass reviewShown so this ad is skipped.
 */
export function maybeShowInterstitial(reviewShown: boolean, now = new Date()): Promise<boolean> {
  return enqueue(async () => {
    if (!canUseNativeAds()) return false;
    const record = await readRecord(now.getTime());
    const removed = await adsRemoved();
    const presenter = await import('@/lib/interstitialPresenter');
    const adLoaded = !removed && !reviewShown && presenter.interstitialIsLoaded();
    const decision = interstitialDecision(record, now.getTime(), {
      adsRemoved: removed,
      reviewShown,
      adLoaded,
    });
    if (!decision.show) return false;
    const shown = await presenter.showPreloadedInterstitial();
    if (!shown) return false;
    await writeRecord(afterInterstitialShown(record, now.getTime()));
    return true;
  });
}
