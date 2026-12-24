import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { gatherCandidates } from './curate/gather.mjs';
import { resolveGoogleNewsUrl } from './curate/google-news.mjs';
import { sourceCardJpeg, toFeedJpeg } from './curate/images.mjs';
import { parseFeed } from './curate/parse-feed.mjs';
import { toFeedItem, withDate } from './curate/publish.mjs';
import {
  attribution,
  byuSportsRank,
  chooseItems,
  descriptionSummary,
  dropExcessByuSports,
  dropRepeats,
  firstSentences,
  isBoxScore,
  isByuSports,
  isGenericSports,
  isShoppingPost,
  isTitleEcho,
  redditImagesEnabled,
  rejectionReason,
  sameGameResult,
  sameStory,
  similarTitle,
  sourceKey,
  sourcePreference,
  storyPreference,
  stripPublisherSuffix,
  templateSummary,
  usableSummary,
} from './curate/rules.mjs';
import { attachRedditImages, curate } from './curate/run.mjs';
import { editionsToPublish } from './curate/publish.mjs';
import { parseSelectionText } from './curate/gemini.mjs';
import { articleImageUrls, imageSize, looksLikeIcon, originalArticleLink } from './curate/thumbnails.mjs';
import { editionDue, editionPublishedAt, etDate } from './curate/time.mjs';
import { ogImageFromHtml, paywallFromHtml } from './curate/validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function candidate(overrides) {
  return {
    candidateId: overrides.candidateId || overrides.title,
    type: 'article',
    title: 'A church finance story',
    url: `https://example.com/${overrides.candidateId || overrides.title}`,
    source: 'Example News',
    publishedAt: '2026-11-24T15:00:00.000Z',
    description: 'Details from the source.',
    show: 'example news',
    ownChannel: false,
    short: false,
    generallyUnquotable: false,
    culturalHall: false,
    culturalHallNews: false,
    church: false,
    tribune: false,
    blog: false,
    satire: false,
    subreddit: '',
    newsy: false,
    score: 3,
    ...overrides,
  };
}

const openCaps = { blockedShows: new Set(), allowReddit: true, satireAllowed: true };

test('Eastern Time schedule covers both EST and EDT', () => {
  assert.equal(editionPublishedAt('2026-11-25', 'midnight'), '2026-11-25T05:00:00.000Z');
  assert.equal(editionPublishedAt('2026-11-25', 'noon'), '2026-11-25T17:00:00.000Z');
  assert.equal(editionPublishedAt('2026-07-15', 'midnight'), '2026-07-15T04:00:00.000Z');
  assert.equal(editionPublishedAt('2026-07-15', 'noon'), '2026-07-15T16:00:00.000Z');

  assert.deepEqual(editionDue(new Date('2026-11-25T05:20:00.000Z')), { edition: 'midnight', date: '2026-11-25' });
  assert.deepEqual(editionDue(new Date('2026-11-25T14:32:00.000Z')), { edition: 'midnight', date: '2026-11-25' });
  assert.deepEqual(editionDue(new Date('2026-11-25T15:46:00.000Z')), { edition: 'midnight', date: '2026-11-25' });
  assert.deepEqual(editionDue(new Date('2026-11-25T04:20:00.000Z')), { edition: 'noon', date: '2026-11-24' });
  assert.deepEqual(editionDue(new Date('2026-07-15T04:20:00.000Z')), { edition: 'midnight', date: '2026-07-15' });
  assert.deepEqual(editionDue(new Date('2026-07-15T05:20:00.000Z')), { edition: 'midnight', date: '2026-07-15' });
  assert.deepEqual(editionDue(new Date('2026-11-25T17:20:00.000Z')), { edition: 'noon', date: '2026-11-25' });
  assert.deepEqual(editionDue(new Date('2026-07-15T16:20:00.000Z')), { edition: 'noon', date: '2026-07-15' });
  assert.deepEqual(editionDue(new Date('2026-07-15T17:20:00.000Z')), { edition: 'noon', date: '2026-07-15' });
  assert.equal(etDate('2026-11-24T02:30:06.000Z'), '2026-11-23');
  assert.deepEqual(editionsToPublish(null, 'noon'), ['midnight', 'noon']);
  assert.deepEqual(editionsToPublish({ editions: [{ name: 'midnight' }] }, 'noon'), ['noon']);
  assert.deepEqual(editionsToPublish({ editions: [{ name: 'midnight' }, { name: 'noon' }] }, 'noon'), []);
  assert.deepEqual(editionsToPublish({ editions: [{ name: 'midnight' }] }, 'midnight'), []);
});

test('a late runner exits before Gemini when the due edition is already published', async () => {
  const lateMorning = await curate({ now: '2026-11-25T15:46:00.000Z', env: {}, readRoot: root });
  assert.equal(lateMorning.action, 'already-published');
  assert.match(lateMorning.summary, /Not calling Gemini/);
  assert.match(lateMorning.summary, /midnight/);
  const afternoon = await curate({ now: '2026-11-25T18:05:00.000Z', env: {}, readRoot: root });
  assert.equal(afternoon.action, 'already-published');
  assert.match(afternoon.summary, /noon/);
  assert.match(afternoon.summary, /Not calling Gemini/);
  const early = await curate({ now: '2026-11-25T04:20:00.000Z', env: {}, readRoot: root });
  assert.equal(early.action, 'already-published');
  const published = await curate({
    edition: 'noon',
    date: '2026-11-24',
    offline: true,
    readRoot: root,
    now: '2026-11-24T17:20:00.000Z',
  });
  assert.equal(published.action, 'already-published');
  await assert.rejects(
    () => curate({
      edition: 'noon',
      date: '2026-12-01',
      offline: false,
      env: {},
      readRoot: root,
      now: '2026-12-01T17:20:00.000Z',
    }),
    /GEMINI_API_KEY is missing/,
  );
});

test('caps keep one own-channel video, one of each subreddit, and the source limits', () => {
  assert.equal(redditImagesEnabled({}), true);
  assert.equal(redditImagesEnabled({ CURATE_REDDIT_IMAGES: '0' }), false);

  const pool = [
    candidate({ candidateId: 'short', type: 'video', source: 'Mormon News Roundup', ownChannel: true, short: true, show: 'own-channel', url: 'https://www.youtube.com/shorts/aaa', title: 'Short take' }),
    candidate({ candidateId: 'long', type: 'video', source: 'Mormon News Roundup', ownChannel: true, short: false, show: 'own-channel', url: 'https://www.youtube.com/watch?v=bbb', title: 'Nightly episode' }),
    candidate({ candidateId: 'gu1', type: 'video', source: 'Generally Unquotable', generallyUnquotable: true, show: 'generally-unquotable', title: 'First GU', description: 'A video essay about temple garments.' }),
    candidate({ candidateId: 'gu2', type: 'video', source: 'Generally Unquotable', generallyUnquotable: true, show: 'generally-unquotable', title: 'Second GU', description: 'A second video about a mission president.' }),
    candidate({ candidateId: 'ex1', type: 'reddit', source: 'r/exmormon', subreddit: 'r/exmormon', newsy: true, title: 'Lawsuit thread', description: 'A poster describes a records request.', url: 'https://www.reddit.com/r/exmormon/comments/aaa111/lawsuit/' }),
    candidate({ candidateId: 'ex2', type: 'reddit', source: 'r/exmormon', subreddit: 'r/exmormon', title: 'Another thread', description: 'A poster asks about ward council.', url: 'https://www.reddit.com/r/exmormon/comments/bbb222/another/' }),
    candidate({ candidateId: 'mo', type: 'reddit', source: 'r/mormon', subreddit: 'r/mormon', newsy: true, title: 'Policy thread', description: 'A poster quotes a handbook change.', url: 'https://www.reddit.com/r/mormon/comments/ccc333/policy/' }),
    candidate({ candidateId: 'land', type: 'podcast', source: 'Mormon Land', tribune: true, show: 'mormon-land', title: 'Mormon Land interview', description: 'Hosts interview a historian about Nauvoo.' }),
    candidate({ candidateId: 'trib1', source: 'The Salt Lake Tribune', tribune: true, title: 'Tribune lawsuit one', description: 'A filing names Ensign Peak advisers.' }),
    candidate({ candidateId: 'trib2', source: 'The Salt Lake Tribune', tribune: true, title: 'Tribune lawsuit two', description: 'A second filing concerns a Utah stake.' }),
    candidate({ candidateId: 'trib3', source: 'The Salt Lake Tribune', tribune: true, title: 'Tribune lawsuit three', description: 'A third filing involves a Provo landlord.' }),
    candidate({ candidateId: 'blog1', blog: true, source: 'By Common Consent', show: 'by-common-consent', title: 'A consent essay', description: 'The author argues about Sunday meetings.' }),
    candidate({ candidateId: 'blog2', blog: true, source: 'Wheat & Tares', show: 'wheat-and-tares', title: 'A wheat essay', description: 'The author writes about Relief Society.' }),
    candidate({ candidateId: 'blog3', blog: true, source: 'Times & Seasons', show: 'times-and-seasons', title: 'A seasons essay', description: 'The author comments on scripture study.' }),
    candidate({ candidateId: 'bee', satire: true, source: 'The Babylon Bee', title: 'Bee headline', description: 'A satire piece about ward potlucks.' }),
    candidate({ candidateId: 'bee2', satire: true, source: 'The Babylon Bee', title: 'Second bee', description: 'Another satire piece about youth camp.' }),
    candidate({ candidateId: 'church1', church: true, source: 'Deseret News', title: 'Church notes one', description: 'A report on a new visitors center.' }),
    candidate({ candidateId: 'church2', church: true, source: 'KSL', title: 'Church notes two', description: 'A report on choir tickets.' }),
    candidate({ candidateId: 'church3', church: true, source: 'Church News', title: 'Church notes three', description: 'A report on a youth conference.' }),
    candidate({ candidateId: 'church4', church: true, source: 'Church News', title: 'Major lawsuit against the church', major: true, description: 'A lawsuit was filed over abuse reports.' }),
    candidate({ candidateId: 'pod', type: 'podcast', source: 'Radio Free Mormon', show: 'radio-free-mormon', title: 'Hotline lawyer', description: 'The host interviews a hotline attorney.' }),
    candidate({ candidateId: 'hall', type: 'podcast', source: 'The Cultural Hall', culturalHall: true, culturalHallNews: false, show: 'cultural-hall', title: 'Old history chat', description: 'A conversation about pioneer diaries.' }),
  ];
  const chosen = chooseItems(pool, [], openCaps);
  const ids = chosen.map((item) => item.candidateId);
  assert.equal(chosen.filter((item) => item.ownChannel).length, 1);
  assert.equal(chosen.find((item) => item.ownChannel).candidateId, 'long');
  assert.equal(chosen.filter((item) => item.generallyUnquotable).length, 1);
  assert.equal(chosen.filter((item) => item.subreddit === 'r/exmormon').length, 1);
  assert.equal(chosen.filter((item) => item.subreddit === 'r/mormon').length, 1);
  assert.ok(chosen.filter((item) => item.tribune).length <= 3);
  assert.ok(chosen.filter((item) => item.blog).length <= 2);
  assert.ok(chosen.filter((item) => item.satire).length <= 1);
  assert.ok(chosen.filter((item) => item.church).length <= 4);
  assert.equal(ids.includes('hall'), false);
  assert.equal(chosen.filter((item) => item.ownChannel && item.satire).length, 0);

  const olderStories = candidate({
    id: 'old-stories',
    type: 'podcast',
    source: 'Mormon Stories Podcast',
    show: 'mormon-stories',
    publishedAt: '2026-11-27T18:00:00.000Z',
    title: 'An earlier episode',
  });
  assert.equal(
    rejectionReason(
      candidate({ type: 'video', source: 'Mormon Stories Podcast', show: 'mormon-stories', publishedAt: '2026-11-27T20:00:00.000Z', title: 'A later episode' }),
      [],
      [],
      { ...openCaps, headlineItems: [olderStories] },
    ),
    'repeat-source',
  );
  assert.equal(
    rejectionReason(
      candidate({ type: 'video', source: 'Mormon News Roundup', ownChannel: true, show: 'own-channel', publishedAt: '2026-11-27T21:00:00.000Z', title: 'Tonight episode' }),
      [],
      [],
      {
        ...openCaps,
        headlineItems: [candidate({ id: 'old-own', type: 'video', source: 'Mormon News Roundup', ownChannel: true, show: 'own-channel', publishedAt: '2026-11-27T12:00:00.000Z' })],
      },
    ),
    '',
  );
  assert.equal(sourceKey('Wheat & Tares'), sourceKey('The Wheat and Tares'));
});

test('one source in the newest headlines, sports and deals stay out, and descriptions replace templates', () => {
  const own = candidate({
    candidateId: 'own',
    type: 'video',
    source: 'Mormon News Roundup',
    ownChannel: true,
    show: 'own-channel',
    title: 'Nightly episode',
  });
  const headlines = [
    'Lawsuit over tithing receipts',
    'Excommunication of a mission president',
    'Temple zoning protest in Fairview',
    'Ensign Peak investment disclosure',
    'Abuse hotline recording released',
    'Honor code investigation findings',
    'Apostle statement about garments',
    'Settlement memo from the law firm',
  ];
  const articles = headlines.map((title, index) => candidate({
    candidateId: `article-${index}`,
    type: 'article',
    source: `Outlet ${index}`,
    show: `outlet-${index}`,
    title,
  }));
  const chosen = chooseItems([
    candidate({ candidateId: 'md1', type: 'podcast', source: 'Mormon Discussions', show: 'mormon-discussions', title: 'Court hearing on the trademark case' }),
    candidate({ candidateId: 'md2', type: 'podcast', source: 'Mormon Discussion Inc.', show: 'mormon-discussions', title: 'Glenn Beck and the on-air apology' }),
    ...articles,
  ], [own], { ...openCaps, editionName: 'noon' });
  assert.equal(chosen.filter((item) => item.show === 'mormon-discussions').length, 2);

  const thin = chooseItems([
    candidate({ candidateId: 'only1', type: 'podcast', source: 'Mormon Discussions', show: 'mormon-discussions', title: 'Trademark hearing about the church filing' }),
    candidate({ candidateId: 'only2', type: 'podcast', source: 'Mormon Discussions', show: 'mormon-discussions', title: 'Separate interview about an apostle apology' }),
  ], [own], { ...openCaps, editionName: 'noon' });
  assert.equal(thin.filter((item) => item.source === 'Mormon Discussions').length, 1);

  assert.equal(isGenericSports({ title: 'CFP Chair Groups BYU in 4 Team Debate', description: '' }), false);
  assert.equal(isGenericSports({ title: 'Week 13 picks: BYU cover and betting trends', description: '' }), true);
  assert.equal(isGenericSports({ title: 'BYU honor code football scandal leads to a lawsuit', description: '' }), false);
  assert.equal(isGenericSports({ title: 'Will BYU produce a complete game against Cincinnati? It better', description: '', source: 'Yahoo Sports', url: 'https://sports.yahoo.com/college-football/articles/byu' }), false);
  assert.equal(isGenericSports({ title: 'BYU football preview against Cincinnati', description: 'A game preview of the matchup.' }), false);
  assert.equal(isShoppingPost({ title: 'Disney+ Black Friday deal: Get Marvel, Star Wars, and more for just $5 a month', description: '' }), true);
  assert.equal(isShoppingPost({ title: 'Church and state reach a plea deal in the lawsuit', description: '' }), false);
  const echo = {
    title: 'Mormon Wives’ Whitney Leavitt Transforms Into a Blonde for Broadway’s ‘Just In Time’',
    source: 'Us Weekly',
    description: 'Mormon Wives’ Whitney Leavitt Transforms Into a Blonde for Broadway’s ‘Just In Time’ &nbsp;&nbsp; Us Weekly.',
  };
  assert.equal(isTitleEcho(echo.description, echo), true);
  const fromPage = descriptionSummary({
    ...echo,
    pageDescription: 'Us Weekly says Whitney Leavitt of The Secret Lives of Mormon Wives went blonde for her Broadway role in Just in Time.',
  });
  assert.match(fromPage, /went blonde for her Broadway role/);
  assert.doesNotMatch(fromPage, /nbsp/);
  assert.equal(stripPublisherSuffix('Temple Square is open for Christmas - LDS Living', 'LDS Living'), 'Temple Square is open for Christmas');
  const fromDescription = descriptionSummary(candidate({
    source: 'The Salt Lake Tribune',
    title: 'Judge questions a trademark filing - The Salt Lake Tribune',
    description: 'The Salt Lake Tribune says a federal judge questioned the church trademark filing.',
  }));
  assert.match(fromDescription, /federal judge questioned/);
  assert.doesNotMatch(fromDescription, /discusses|reports Judge/);
});

test('sentence trim keeps initials and icon urls are rejected', () => {
  const sentence = firstSentences('It covers church history, and W. Paul Reeve writes about the ban. A second sentence follows.', 1);
  assert.match(sentence, /W\. Paul Reeve writes about the ban\./);
  assert.equal(firstSentences('Mr. Smith went home. Then he left.', 1), 'Mr. Smith went home.');
  assert.equal(looksLikeIcon('https://timesandseasons.org/wp-content/uploads/2022/10/cropped-TS-v3-32x32.png'), true);
  assert.equal(looksLikeIcon('https://mormondiscussionpodcast.org/wp-content/uploads/sites/2/powerpress/umbrella_logo.jpg'), true);
  assert.equal(looksLikeIcon('https://cdn.example.com/podcast_uploaded_nologo/artwork.jpg'), false);
  assert.equal(looksLikeIcon('https://cdn.example.com/story-1200x630.jpg'), false);
  const png = Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(0x0d0a1a0a, 4);
  png.write('IHDR', 12);
  png.writeUInt32BE(32, 16);
  png.writeUInt32BE(32, 20);
  assert.deepEqual(imageSize(png), { width: 32, height: 32 });
});

test('Gemini selection text keeps fenced JSON', () => {
  const parsed = parseSelectionText('```json\n{"items":[{"candidateId":"c1","summary":"The Salt Lake Tribune says a judge questioned the filing.","major":false}]}\n```');
  assert.equal(parsed.items[0].candidateId, 'c1');
  assert.equal(parsed.items[0].major, false);
});

test('summaries name the source and drop time-of-day wording', () => {
  const article = candidate({ source: 'The Salt Lake Tribune', title: 'Temple lawsuit proceeds this morning' });
  const summary = templateSummary(article);
  assert.match(summary, /Salt Lake Tribune/);
  assert.doesNotMatch(summary, /morning/i);
  assert.equal(usableSummary('This morning the Tribune said something happened in court and more.', article).includes('morning'), false);
  const reddit = candidate({ type: 'reddit', source: 'r/exmormon', subreddit: 'r/exmormon', title: 'Leaders hid a report' });
  assert.match(templateSummary(reddit), /^An r\/exmormon post claims /);
  const blog = candidate({ blog: true, source: 'By Common Consent', title: 'The ban was a policy' });
  assert.match(templateSummary(blog), /By Common Consent/);
  assert.match(templateSummary(blog), /argues/);
});

test('rss parsing ignores links buried in the article html', () => {
  const xml = `<?xml version="1.0"?><rss><channel>
    <item>
      <title><![CDATA[BYU lawsuit &amp; appeal]]></title>
      <link>https://www.fox13now.com/news/byu-lawsuit</link>
      <pubDate>Tue, 24 Nov 2026 18:00:00 +0000</pubDate>
      <description><![CDATA[Fox 13 reports the suit.]]></description>
      <content:encoded><![CDATA[<link rel="canonical" href="https://example.com/decoy">]]></content:encoded>
      <media:content url="https://cdn.example.com/photo.jpg" type="image/jpeg" />
    </item>
  </channel></rss>`;
  const [item] = parseFeed(xml);
  assert.equal(item.url, 'https://www.fox13now.com/news/byu-lawsuit');
  assert.equal(item.title, 'BYU lawsuit & appeal');
  assert.equal(item.thumbnailUrl, 'https://cdn.example.com/photo.jpg');
  assert.equal(item.publishedAt, '2026-11-24T18:00:00.000Z');
});

test('google news resolver reads the publisher URL from the signature response', async () => {
  const html = '<div data-n-a-id="ART" data-n-a-ts="123" data-n-a-sg="sig"></div>';
  const body = `)]}'\n[["wrb.fr","Fbv4je","[\\"garturlres\\",\\"https://www.sltrib.com/religion/2026/11/24/story/\\",1]"]`;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === 'POST') return { ok: true, text: async () => body };
    return { ok: true, text: async () => html };
  };
  const resolved = await resolveGoogleNewsUrl('https://news.google.com/rss/articles/ART', fetchImpl);
  assert.equal(resolved, 'https://www.sltrib.com/religion/2026/11/24/story/');
});

test('page metadata supplies an https image and the paywall flag', () => {
  const html = `
    <meta property="og:image" content="https://cdn.example.com/story.jpg" />
    <meta name="isAccessibleForFree" content="false" />
  `;
  assert.equal(ogImageFromHtml(html, 'https://example.com/story'), 'https://cdn.example.com/story.jpg');
  assert.equal(paywallFromHtml(html), true);
  assert.equal(paywallFromHtml('<div class="paywall-article"></div>'), true);
});

test('reddit cards do not keep a Reddit preview image', () => {
  const feed = toFeedItem({
    id: '2026-11-25-noon-02',
    type: 'reddit',
    title: 'Thread',
    summary: 'An r/exmormon post claims the thread.',
    source: 'r/exmormon',
    url: 'https://www.reddit.com/r/exmormon/comments/abc123/thread/',
    publishedAt: '2026-11-25T16:00:00.000Z',
    paywalled: false,
    thumbnailUrl: 'https://preview.redd.it/example.jpg',
    subreddit: 'r/exmormon',
    tags: [],
  });
  assert.equal(feed.thumbnailUrl, undefined);
  assert.equal(feed.subreddit, 'r/exmormon');
  const index = withDate({ generatedAt: 'x', sample: false, days: ['2026-11-24'], pinned: null }, '2026-11-25', '2026-11-25T17:00:00.000Z');
  assert.equal(index.pinned, null);
  assert.deepEqual(index.days.slice(0, 2), ['2026-11-25', '2026-11-24']);
});

test('a failed Gemini image uses a card naming the real source and does not keep a Reddit preview', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mnr-reddit-'));
  const warnings = [];
  try {
    const kept = await attachRedditImages(
      [
        {
          id: '2026-11-25-noon-01',
          type: 'article',
          title: 'Story',
          summary: 'The Salt Lake Tribune reports a lawsuit.',
          source: 'The Salt Lake Tribune',
          url: 'https://www.sltrib.com/story',
          thumbnailUrl: 'https://www.sltrib.com/photo.jpg',
        },
        {
          id: '2026-11-25-noon-02',
          type: 'reddit',
          title: 'Thread',
          summary: 'An r/exmormon post claims the thread.',
          source: 'r/exmormon',
          url: 'https://www.reddit.com/r/exmormon/comments/abc123/thread/',
          thumbnailUrl: 'https://preview.redd.it/preview.jpg',
          subreddit: 'r/exmormon',
        },
        {
          id: '2026-11-25-noon-03',
          type: 'article',
          title: 'No photo',
          summary: 'Times & Seasons writes about a temple lawsuit.',
          source: 'Times & Seasons',
          url: 'https://timesandseasons.org/story',
        },
      ],
      { writeRoot: tmp, generateImage: async () => null, dryRun: false, warnings },
    );
    assert.deepEqual(kept.map((item) => item.id), ['2026-11-25-noon-01', '2026-11-25-noon-02', '2026-11-25-noon-03']);
    assert.equal(kept[0].thumbnailUrl, 'https://www.sltrib.com/photo.jpg');
    assert.match(kept[1].thumbnailUrl, /\/feed\/images\/cards\/2026-11-25-noon-02\.jpg$/);
    assert.match(kept[2].thumbnailUrl, /\/feed\/images\/cards\/2026-11-25-noon-03\.jpg$/);
    assert.equal((await readFile(path.join(tmp, 'feed', 'images', 'cards', '2026-11-25-noon-03.jpg'))).length > 1000, true);
    assert.match(warnings.join('\n'), /card that names Times & Seasons/);
    assert.equal(kept.some((item) => /fallback\/(article|video|podcast|reddit)\.jpg/.test(item.thumbnailUrl || '')), false);
    assert.equal(kept.some((item) => /redd\.it/.test(item.thumbnailUrl || '')), false);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('ffmpeg writes a 1280x720 jpeg under 300 KB', async () => {
  const png = await new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-f', 'lavfi', '-i', 'color=c=0x336699:s=640x640', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg ${code}`))));
  });
  const jpeg = await toFeedJpeg(png);
  assert.ok(jpeg.length < 300 * 1024);
  assert.equal(jpeg[0], 0xff);
  assert.equal(jpeg[1], 0xd8);
});

test('live sources, stub selection, validation, and file writing', { timeout: 180_000 }, async () => {
  const gathered = await gatherCandidates({
    edition: 'midnight',
    date: '2026-11-24',
    allowReddit: false,
    googleNewsLimit: 2,
  });
  const sources = new Set(gathered.candidates.map((item) => item.source));
  assert.ok(gathered.candidates.length > 8, `only ${gathered.candidates.length} candidates: ${gathered.warnings.join(' | ')}`);
  assert.ok(sources.has('Mormon News Roundup'), `own channel missing. sources: ${[...sources].join(', ')}`);
  assert.ok(
    ['The Salt Lake Tribune', 'Religion News Service', 'Fox 13', 'East Idaho News', 'The Daily Universe'].some((name) => sources.has(name)),
    `news outlets missing: ${[...sources].join(', ')}`,
  );
  assert.ok(gathered.candidates.some((item) => item.type === 'podcast'), 'no podcast candidate');
  assert.ok(gathered.candidates.some((item) => item.type === 'video' && !item.ownChannel), 'no outside video');

  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mnr-curate-'));
  try {
    await mkdir(path.join(tmp, 'feed', 'days'), { recursive: true });
    const index = JSON.parse(await readFile(path.join(root, 'feed', 'index.json'), 'utf8'));
    index.days = index.days.filter((day) => day !== '2026-11-24');
    index.pinned = { id: 'keep-me', date: '2026-11-23' };
    await writeFile(path.join(tmp, 'feed', 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
    for (const day of index.days) {
      await writeFile(
        path.join(tmp, 'feed', 'days', `${day}.json`),
        await readFile(path.join(root, 'feed', 'days', `${day}.json`)),
      );
    }
    const result = await curate({
      readRoot: tmp,
      writeRoot: tmp,
      offline: true,
      edition: 'midnight',
      date: '2026-11-24',
      now: '2026-11-24T05:20:00.000Z',
      allowReddit: false,
      googleNewsLimit: 2,
      env: { CURATE_REDDIT_IMAGES: '0' },
    });
    assert.equal(result.action, 'published', result.summary);
    const day = JSON.parse(await readFile(path.join(tmp, 'feed', 'days', '2026-11-24.json'), 'utf8'));
    const writtenIndex = JSON.parse(await readFile(path.join(tmp, 'feed', 'index.json'), 'utf8'));
    assert.equal(writtenIndex.pinned.id, 'keep-me');
    assert.ok(writtenIndex.days.includes('2026-11-24'));
    assert.notEqual(writtenIndex.days[0], '2026-11-24');
    for (let index = 1; index < writtenIndex.days.length; index += 1) {
      assert.ok(writtenIndex.days[index] < writtenIndex.days[index - 1]);
    }
    const items = day.editions.flatMap((edition) => edition.items);
    assert.equal(day.editions.filter((edition) => edition.name === 'midnight').length, 1);
    assert.equal(day.editions[0].publishedAt, '2026-11-24T05:00:00.000Z');
    assert.equal(items.filter((item) => item.source === 'Mormon News Roundup').length, 1);
    assert.equal(items.some((item) => item.satire && item.source === 'Mormon News Roundup'), false);
    assert.ok(items.filter((item) => item.source === 'The Salt Lake Tribune' || item.source === 'Mormon Land').length <= 3);
    assert.ok(items.filter((item) => item.source === 'Generally Unquotable').length <= 1);
    assert.ok(items.every((item) => item.id.startsWith('2026-11-24-midnight-')));
    assert.ok(items.every((item) => etDate(item.publishedAt) === '2026-11-24'));
    assert.ok(items.filter((item) => item.thumbnailUrl).every((item) => item.thumbnailUrl.startsWith('https://')));
    assert.equal(items.some((item) => /redd\.it|preview\.redd/.test(item.thumbnailUrl || '')), false);
    const repoStatus = await new Promise((resolve, reject) => {
      const child = spawn('git', ['status', '--porcelain', '--', 'feed'], { cwd: root });
      let out = '';
      child.stdout.on('data', (chunk) => {
        out += chunk;
      });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(out))));
    });
    assert.equal(repoStatus.trim(), '');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('a second pass cannot add a source the first pass already kept', () => {
  const first = candidate({ candidateId: 'nc1', source: 'The Mormon Newscast', url: 'https://mormonnewscast.org/one/', title: 'Researchers say women report high flourishing' });
  const second = candidate({ candidateId: 'nc2', source: 'Mormon Newscast', url: 'https://mormonnewscast.org/two/', title: 'Creators use humor to answer criticism of faith' });
  const spelled = candidate({ candidateId: 'nc3', source: 'Mormon Newscast (site)', url: 'https://www.mormonnewscast.org/three/', title: 'Another unrelated story about a mission' });
  const live = { id: 'z', type: 'article', source: 'Yahoo', url: 'https://yahoo.com/z', title: 'Giving machines', publishedAt: '2026-11-30T10:00:00.000Z' };
  // First pass kept `first`; the second pass sees it only as an existing item.
  assert.equal(rejectionReason(second, [first], [], { headlineItems: [live] }), 'repeat-source');
  assert.equal(rejectionReason(spelled, [first], [], { headlineItems: [live] }), 'repeat-source');
  assert.equal(sourceKey('The Mormon Newscast'), sourceKey('Mormon Newscast'));
  // The final guard drops a repeat even if one slips through.
  assert.deepEqual(dropRepeats([first, second, spelled], [live]).map((item) => item.candidateId), ['nc1']);
  const own = candidate({ candidateId: 'own', type: 'video', source: 'Mormon News Roundup', ownChannel: true, show: 'own-channel', title: 'Nightly episode' });
  const ownAgain = candidate({ candidateId: 'own2', type: 'video', source: 'Mormon News Roundup', ownChannel: true, show: 'own-channel', title: 'Another own video' });
  assert.equal(rejectionReason(ownAgain, [own], [], { headlineItems: [{ ...own, id: 'o1' }] }), 'own-channel-cap');
});

test('a live headline blocks a near-identical story from another outlet', () => {
  const live = { id: 'a', type: 'article', source: 'Deseret News', url: 'https://deseret.com/a', title: 'Latter-day Saint creators use humor to answer critics', publishedAt: '2026-12-01T11:00:00.000Z' };
  const repeat = candidate({ candidateId: 'r', source: 'Other Outlet', title: 'Latter-day Saint creators use humor to answer critics online' });
  assert.equal(rejectionReason(repeat, [], [], { headlineItems: [live] }), 'duplicate-story');
});

test('summaries keep proper nouns capitalized', () => {
  assert.equal(attribution('Deseret News describes how creators use satire.'), 'reports that Deseret News describes how creators use satire.');
  assert.equal(attribution('The church sold the building.'), 'reports the church sold the building.');
  const summary = descriptionSummary(candidate({
    source: 'The Mormon Newscast',
    title: 'Creators use humor',
    description: 'Deseret News describes how Latter-day Saint creators use satire and lighthearted memes to answer criticism.',
  }));
  assert.match(summary, /^The Mormon Newscast reports that Deseret News describes/);
  assert.doesNotMatch(summary, /deseret/);
});

test('a page with no og:image falls back to a story picture and the original article link', () => {
  const html = `<article><img class="site-banner" src="https://x.com/Banner-800x450.jpg"><img src="https://x.com/wp-content/story-800x491.jpg" width="800"></article>`;
  assert.deepEqual(articleImageUrls(html, 'https://x.com/post'), ['https://x.com/wp-content/story-800x491.jpg']);
  const aggregator = '<p>Original reporting:</p><p>The Salt Lake Tribune</p><a href="https://www.sltrib.com/story/">Read the original article</a>';
  assert.equal(originalArticleLink(aggregator, 'https://mormonnewscast.org/post/'), 'https://www.sltrib.com/story/');
  assert.equal(originalArticleLink('<a href="https://mormonnewscast.org/other/">Read the original article</a>', 'https://mormonnewscast.org/post/'), '');
});

test('the source card is a 1280x720 jpeg with no brand text', async () => {
  const jpeg = await sourceCardJpeg('The Mormon Newscast', 'article');
  assert.ok(jpeg, 'ffmpeg and a font are required');
  assert.deepEqual(imageSize(jpeg), { width: 1280, height: 720 });
  assert.ok(jpeg.length < 300 * 1024);
});

test('same-story detection prefers the Salt Lake Tribune over Deseret News', () => {
  const tribune = candidate({
    candidateId: 'trib-lehi',
    source: 'The Salt Lake Tribune',
    url: 'https://www.sltrib.com/religion/2026/12/05/snowy-groundbreaking-launches/',
    title: 'Snow doesn’t stop the construction kickoff for another LDS temple',
    summary: "The Salt Lake Tribune reports that Latter-day Saints broke ground in Lehi for the faith's ninth planned or existing temple in Utah County amid a snowstorm.",
    tribune: true,
    newsy: true,
    publishedAt: '2026-12-05T22:09:28.000Z',
  });
  const deseret = candidate({
    candidateId: 'deseret-lehi',
    source: 'Deseret News',
    url: 'https://www.deseret.com/faith/2026/12/05/church-of-jesus-christs-starts-construction-of-lehi-utah-temple/',
    title: 'Utah’s next Latter-day Saint temple begins construction in Lehi',
    summary: 'Deseret News reports that Construction of the Lehi Utah Temple is now officially underway.',
    church: true,
    publishedAt: '2026-12-06T02:58:00.000Z',
  });
  const leaked = candidate({
    candidateId: 'mnr-leak',
    type: 'video',
    source: 'Mormon News Roundup',
    url: 'https://www.youtube.com/shorts/G2Y8PpBY6QI',
    title: 'NEW LDS TEMPLE VIDEO LEAKED?! December 2026 | Exclusive Never-Before-Seen Footage',
    summary: 'Mormon News Roundup reports that a new LDS Temple video has surfaced.',
    ownChannel: true,
    show: 'own-channel',
    publishedAt: '2026-12-05T05:00:28.000Z',
  });
  const dedication = candidate({
    candidateId: 'lehi-dedication',
    source: 'Church News',
    url: 'https://www.thechurchnews.com/temples/lehi-dedicated/',
    title: 'Lehi Utah Temple is dedicated after three days of ceremonies',
    summary: 'Church News reports that the Lehi Utah Temple was dedicated this weekend.',
    church: true,
  });
  assert.equal(similarTitle(tribune.title, deseret.title), false);
  assert.equal(sameStory(tribune, deseret), true);
  assert.equal(sameStory(tribune, dedication), false);
  assert.equal(sameStory(tribune, leaked), false);
  assert.equal(sourcePreference(tribune), 0);
  assert.equal(sourcePreference(deseret), 3);
  assert.deepEqual(chooseItems([deseret, tribune], [], openCaps).map((item) => item.candidateId), ['trib-lehi']);
  assert.deepEqual(dropRepeats([deseret, tribune]).map((item) => item.candidateId), ['trib-lehi']);
  assert.equal(rejectionReason(tribune, [], [], { headlineItems: [deseret] }), '');
  assert.equal(rejectionReason(deseret, [], [], { headlineItems: [tribune] }), 'duplicate-story');
  assert.deepEqual(dropRepeats([leaked, tribune]).map((item) => item.candidateId), ['mnr-leak', 'trib-lehi']);
});

test('story pictures come from the post body, not a sidebar comments widget', () => {
  const html = `
    <meta property="og:image" content="https://bycommonconsent.com/wp-content/uploads/2026/12/Swaner1.jpg" />
    <div class="entry-content wp-block-post-content">
      <img data-orig-file="https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner1.jpg" data-orig-size="320,260" src="https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner1.jpg?resize=300%2C244" width="300" height="244" />
      <img data-orig-file="https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner3.png" data-orig-size="548,207" src="https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner3.png?resize=300%2C113" width="300" height="113" />
      <img data-orig-file="https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner4.jpg" data-orig-size="640,480" src="https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner4.jpg?resize=300%2C225" width="300" height="225" />
    </div>
    <ol class="wp-block-latest-comments">
      <li><article><footer class="wp-block-latest-comments__comment-meta">A comment</footer></article></li>
    </ol>
    <article class="post type-post has-post-thumbnail">
      <img src="https://bycommonconsent.com/wp-content/uploads/2026/12/related-christmas.jpg" width="1400" height="900" alt="Related post" />
    </article>
  `;
  assert.deepEqual(articleImageUrls(html, 'https://bycommonconsent.com/2026/12/20/beyond-non-belief-at-christmastime/'), [
    'https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner4.jpg',
    'https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner3.png',
    'https://i0.wp.com/bycommonconsent.com/wp-content/uploads/2026/12/Swaner1.jpg',
  ]);
});

test('BYU playoff and pick-six stories stay, while betting and non-BYU sports drop', () => {
  assert.equal(isGenericSports({ title: 'BYU knocks off Indiana 31-21 in College Football Playoff debut', description: '' }), false);
  assert.equal(isGenericSports({ title: 'BYU pick-six seals CFP win over Indiana', description: 'Faletau Satuala returned an interception 100 yards.' }), false);
  assert.equal(isGenericSports({ title: 'CFP Chair Groups BYU in 4 Team Debate', description: '' }), false);
  assert.equal(isGenericSports({ title: 'Week 13 picks: BYU cover and betting trends', description: '' }), true);
  assert.equal(isGenericSports({ title: 'BYU vs Indiana odds, spread and sportsbook picks', description: '' }), true);
  assert.equal(isGenericSports({ title: 'Indiana wins College Football Playoff game', description: 'The Hoosiers advanced.' }), true);
  assert.equal(isGenericSports({ title: 'Ohio State betting preview and opening odds', description: '' }), true);
});

test('the same BYU game result dedupes, and a real recap beats a box score', () => {
  const unionTribune = candidate({
    candidateId: 'sdut-byu',
    source: 'San Diego Union-Tribune',
    url: 'https://www.sandiegouniontribune.com/2026/12/19/san-diego-state-beats-no-24-byu-logging-a-landmark-victory/',
    title: 'San Diego State beats No. 24 BYU, logging a landmark victory',
    summary: 'San Diego Union-Tribune reports the Aztecs led by 15 in the first half before BYU rallied.',
    publishedAt: '2026-12-20T07:20:05.000Z',
  });
  const deseretHoops = candidate({
    candidateId: 'deseret-byu',
    source: 'Deseret News',
    url: 'https://www.deseret.com/sports/2026/12/20/byu-basketball-loses-to-san-diego-state-acrisure-series-analysis/',
    title: 'No. 24 BYU falls to San Diego State in 70-69 heartbreaker',
    summary: 'Deseret News reports the Cougars started slow and could not complete a late comeback.',
    church: true,
    publishedAt: '2026-12-20T11:00:04.000Z',
  });
  const yahooBox = candidate({
    candidateId: 'yahoo-box',
    source: 'Yahoo Sports',
    url: 'https://sports.yahoo.com/ncaaf/indiana-hoosiers-byu-cougars-202612180088/',
    title: 'Indiana Hoosiers 21 - BYU Cougars 31: Final score, results, recap, box score, stats',
    summary: 'Yahoo Sports reports the final score of the game where the BYU Cougars defeated the Indiana Hoosiers 31 to 21.',
    publishedAt: '2026-12-19T09:45:39.000Z',
    score: 1,
  });
  const tribuneRecap = candidate({
    candidateId: 'trib-cfp',
    source: 'The Salt Lake Tribune',
    url: 'https://www.sltrib.com/sports/byu-cougars/2026/12/18/byu-knocks-off-indiana-31-21-earn/',
    title: 'BYU knocks off Indiana 31-21 to earn first College Football Playoff victory',
    summary: 'The Salt Lake Tribune reports BYU beat defending national champion Indiana 31-21 in its College Football Playoff debut.',
    tribune: true,
    publishedAt: '2026-12-19T02:29:00.000Z',
    score: 1,
  });
  const deseretCfp = candidate({
    candidateId: 'deseret-cfp',
    source: 'Deseret News',
    url: 'https://www.deseret.com/sports/2026/12/18/byu-indiana-cfp-recap/',
    title: 'BYU beats Indiana 31-21 in first College Football Playoff win',
    summary: 'Deseret News reports the Cougars used a 100-yard pick-six to beat Indiana.',
    church: true,
    publishedAt: '2026-12-19T03:10:00.000Z',
    score: 1,
  });

  assert.equal(similarTitle(unionTribune.title, deseretHoops.title), false);
  assert.equal(sameGameResult(unionTribune, deseretHoops), true);
  assert.equal(sameStory(unionTribune, deseretHoops), true);
  assert.equal(sameStory(unionTribune, tribuneRecap), false);
  assert.equal(sameGameResult(yahooBox, tribuneRecap), true);
  assert.equal(isBoxScore(yahooBox), true);
  assert.equal(isBoxScore(tribuneRecap), false);
  assert.ok(storyPreference(yahooBox) > storyPreference(deseretCfp));
  assert.ok(storyPreference(deseretCfp) > storyPreference(tribuneRecap));
  assert.deepEqual(chooseItems([deseretHoops, unionTribune], [], openCaps).map((item) => item.candidateId), ['sdut-byu']);
  assert.deepEqual(dropRepeats([deseretHoops, unionTribune]).map((item) => item.candidateId), ['sdut-byu']);
  assert.equal(rejectionReason(deseretHoops, [], [], { headlineItems: [unionTribune] }), 'duplicate-story');
  assert.deepEqual(chooseItems([yahooBox, deseretCfp, tribuneRecap], [], openCaps).map((item) => item.candidateId), ['trib-cfp']);
  assert.deepEqual(chooseItems([yahooBox, deseretCfp], [], openCaps).map((item) => item.candidateId), ['deseret-cfp']);
  assert.deepEqual(dropRepeats([yahooBox, deseretCfp]).map((item) => item.candidateId), ['deseret-cfp']);
});

test('BYU sports stay capped, and major results beat previews and coach quotes', () => {
  const cfpWin = candidate({
    candidateId: 'cfp-win',
    source: 'The Salt Lake Tribune',
    tribune: true,
    title: 'BYU knocks off Indiana 31-21 in College Football Playoff debut',
    description: 'The Cougars beat Indiana in the playoff.',
    publishedAt: '2026-12-19T02:29:00.000Z',
    score: 1,
  });
  const preview = candidate({
    candidateId: 'preview',
    source: 'Deseret News',
    church: true,
    title: 'BYU football preview against Cincinnati',
    description: 'A game preview of the matchup.',
    publishedAt: '2026-12-23T11:00:00.000Z',
    score: 1,
  });
  const quotes = candidate({
    candidateId: 'quotes',
    source: 'KJZZ',
    title: 'BYU’s Aaron Roderick talks about how expectations, injuries tested Cougars before playoff',
    description: 'The offensive coordinator spoke to reporters.',
    publishedAt: '2026-12-23T05:14:32.000Z',
    score: 1,
  });
  const peach = candidate({
    candidateId: 'peach',
    source: 'Fox 13',
    title: "BYU's Bear Bachmeier, Georgia's Stockton bring similar rugged, cerebral games to the Peach Bowl",
    description: 'A College Football Playoff quarterfinal preview.',
    publishedAt: '2026-12-22T21:46:50.000Z',
    score: 1,
  });
  const laSalle = candidate({
    candidateId: 'la-salle',
    source: 'Sports Illustrated',
    title: 'BYU Beats La Salle in Final Non-Conference Game of the 2026-27 Season',
    description: 'The Cougars closed non-conference play.',
    url: 'https://www.si.com/college/byu/basketball/byu-beats-la-salle',
    publishedAt: '2026-12-23T17:00:04.000Z',
    score: 1,
  });
  const coachDeath = candidate({
    candidateId: 'coach-death',
    source: 'Honolulu Star-Advertiser',
    title: 'Legendary BYU-Hawaii volleyball coach Wil Navalta dies at 81',
    description: 'The longtime coach died in Hilo.',
    publishedAt: '2026-12-23T10:07:45.000Z',
    score: 1,
  });
  const churchScandal = candidate({
    candidateId: 'honor-code',
    title: 'BYU honor code football scandal leads to a lawsuit',
    description: 'A lawsuit followed the investigation.',
  });

  assert.equal(isByuSports(cfpWin), true);
  assert.equal(isByuSports(preview), true);
  assert.equal(isByuSports(quotes), true);
  assert.equal(isByuSports(laSalle), true);
  assert.equal(isByuSports(coachDeath), true);
  assert.equal(isByuSports(churchScandal), false);
  assert.equal(isGenericSports(cfpWin), false);
  assert.equal(isGenericSports({ title: 'Indiana wins College Football Playoff game', description: 'The Hoosiers advanced.' }), true);
  assert.equal(isGenericSports({ title: 'BYU vs Indiana odds, spread and sportsbook picks', description: '' }), true);
  assert.ok(byuSportsRank(cfpWin) > byuSportsRank(coachDeath));
  assert.ok(byuSportsRank(coachDeath) > byuSportsRank(laSalle));
  assert.ok(byuSportsRank(laSalle) > byuSportsRank(preview));
  assert.ok(byuSportsRank(cfpWin) > byuSportsRank(quotes));
  assert.ok(byuSportsRank(cfpWin) > byuSportsRank(peach));

  assert.deepEqual(
    chooseItems([preview, quotes, peach, laSalle, cfpWin], [], openCaps).map((item) => item.candidateId),
    ['cfp-win'],
  );
  assert.deepEqual(
    chooseItems([preview, quotes, peach, laSalle, cfpWin], [], { ...openCaps, preferredIds: ['preview', 'quotes', 'peach'] }).map((item) => item.candidateId),
    ['cfp-win'],
  );
  assert.equal(rejectionReason(preview, [], [cfpWin], openCaps), 'byu-sports-cap');
  assert.equal(rejectionReason(cfpWin, [], [preview], openCaps), '');

  const midnightSports = { ...cfpWin, id: '2026-12-19-midnight-02' };
  assert.equal(rejectionReason(coachDeath, [midnightSports], [], { ...openCaps, headlineItems: [midnightSports] }), '');
  const olderSports = { ...laSalle, id: '2026-12-18-noon-02', publishedAt: '2026-12-18T18:00:00.000Z' };
  assert.equal(
    rejectionReason(preview, [], [], { ...openCaps, headlineItems: [midnightSports, olderSports] }),
    'byu-sports-cap',
  );
  assert.deepEqual(
    dropExcessByuSports([preview, cfpWin, quotes]).map((item) => item.candidateId),
    ['cfp-win'],
  );
});
