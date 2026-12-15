import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DIGEST_MAX_STORIES,
  buildDigestHtml,
  buildDigestText,
  campaignName,
  campaignOnEasternDay,
  earlierDigestCampaign,
  easternClock,
  isMorningWindow,
  oneLine,
  pickDigestStories,
  rankStories,
  emailTitle,
  subjectFor,
} from './digest/build.mjs';

const HOUR = 60 * 60 * 1000;

function item(id, source, hoursAgo, now, extra = {}) {
  return {
    id,
    type: 'article',
    title: `Story ${id}`,
    summary: `Summary for story ${id}, with enough words to be a sentence. Second sentence.`,
    source,
    url: `https://example.com/${id}`,
    publishedAt: new Date(now.getTime() - hoursAgo * HOUR).toISOString(),
    paywalled: false,
    tags: [],
    ...extra,
  };
}

function day(items) {
  return { date: '2026-12-02', editions: [{ name: 'midnight', publishedAt: '2026-12-02T05:00:00Z', items }] };
}

test('7 AM Eastern lands in the window in both winter and summer', () => {
  assert.equal(isMorningWindow(new Date('2026-12-02T12:05:00Z')), true); // 7:05 EST
  assert.equal(isMorningWindow(new Date('2026-12-02T11:05:00Z')), false); // 6:05 EST
  assert.equal(isMorningWindow(new Date('2026-07-02T11:05:00Z')), true); // 7:05 EDT
  assert.equal(isMorningWindow(new Date('2026-07-02T14:05:00Z')), false); // 10:05 EDT
  assert.deepEqual(easternClock(new Date('2026-12-02T04:30:00Z')), { date: '2026-12-01', hour: 23 });
  assert.equal(campaignName('2026-12-02'), 'MNR Daily Headlines 2026-12-02');
});

test('one story per source, newest first, Mormon News Roundup exempt', () => {
  const now = new Date('2026-12-02T12:05:00Z');
  const ranked = rankStories([
    day([
      item('a', 'Wheat & Tares', 1, now),
      item('b', 'Wheat & Tares', 2, now),
      item('c', 'Mormon News Roundup', 3, now),
      item('d', 'Mormon News Roundup', 4, now),
      item('e', 'Deseret News', 5, now),
      item('a', 'Wheat & Tares', 1, now),
    ]),
  ]);
  assert.deepEqual(
    ranked.map((story) => story.id),
    ['a', 'c', 'd', 'e'],
  );
});

test('no new stories in the last day means no email', () => {
  const now = new Date('2026-12-02T12:05:00Z');
  assert.deepEqual(pickDigestStories([day([item('old', 'KSL', 30, now)])], now), []);
  assert.deepEqual(pickDigestStories([], now), []);
});

test('caps at eight, and tops up to five from the day before', () => {
  const now = new Date('2026-12-02T12:05:00Z');
  const many = Array.from({ length: 12 }, (_, index) => item(`n${index}`, `Source ${index}`, index + 1, now));
  assert.equal(pickDigestStories([day(many)], now).length, DIGEST_MAX_STORIES);

  const few = [
    item('new1', 'A', 2, now),
    item('new2', 'B', 3, now),
    item('old1', 'C', 30, now),
    item('old2', 'D', 40, now),
    item('ancient', 'E', 60, now),
  ];
  assert.deepEqual(
    pickDigestStories([day(few)], now).map((story) => story.id),
    ['new1', 'new2', 'old1', 'old2'],
  );
});

test('summaries become one clean line', () => {
  assert.equal(oneLine('Tom &amp; Jerry went home after a long day at the office. Then more.'), 'Tom & Jerry went home after a long day at the office.');
  assert.equal(
    oneLine('Mormon News Roundup examines the history of the Robert R. Mullen company and Watergate. More.'),
    'Mormon News Roundup examines the history of the Robert R. Mullen company and Watergate.',
  );
  const long = oneLine(`${'word '.repeat(60)}end.`);
  assert.ok(long.length <= 161);
  assert.ok(long.endsWith('…'));
  assert.equal(oneLine(''), '');
});

test('a list 11 campaign sent or scheduled today blocks a second send', () => {
  const today = '2026-12-15';
  const sentToday = {
    id: 4,
    status: 'sent',
    sentDate: '2026-12-15T15:00:00Z',
    recipients: { lists: [11] },
  };
  const scheduledToday = {
    id: 5,
    status: 'queued',
    scheduledAt: '2026-12-15T16:00:00Z',
    recipients: { listIds: [{ id: 11 }] },
  };
  const sentYesterday = {
    id: 6,
    status: 'sent',
    sentDate: '2026-12-15T04:30:00Z',
    recipients: { lists: [11] },
  };
  const draftTest = {
    id: 7,
    status: 'draft',
    sentDate: '2026-12-15T15:00:00Z',
    recipients: { lists: [11] },
  };
  const otherList = {
    id: 8,
    status: 'sent',
    sentDate: '2026-12-15T15:00:00Z',
    recipients: { lists: [99] },
  };
  assert.equal(campaignOnEasternDay(sentToday, today), true);
  assert.equal(campaignOnEasternDay(sentYesterday, today), false);
  assert.equal(campaignOnEasternDay(draftTest, today), false);
  assert.equal(earlierDigestCampaign([otherList, draftTest, sentYesterday], 11, today), null);
  assert.equal(earlierDigestCampaign([otherList, scheduledToday], 11, today)?.id, 5);
  assert.equal(earlierDigestCampaign([sentToday], 11, today)?.id, 4);
});

test('hashtags are stripped from email headlines', () => {
  assert.equal(emailTitle('Joseph Smith Claimed He Outdid Jesus #shorts'), 'Joseph Smith Claimed He Outdid Jesus');
  assert.equal(emailTitle('A #lds story about #mormon history'), 'A story about history');
  assert.equal(emailTitle('Temple news | #shorts'), 'Temple news');
  assert.equal(emailTitle('Temple news - #Shorts'), 'Temple news');
  assert.equal(emailTitle('One   two #lds'), 'One two');
  assert.equal(emailTitle('#shorts'), '');

  const now = new Date('2026-12-02T12:05:00Z');
  const stories = [item('h', 'WWD', 1, now, { title: 'Beauty evolution #shorts | ' })];
  assert.equal(subjectFor(stories), "Today's Mormon News: Beauty evolution");
  const html = buildDigestHtml(stories, now);
  assert.match(html, /Beauty evolution/);
  assert.equal(html.includes('#shorts'), false);
  assert.equal(buildDigestText(stories).includes('#shorts'), false);
});

test('the email has each headline, source, link, the App Store link, and the unsubscribe tag', () => {
  const now = new Date('2026-12-02T12:05:00Z');
  const stories = [
    item('x', 'Salt Lake Tribune', 1, now, { title: 'Church <b>news</b> & more' }),
    item('y', 'Mormon News Roundup', 2, now, { channel: 'Mormon News Roundup' }),
  ];
  const html = buildDigestHtml(stories, now);
  assert.match(html, /Church &lt;b&gt;news&lt;\/b&gt; &amp; more/);
  assert.match(html, /Salt Lake Tribune/);
  assert.match(html, /https:\/\/example\.com\/x/);
  assert.match(html, /https:\/\/apps\.apple\.com\/app\/id6828436962/);
  assert.match(html, /href="\{\{ unsubscribe \}\}"/);
  assert.equal(html.includes('https://mormonnewsroundup.org'), false);
  assert.match(html, /Summary for story x, with enough words to be a sentence\./);
  assert.ok(!html.includes('Second sentence'));
  assert.equal(subjectFor(stories), "Today's Mormon News: Church <b>news</b> & more");
});
