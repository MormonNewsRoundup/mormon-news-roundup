import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DAILY_EMAIL_MAX_SHOWS,
  DAILY_EMAIL_SNOOZE_MS,
  brevoFormBody,
  dailyEmailPromptBlocksOthers,
  emptyDailyEmailRecord,
  isValidEmail,
  shouldShowDailyEmailPrompt,
  withDailyEmailOpenDay,
  withDailyEmailShown,
} from '../lib/dailyEmailPolicy.ts';

const DAY = 24 * 60 * 60 * 1000;
const NONE = { reviewRequestedAt: null, interstitialShownAt: null };

function ready(now) {
  let record = emptyDailyEmailRecord(now - 4 * DAY);
  for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) record = withDailyEmailOpenDay(record, day);
  return record;
}

test('the card waits for three open days and three days after install', () => {
  const now = Date.parse('2026-12-05T15:00:00Z');
  const record = ready(now);
  assert.equal(shouldShowDailyEmailPrompt(record, now, '2026-12-05', NONE), true);
  assert.equal(
    shouldShowDailyEmailPrompt({ ...record, openDays: record.openDays.slice(0, 2) }, now, '2026-12-05', NONE),
    false,
  );
  assert.equal(shouldShowDailyEmailPrompt({ ...record, installedAt: now - 2 * DAY }, now, '2026-12-05', NONE), false);
});

test('signing up or closing the card stops it for good', () => {
  const now = Date.parse('2026-12-05T15:00:00Z');
  const shown = withDailyEmailShown(ready(now), now, '2026-12-05');
  assert.equal(shouldShowDailyEmailPrompt({ ...shown, subscribed: true }, now, '2026-12-05', NONE), false);
  assert.equal(shouldShowDailyEmailPrompt({ ...shown, dismissed: true }, now, '2026-12-05', NONE), false);
  const later = now + 60 * DAY;
  assert.equal(shouldShowDailyEmailPrompt({ ...shown, dismissed: true }, later, '2026-02-03', NONE), false);
});

test('a shown card stays for the day, then snoozes two weeks, and stops after three days', () => {
  const now = Date.parse('2026-12-05T15:00:00Z');
  let record = withDailyEmailShown(ready(now), now, '2026-12-05');
  assert.equal(withDailyEmailShown(record, now + 1000, '2026-12-05'), record);
  assert.equal(shouldShowDailyEmailPrompt(record, now + 3600_000, '2026-12-05', NONE), true);
  assert.equal(shouldShowDailyEmailPrompt(record, now + DAY, '2026-12-06', NONE), false);
  assert.equal(shouldShowDailyEmailPrompt(record, now + DAILY_EMAIL_SNOOZE_MS, '2026-12-19', NONE), true);

  record = { ...record, shows: DAILY_EMAIL_MAX_SHOWS, shownDay: '2026-11-01', lastShownAt: now - 90 * DAY };
  assert.equal(shouldShowDailyEmailPrompt(record, now, '2026-12-05', NONE), false);
});

test('the card stays away for a day after a review sheet or a full-screen ad', () => {
  const now = Date.parse('2026-12-05T15:00:00Z');
  const record = ready(now);
  assert.equal(
    shouldShowDailyEmailPrompt(record, now, '2026-12-05', { reviewRequestedAt: now - 3600_000, interstitialShownAt: null }),
    false,
  );
  assert.equal(
    shouldShowDailyEmailPrompt(record, now, '2026-12-05', { reviewRequestedAt: null, interstitialShownAt: now - 60_000 }),
    false,
  );
  assert.equal(
    shouldShowDailyEmailPrompt(record, now, '2026-12-05', { reviewRequestedAt: now - 2 * DAY, interstitialShownAt: now - 2 * DAY }),
    true,
  );
});

test('while the card is up today, the review sheet and the ad wait', () => {
  const now = Date.parse('2026-12-05T15:00:00Z');
  const shown = withDailyEmailShown(ready(now), now, '2026-12-05');
  assert.equal(dailyEmailPromptBlocksOthers(shown, '2026-12-05'), true);
  assert.equal(dailyEmailPromptBlocksOthers(shown, '2026-12-06'), false);
  assert.equal(dailyEmailPromptBlocksOthers({ ...shown, dismissed: true }, '2026-12-05'), false);
  assert.equal(dailyEmailPromptBlocksOthers({ ...shown, subscribed: true }, '2026-12-05'), false);
  assert.equal(dailyEmailPromptBlocksOthers(ready(now), '2026-12-05'), false);
});

test('email checks and the Brevo form body', () => {
  assert.equal(isValidEmail('  Reader@Example.com '), true);
  assert.equal(isValidEmail('a@b.co'), true);
  assert.equal(isValidEmail('nope'), false);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail('a..b@example.com'), false);
  assert.equal(isValidEmail('a b@example.com'), false);
  assert.equal(brevoFormBody(' Reader+mnr@Example.com '), 'EMAIL=reader%2Bmnr%40example.com&email_address_check=&locale=en');
});
