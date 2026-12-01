import assert from 'node:assert/strict';
import test from 'node:test';

import {
  INTERSTITIAL_MAX_PER_DAY,
  INTERSTITIAL_MIN_GAP_MS,
  INTERSTITIAL_MIN_INSTALL_AGE_MS,
  INTERSTITIAL_TAP_THRESHOLD,
  afterInterstitialShown,
  emptyInterstitialRecord,
  interstitialDecision,
  recordInterstitialTap,
  shouldPreloadInterstitial,
} from '../lib/interstitialPolicy.ts';
import { localDayKey } from '../lib/reviewPolicy.ts';

const DAY = 24 * 60 * 60 * 1000;
const readyOptions = { adsRemoved: false, reviewShown: false, adLoaded: true };

function ready(now) {
  return {
    ...emptyInterstitialRecord(now - 2 * DAY),
    firstSessionOver: true,
    taps: INTERSTITIAL_TAP_THRESHOLD,
    day: localDayKey(new Date(now)),
    shownOnDay: 0,
    lastShownAt: null,
  };
}

test('an interstitial waits for 25 taps, a finished first session, and a full day', () => {
  const now = Date.parse('2026-12-20T18:00:00Z');
  const record = ready(now);
  assert.deepEqual(interstitialDecision(record, now, readyOptions), { show: true });

  assert.equal(interstitialDecision({ ...record, taps: INTERSTITIAL_TAP_THRESHOLD - 1 }, now, readyOptions).show, false);
  assert.equal(interstitialDecision({ ...record, firstSessionOver: false }, now, readyOptions).reason, 'first-session');
  assert.equal(
    interstitialDecision({ ...record, installedAt: now - INTERSTITIAL_MIN_INSTALL_AGE_MS + 1000 }, now, readyOptions).reason,
    'first-day',
  );
});

test('an interstitial stays quiet for removed ads, a review sheet, or an unloaded ad', () => {
  const now = Date.parse('2026-12-20T18:00:00Z');
  const record = ready(now);
  assert.equal(interstitialDecision(record, now, { ...readyOptions, adsRemoved: true }).reason, 'ads-removed');
  assert.equal(interstitialDecision(record, now, { ...readyOptions, reviewShown: true }).reason, 'review');
  assert.equal(interstitialDecision(record, now, { ...readyOptions, adLoaded: false }).reason, 'not-loaded');
});

test('an interstitial is capped at three a day and three minutes apart', () => {
  const now = Date.parse('2026-12-20T18:00:00Z');
  const record = ready(now);
  assert.equal(
    interstitialDecision({ ...record, shownOnDay: INTERSTITIAL_MAX_PER_DAY }, now, readyOptions).reason,
    'daily-cap',
  );
  assert.equal(
    interstitialDecision(
      { ...record, shownOnDay: INTERSTITIAL_MAX_PER_DAY, day: '2000-01-01' },
      now,
      readyOptions,
    ).show,
    true,
  );
  assert.equal(
    interstitialDecision({ ...record, lastShownAt: now - INTERSTITIAL_MIN_GAP_MS + 1000 }, now, readyOptions).reason,
    'too-soon',
  );
  assert.equal(
    interstitialDecision({ ...record, lastShownAt: now - INTERSTITIAL_MIN_GAP_MS }, now, readyOptions).show,
    true,
  );
});

test('showing an interstitial clears the tap count', () => {
  const now = Date.parse('2026-12-20T18:00:00Z');
  let record = ready(now);
  record = recordInterstitialTap(record);
  const next = afterInterstitialShown(record, now);
  assert.equal(next.taps, 0);
  assert.equal(next.shownOnDay, 1);
  assert.equal(next.lastShownAt, now);
  assert.equal(shouldPreloadInterstitial({ ...ready(now), taps: 14 }, now), false);
  assert.equal(shouldPreloadInterstitial({ ...ready(now), taps: 15 }, now), true);
});
