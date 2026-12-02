/**
 * When the Latest tab may show the light "Get the daily email" card.
 * Pure functions only, so scripts/daily-email-policy.test.mjs can run them.
 */

/** No card during the first few days after install. */
export const DAILY_EMAIL_MIN_INSTALL_AGE_MS = 3 * 24 * 60 * 60 * 1000;

/** Distinct days the app must have been opened first. */
export const DAILY_EMAIL_MIN_OPEN_DAYS = 3;

/** After the card is ignored, wait this long before showing it again. */
export const DAILY_EMAIL_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

/** Stop for good after the card has been shown on this many days. */
export const DAILY_EMAIL_MAX_SHOWS = 3;

/** Stay away for this long after a review sheet or a full-screen ad. */
export const DAILY_EMAIL_QUIET_AFTER_OTHER_MS = 24 * 60 * 60 * 1000;

export type DailyEmailRecord = {
  installedAt: number;
  openDays: string[];
  /** True after a successful signup, from Settings or the card. */
  subscribed: boolean;
  /** True after the person closes the card. It never comes back. */
  dismissed: boolean;
  /** Local YYYY-MM-DD the card was last shown, so it stays put for that day. */
  shownDay: string | null;
  lastShownAt: number | null;
  shows: number;
};

export type OtherPrompts = {
  /** Last time the native review sheet was requested, if ever. */
  reviewRequestedAt: number | null;
  /** Last time a full-screen ad was shown, if ever. */
  interstitialShownAt: number | null;
};

export function emptyDailyEmailRecord(now: number): DailyEmailRecord {
  return {
    installedAt: now,
    openDays: [],
    subscribed: false,
    dismissed: false,
    shownDay: null,
    lastShownAt: null,
    shows: 0,
  };
}

export function withDailyEmailOpenDay(record: DailyEmailRecord, day: string): DailyEmailRecord {
  if (record.openDays.includes(day)) return record;
  return { ...record, openDays: [...record.openDays, day].slice(-20) };
}

/**
 * True when the card may appear today. A card already shown today stays
 * visible for the rest of that day so it does not flicker away.
 */
export function shouldShowDailyEmailPrompt(
  record: DailyEmailRecord,
  now: number,
  today: string,
  other: OtherPrompts,
): boolean {
  if (record.subscribed || record.dismissed) return false;
  if (record.shownDay === today) return true;
  if (record.shows >= DAILY_EMAIL_MAX_SHOWS) return false;
  if (now - record.installedAt < DAILY_EMAIL_MIN_INSTALL_AGE_MS) return false;
  if (record.openDays.length < DAILY_EMAIL_MIN_OPEN_DAYS) return false;
  if (record.lastShownAt != null && now - record.lastShownAt < DAILY_EMAIL_SNOOZE_MS) return false;
  if (other.reviewRequestedAt != null && now - other.reviewRequestedAt < DAILY_EMAIL_QUIET_AFTER_OTHER_MS) return false;
  if (other.interstitialShownAt != null && now - other.interstitialShownAt < DAILY_EMAIL_QUIET_AFTER_OTHER_MS) return false;
  return true;
}

/** Record that the card appeared. Calling it again on the same day changes nothing. */
export function withDailyEmailShown(record: DailyEmailRecord, now: number, today: string): DailyEmailRecord {
  if (record.shownDay === today) return record;
  return { ...record, shownDay: today, lastShownAt: now, shows: record.shows + 1 };
}

/** While the card is on screen today, the review sheet and full-screen ad wait. */
export function dailyEmailPromptBlocksOthers(record: DailyEmailRecord, today: string): boolean {
  return !record.subscribed && !record.dismissed && record.shownDay === today;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const email = normalizeEmail(value);
  if (email.length < 6 || email.length > 254) return false;
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
    email,
  ) && !email.includes('..');
}

/** Body for a Brevo hosted form POST. email_address_check is Brevo's empty honeypot field. */
export function brevoFormBody(email: string): string {
  return `EMAIL=${encodeURIComponent(normalizeEmail(email))}&email_address_check=&locale=en`;
}
