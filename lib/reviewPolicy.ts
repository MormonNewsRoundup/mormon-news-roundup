/** Days the app must have been opened before a review can be requested. */
export const MIN_OPEN_DAYS = 5;

/** Distinct stories the person must have opened. */
export const MIN_STORIES = 5;

/** No request during the first week after install. */
export const MIN_INSTALL_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** No second request inside this window, even after an update. */
export const MIN_BETWEEN_REQUESTS_MS = 120 * 24 * 60 * 60 * 1000;

export type ReviewRecord = {
  installedAt: number;
  openDays: string[];
  storyIds: string[];
  lastRequestedAt: number | null;
  lastRequestedVersion: string | null;
};

export function localDayKey(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function emptyReviewRecord(now: number): ReviewRecord {
  return {
    installedAt: now,
    openDays: [],
    storyIds: [],
    lastRequestedAt: null,
    lastRequestedVersion: null,
  };
}

export function withOpenDay(record: ReviewRecord, day: string): ReviewRecord {
  if (record.openDays.includes(day)) return record;
  return { ...record, openDays: [...record.openDays, day].slice(-40) };
}

export function withStory(record: ReviewRecord, storyId: string): ReviewRecord {
  if (!storyId || record.storyIds.includes(storyId)) return record;
  return { ...record, storyIds: [...record.storyIds, storyId].slice(-40) };
}

/**
 * True when this moment is allowed to call the native review API.
 * The caller still has to be returning from a story, and the platform
 * still has to report that the sheet is available.
 */
export function canRequestReview(record: ReviewRecord, now: number, version: string): boolean {
  if (record.openDays.length < MIN_OPEN_DAYS) return false;
  if (record.storyIds.length < MIN_STORIES) return false;
  if (now - record.installedAt < MIN_INSTALL_AGE_MS) return false;
  if (record.lastRequestedAt != null && now - record.lastRequestedAt < MIN_BETWEEN_REQUESTS_MS) return false;
  if (record.lastRequestedVersion != null && record.lastRequestedVersion === version) return false;
  return true;
}
