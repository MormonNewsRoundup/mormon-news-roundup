import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MIN_BETWEEN_REQUESTS_MS,
  MIN_INSTALL_AGE_MS,
  canRequestReview,
  emptyReviewRecord,
  localDayKey,
  withOpenDay,
  withStory,
} from '../lib/reviewPolicy.ts';

const DAY = 24 * 60 * 60 * 1000;

function ready(now) {
  let record = emptyReviewRecord(now - 8 * DAY);
  for (let index = 0; index < 5; index += 1) {
    record = withOpenDay(record, `2026-12-${String(index + 1).padStart(2, '0')}`);
    record = withStory(record, `story-${index}`);
  }
  return record;
}

test('a review waits for five days, five stories, and a week after install', () => {
  const now = Date.parse('2026-12-20T15:00:00Z');
  const record = ready(now);
  assert.equal(canRequestReview(record, now, '1.0.4'), true);

  assert.equal(canRequestReview({ ...record, openDays: record.openDays.slice(0, 4) }, now, '1.0.4'), false);
  assert.equal(canRequestReview({ ...record, storyIds: record.storyIds.slice(0, 4) }, now, '1.0.4'), false);
  assert.equal(canRequestReview({ ...record, installedAt: now - MIN_INSTALL_AGE_MS + 1000 }, now, '1.0.4'), false);
});

test('a review is not requested again inside 120 days or on the same version', () => {
  const now = Date.parse('2026-12-20T15:00:00Z');
  const record = ready(now);
  assert.equal(
    canRequestReview({ ...record, lastRequestedAt: now - MIN_BETWEEN_REQUESTS_MS + DAY, lastRequestedVersion: '1.0.3' }, now, '1.0.4'),
    false,
  );
  assert.equal(
    canRequestReview({ ...record, lastRequestedAt: now - MIN_BETWEEN_REQUESTS_MS - DAY, lastRequestedVersion: '1.0.4' }, now, '1.0.4'),
    false,
  );
  assert.equal(
    canRequestReview({ ...record, lastRequestedAt: now - MIN_BETWEEN_REQUESTS_MS - DAY, lastRequestedVersion: '1.0.3' }, now, '1.0.4'),
    true,
  );
});

test('opening the same story or the same day does not add another count', () => {
  const record = withStory(withStory(emptyReviewRecord(1), 'a'), 'a');
  assert.deepEqual(record.storyIds, ['a']);
  const days = withOpenDay(withOpenDay(record, '2026-12-01'), '2026-12-01');
  assert.deepEqual(days.openDays, ['2026-12-01']);
  assert.equal(localDayKey(new Date(2026, 11, 2, 23, 30)), '2026-12-02');
});
