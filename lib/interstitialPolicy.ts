/** Show a full-screen ad after this many meaningful taps, at the next story close. */
export const INTERSTITIAL_TAP_THRESHOLD = 25;

/** Start loading the ad before the threshold so it is ready at the break. */
export const INTERSTITIAL_PRELOAD_AT = 15;

/** No more than this many interstitials on one calendar day. */
export const INTERSTITIAL_MAX_PER_DAY = 3;

/** Minimum quiet time between two interstitials. */
export const INTERSTITIAL_MIN_GAP_MS = 3 * 60 * 1000;

/** No interstitial during the first day after install. */
export const INTERSTITIAL_MIN_INSTALL_AGE_MS = 24 * 60 * 60 * 1000;

function localDayKey(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export type InterstitialRecord = {
  installedAt: number;
  /** True after the app has left the foreground at least once. */
  firstSessionOver: boolean;
  taps: number;
  /** Local calendar day of shownOnDay, YYYY-MM-DD. */
  day: string;
  shownOnDay: number;
  lastShownAt: number | null;
};

export function emptyInterstitialRecord(now: number): InterstitialRecord {
  return {
    installedAt: now,
    firstSessionOver: false,
    taps: 0,
    day: localDayKey(new Date(now)),
    shownOnDay: 0,
    lastShownAt: null,
  };
}

export function recordInterstitialTap(record: InterstitialRecord): InterstitialRecord {
  return { ...record, taps: record.taps + 1 };
}

export function markFirstSessionOver(record: InterstitialRecord): InterstitialRecord {
  if (record.firstSessionOver) return record;
  return { ...record, firstSessionOver: true };
}

function shownToday(record: InterstitialRecord, day: string): number {
  return record.day === day ? record.shownOnDay : 0;
}

export function shouldPreloadInterstitial(record: InterstitialRecord, now: number): boolean {
  if (!record.firstSessionOver) return false;
  if (now - record.installedAt < INTERSTITIAL_MIN_INSTALL_AGE_MS) return false;
  if (record.taps < INTERSTITIAL_PRELOAD_AT) return false;
  const day = localDayKey(new Date(now));
  return shownToday(record, day) < INTERSTITIAL_MAX_PER_DAY;
}

export type InterstitialSkip =
  | 'ads-removed'
  | 'review'
  | 'not-loaded'
  | 'first-session'
  | 'first-day'
  | 'tap-count'
  | 'daily-cap'
  | 'too-soon';

/**
 * Whether the story-close break may present an interstitial.
 * A skip never blocks the screen; the caller simply does not show an ad.
 */
export function interstitialDecision(
  record: InterstitialRecord,
  now: number,
  options: { adsRemoved: boolean; reviewShown: boolean; adLoaded: boolean },
): { show: true } | { show: false; reason: InterstitialSkip } {
  if (options.adsRemoved) return { show: false, reason: 'ads-removed' };
  if (options.reviewShown) return { show: false, reason: 'review' };
  if (!options.adLoaded) return { show: false, reason: 'not-loaded' };
  if (!record.firstSessionOver) return { show: false, reason: 'first-session' };
  if (now - record.installedAt < INTERSTITIAL_MIN_INSTALL_AGE_MS) return { show: false, reason: 'first-day' };
  if (record.taps < INTERSTITIAL_TAP_THRESHOLD) return { show: false, reason: 'tap-count' };
  const day = localDayKey(new Date(now));
  if (shownToday(record, day) >= INTERSTITIAL_MAX_PER_DAY) return { show: false, reason: 'daily-cap' };
  if (record.lastShownAt != null && now - record.lastShownAt < INTERSTITIAL_MIN_GAP_MS) {
    return { show: false, reason: 'too-soon' };
  }
  return { show: true };
}

export function afterInterstitialShown(record: InterstitialRecord, now: number): InterstitialRecord {
  const day = localDayKey(new Date(now));
  return {
    ...record,
    taps: 0,
    day,
    shownOnDay: shownToday(record, day) + 1,
    lastShownAt: now,
  };
}
