import { decodeEntities } from './parse-feed.mjs';
import { etDate, etHour, previousDate } from './time.mjs';

export function redditImagesEnabled(env = process.env) {
  const raw = env.CURATE_REDDIT_IMAGES;
  if (raw == null || String(raw).trim() === '') return true;
  return !['0', 'false', 'no', 'off'].includes(String(raw).trim().toLowerCase());
}

export const LIMITS = {
  total: 15,
  articleMax: 7,
  videoMax: 3,
  podcastIdeal: 2,
  podcastMax: 3,
  redditMax: 2,
  church: 3,
  churchMajor: 4,
  tribune: 3,
  blog: 2,
  satire: 1,
  byuSportsEdition: 1,
  byuSportsHeadlines: 2,
};

export const TOPIC_RE =
  /\b(mormons?|lds|latter-day saints?|latter day saints?|church of jesus christ|byu|brigham young|flds|ensign peak|nauvoo|joseph smith|kirton|mcconkie|relief society|salt lake temple|mormon temple|lds temple|ex-?mormon)\b/i;

export const HARD_NEWS_RE =
  /\b(lawsuit|sued|suing|abuse|scandal|excommunicat|ensign peak|farmland|protest|zoning|flds|traffick|assault|charged|indicted|investigation|bankrupt|hotline|cover-?up|\bsec\b|fraud|arrest|sentenc|prison|victim|misconduct|title ix|sexual)\b/i;

const SPORTS_RE =
  /\b(football|basketball|playoff|heisman|coach|touchdown|quarterback|volleyball|soccer|golf|tournament|\bjazz\b)\b/i;

const CULTURAL_HALL_NEWS_RE =
  /\b(lawsuit|sued|abuse|scandal|protest|zoning|excommunicat|ensign peak|investigation|arrested|charged|felony|bankrupt|articles of news|current news|title ix)\b/i;

const TIME_WORDS_RE = /\b(morning|afternoon|evening|tonight|overnight|o'clock|a\.m\.|p\.m\.)\b/i;

const CHURCH_HOSTS = [
  'churchofjesuschrist.org',
  'lds.org',
  'thechurchnews.com',
  'churchnews.com',
  'deseret.com',
  'deseretnews.com',
  'ksl.com',
];

const BLOG_HOSTS = ['bycommonconsent.com', 'wheatandtares.org', 'timesandseasons.org', 'substack.com', 'exponentii.org'];

const SATIRE_RE = /babylon\s*bee|babylonbee\.com|notthebee\.com/i;

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function canonicalUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith('utm_') || key === 'oc' || key === 'fbclid') parsed.searchParams.delete(key);
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/$/, '') || '/';
    const query = parsed.searchParams.toString();
    return `${parsed.protocol}//${host}${path}${query ? `?${query}` : ''}`;
  } catch {
    return url;
  }
}

export function youtubeId(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtu.be')) return parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (parsed.pathname.startsWith('/shorts/')) return parsed.pathname.split('/')[2] || '';
    return parsed.searchParams.get('v') || '';
  } catch {
    return '';
  }
}

export function showKeyFor(source, url, title = '') {
  const blob = `${source} ${url} ${title}`.toLowerCase();
  if (blob.includes('mormon news roundup') || blob.includes('@mormonnewsroundup')) return 'own-channel';
  if (blob.includes('generally unquotable')) return 'generally-unquotable';
  if (blob.includes('cultural hall') || blob.includes('theculturalhall.com')) return 'cultural-hall';
  if (blob.includes('mormon land') || blob.includes('mormonland')) return 'mormon-land';
  if (blob.includes('radio free mormon') || blob.includes('radiofreemormon')) return 'radio-free-mormon';
  if (/mormon discussions?\b|mormondiscussion/.test(blob)) return 'mormon-discussions';
  if (blob.includes('mormon stories') || blob.includes('mormonstories')) return 'mormon-stories';
  if (blob.includes('mormonish')) return 'mormonish';
  if (blob.includes('mormon newscast') || blob.includes('mormonnewscast')) return 'mormon-newscast';
  if (blob.includes('this week in latter')) return 'this-week';
  if (blob.includes('radiowest') || blob.includes('radio west')) return 'radiowest';
  if (blob.includes('sunstone')) return 'sunstone';
  if (blob.includes('by common consent')) return 'by-common-consent';
  if (blob.includes('wheat')) return 'wheat-and-tares';
  if (blob.includes('times & seasons') || blob.includes('times and seasons') || blob.includes('timesandseasons')) {
    return 'times-and-seasons';
  }
  return source.trim().toLowerCase();
}

export function isChurch(source, url) {
  const host = hostOf(url);
  if (CHURCH_HOSTS.some((name) => host === name || host.endsWith(`.${name}`))) return true;
  return /\b(church news|church newsroom|deseret news|ksl)\b/i.test(source);
}

export function isTribune(source, url, show) {
  const host = hostOf(url);
  if (host === 'sltrib.com' || host.endsWith('.sltrib.com')) return true;
  if (show === 'mormon-land') return true;
  return /salt lake tribune|mormon land/i.test(source);
}

export function isBlog(source, url, marked) {
  if (marked) return true;
  const host = hostOf(url);
  if (BLOG_HOSTS.some((name) => host === name || host.endsWith(`.${name}`))) return true;
  return /substack/i.test(source);
}

export function isSatire(source, url) {
  return SATIRE_RE.test(`${source} ${url}`);
}

export function isOwnChannel(source, url, show) {
  if (show === 'own-channel') return true;
  return source.trim() === 'Mormon News Roundup' && /youtube\.com|youtu\.be/.test(url);
}

export function isShortUrl(url, title = '') {
  return /\/shorts\//.test(url) || /#shorts?\b/i.test(title);
}

export function culturalHallIsNews(title, description) {
  return CULTURAL_HALL_NEWS_RE.test(`${title} ${description}`);
}

const GAME_RE =
  /\b(cfp|college football playoff|playoff ranking|heisman|\bodds\b|\bspread\b|betting|sportsbook|game preview|matchup|kickoff|touchdown|quarterback|pick-?six|\bpicks?\b)\b/i;

/** Actual wagering. CFP, playoff talk, Heisman, and pick-six are game coverage. */
const BETTING_RE =
  /\b(betting|sportsbook|sports book|gambling|wager(?:ing|s)?|moneyline|parlay|against the spread|point spread|\bodds\b|\bspread\b)\b/i;

const BETTING_PICKS_RE =
  /\b(?:(?:betting|expert|staff|our|week\s+\d+)\s+picks?|picks?\s*:)/i;

const BYU_RE = /\bbyu\b/i;

const BOX_SCORE_RE =
  /\b(?:box\s*scores?|final score,\s*results,\s*recap,\s*box score)\b/i;

const BOX_SCORE_URL_RE =
  /\/(?:box-?scores?|stats\/game)\/|sports\.yahoo\.com\/(?:ncaaf|ncaab|nfl|nba|mlb|nhl)\/[a-z0-9-]+-\d{6,}/i;

const GAME_RESULT_RE =
  /\b(beat|beats|defeated|defeats|falls? to|fell to|loses? to|lost to|won|wins|victory|heartbreaker|final score|recap|box score|knocks? off|dethrones)\b|\b\d{1,3}\s*[-–]\s*\d{1,3}\b/i;

const TEAM_MASCOTS = new Set([
  'cougars', 'utes', 'aggies', 'hoosiers', 'aztecs', 'bulldogs', 'tigers', 'bears',
  'wildcats', 'ducks', 'huskies', 'trojans', 'bruins', 'cardinal', 'irish',
  'longhorns', 'sooners', 'buckeyes', 'wolverines', 'nittany', 'lions', 'hawkeyes',
  'badgers', 'gophers', 'boilermakers', 'spartans', 'terrapins', 'scarlet',
  'knights', 'bearcats', 'cyclones', 'jayhawks', 'cowboys', 'raiders', 'rebels',
  'razorbacks', 'volunteers', 'commodores', 'gamecocks', 'seminoles', 'hurricanes',
  'cavaliers', 'hokies', 'tar', 'heels', 'wolfpack', 'demon', 'deacons',
  'mountaineers', 'orange', 'panthers', 'owls', 'mustangs', 'horned', 'frogs',
  'red', 'raiders', 'blue', 'devils', 'sun', 'devils',
]);

const SPORT_WORDS = [
  ['football', /\b(football|cfp|college football playoff|touchdown|quarterback|pick-?six)\b/i],
  ['basketball', /\b(basketball|hoops)\b/i],
  ['volleyball', /\bvolleyball\b/i],
  ['soccer', /\bsoccer\b/i],
];

const CHURCH_ITSELF_RE =
  /\b(honor code|title ix|abuse|scandal|bishop|prophet|apostle|excommunicat|temple|tithing|garment|missionary|lawsuit|sued|church discipline)\b/i;

const SHOPPING_RE =
  /\b(black friday|cyber monday|coupon|coupons|promo code|discount code|% off|door ?busters?|shopping (?:deal|spree|haul)|for just \$\d)\b/i;

function isBettingStory(blob) {
  return BETTING_RE.test(blob) || BETTING_PICKS_RE.test(blob);
}

/** Generic box-score or stats pages, such as a Yahoo Sports game line. */
export function isBoxScore(item) {
  const title = `${item?.title || ''} ${item?.description || ''}`;
  const url = String(item?.url || '');
  if (BOX_SCORE_URL_RE.test(url)) return true;
  return BOX_SCORE_RE.test(title);
}

/**
 * Generic sports and betting. BYU game news and previews stay, including
 * College Football Playoff coverage and pick-six plays. Actual odds, spreads,
 * sportsbooks, and betting picks stay out. A church scandal that mentions a
 * team still stays.
 */
export function isGenericSports(item) {
  const blob = `${item.title || ''} ${item.description || ''}`;
  const sportsy = SPORTS_RE.test(blob) || GAME_RE.test(blob);
  if (!sportsy) return false;
  if (CHURCH_ITSELF_RE.test(blob)) return false;
  if (BYU_RE.test(blob) && !isBettingStory(blob)) return false;
  return true;
}

const BYU_TEAM_RE = /\b(?:byu|brigham young|cougars)\b/i;

const BYU_SPORTS_EXTRA_RE =
  /\b(football|basketball|playoff|heisman|coach|touchdown|quarterback|volleyball|soccer|golf|tournament|cfp|college football playoff|\bbowl\b|non-?conference|kickoff|matchup|recap|box score|hoops|big 12)\b/i;

const ROUTINE_BYU_SPORTS_RE =
  /\b(preview|plans to|talks about|ahead of|before (?:the )?(?:playoff|game|bowl)|pre-?game|how to watch|keys to|what to watch|injury report)\b/i;

const MAJOR_BYU_SPORTS_NEWS_RE =
  /\b(dies|died|death|dead at|obituar(?:y|ies)|fired|resigns?|resignation|suspended)\b/i;

const MAJOR_BYU_GAME_RE =
  /\b(cfp|college football playoff|playoff|championship|holy war|rivalry|ncaa tournament|sweet 16|elite eight|final four|ranked|no\.\s*\d+)\b/i;

const MINOR_BYU_GAME_RE = /\b(non-?conference|exhibition|preseason)\b/i;

function sportsBlob(item) {
  return `${item?.title || ''} ${item?.description || ''} ${item?.summary || ''} ${item?.url || ''}`;
}

/**
 * BYU athletics coverage. Church scandals that mention a team stay Mormon
 * news. Betting stays out through the generic-sports drop.
 */
export function isByuSports(item) {
  const blob = sportsBlob(item);
  if (!BYU_TEAM_RE.test(blob)) return false;
  if (CHURCH_ITSELF_RE.test(blob)) return false;
  if (isBettingStory(blob)) return false;
  return SPORTS_RE.test(blob) || GAME_RE.test(blob) || GAME_RESULT_RE.test(blob) || BYU_SPORTS_EXTRA_RE.test(blob) || isBoxScore(item);
}

/**
 * Higher is better among BYU sports candidates: a major game result, then
 * major sports news or a conference result, then a minor non-conference
 * result, then a routine preview or coach quote.
 */
export function byuSportsRank(item) {
  if (!isByuSports(item)) return -1;
  const blob = sportsBlob(item);
  const title = String(item?.title || '');
  const result = GAME_RESULT_RE.test(blob);
  if (ROUTINE_BYU_SPORTS_RE.test(blob) && !GAME_RESULT_RE.test(title)) return 0;
  if (MAJOR_BYU_SPORTS_NEWS_RE.test(blob)) return 2;
  if (result && MAJOR_BYU_GAME_RE.test(blob) && !MINOR_BYU_GAME_RE.test(blob)) return 3;
  if (result && !MINOR_BYU_GAME_RE.test(blob)) return 2;
  if (result) return 1;
  return 0;
}

function editionByuSports(existing, chosen) {
  return [...(existing || []).filter((item) => !item.id), ...(chosen || [])].filter(isByuSports);
}

function uniqueHeadlinePool(items) {
  const seen = new Set();
  const pool = [];
  for (const item of items) {
    const id = item.id || item.candidateId || canonicalUrl(item.url || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    pool.push(item);
  }
  return pool;
}

function headlineByuSports(items) {
  return headlineWindow(uniqueHeadlinePool(items)).filter(isByuSports);
}

function itemInHeadlineWindow(item, items) {
  const top = headlineWindow(uniqueHeadlinePool(items));
  return top.includes(item) || top.some((entry) => (
    (item.id && entry.id === item.id)
    || (item.candidateId && entry.candidateId === item.candidateId)
    || (item.url && canonicalUrl(entry.url || '') === canonicalUrl(item.url || ''))
  ));
}

/** Deals, coupons, and shopping posts, including a Mormon show mentioned only as a product. */
export function isShoppingPost(item) {
  const blob = `${item.title || ''} ${item.description || ''}`;
  if (SHOPPING_RE.test(blob)) return true;
  return /\bdeals?\b/i.test(blob) && /\b(\$\d|per month|a month|subscription|discount|% off|\bsale\b)\b/i.test(blob);
}

/** Lowercase source name used to compare shows, blogs, and sites. */
export function sourceKey(source) {
  return String(source || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '');
}

/**
 * Names that identify one show, blog, or site. Different spellings of the same
 * outlet ("The Mormon Newscast", "Mormon Newscast", a mormonnewscast.org link)
 * share a key. A known show is also matched on its site address, never on
 * the headline.
 */
export function sourceKeys(item) {
  const keys = new Set();
  const name = sourceKey(item?.source);
  if (name) keys.add(name);
  const known = showKeyFor('', hostOf(item?.url || ''), '');
  if (known && known !== 'own-channel') keys.add(`show:${known}`);
  return keys;
}

export function sameSource(left, right) {
  const a = sourceKeys(left);
  for (const key of sourceKeys(right)) if (a.has(key)) return true;
  return false;
}

export function isOwnSource(item) {
  return item?.ownChannel === true || sourceKey(item?.source) === 'mormon news roundup';
}

export const HEADLINE_LIMIT = 15;

function headlineGroup(item) {
  if (item.subreddit === 'r/exmormon' || item.subreddit === 'r/mormon') return item.subreddit;
  const blob = `${item.source || ''} ${item.channel || ''}`.toLowerCase();
  if (item.type === 'video' && blob.includes('generally unquotable')) return 'generally-unquotable';
  if (item.generallyUnquotable) return 'generally-unquotable';
  return '';
}

/**
 * The 15 headlines the app would show, in its order: newest publishedAt first.
 * Older own-channel videos, and older copies of a capped subreddit or
 * Generally Unquotable, do not take a slot. Source repeats are left in place
 * so the caller can see them.
 */
export function headlineWindow(items, limit = HEADLINE_LIMIT) {
  const ordered = [...items].sort((left, right) => String(right.publishedAt || '').localeCompare(String(left.publishedAt || '')));
  const newestOwn = ordered.find((item) => isOwnSource(item) && item.type === 'video');
  const picked = [];
  const groups = new Set();
  for (const item of ordered) {
    const own = isOwnSource(item) && item.type === 'video';
    if (own && item !== newestOwn) continue;
    const group = headlineGroup(item);
    if (group) {
      if (groups.has(group)) continue;
      groups.add(group);
    }
    picked.push(item);
    if (picked.length >= limit) break;
  }
  if (newestOwn && !picked.includes(newestOwn)) {
    if (picked.length < limit) picked.push(newestOwn);
    else if (limit > 0) picked[picked.length - 1] = newestOwn;
  }
  return picked;
}

/**
 * True when this candidate would put its source in the newest 15 twice.
 * Mormon News Roundup is exempt. A repeat that falls outside that window is allowed.
 */
export function repeatsHeadlineSource(candidate, prior, chosen) {
  if (isOwnSource(candidate)) return false;
  if (!sourceKeys(candidate).size) return false;
  const seen = new Set();
  const pool = [];
  for (const item of [...prior, ...chosen, candidate]) {
    const id = item.id || item.candidateId || canonicalUrl(item.url || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    pool.push(item);
  }
  pool.sort((left, right) => String(right.publishedAt || '').localeCompare(String(left.publishedAt || '')) || String(right.id || '').localeCompare(String(left.id || '')));
  const top = headlineWindow(pool);
  if (!top.includes(candidate)) return false;
  return top.some((item) => item !== candidate && !isOwnSource(item) && sameSource(item, candidate));
}

/**
 * Last guard before an edition is written. Walks the picks in order and drops
 * any that would put a source in the newest 15 a second time, or tell the same
 * story as an earlier pick or a headline already live. A later pick from a
 * preferred source (the Tribune first, church-owned outlets last) replaces a
 * weaker copy in this edition. Mormon News Roundup items are never dropped.
 */
export function dropRepeats(picks, prior = []) {
  const accepted = [];
  for (const item of picks) {
    if (isOwnSource(item)) {
      accepted.push(item);
      continue;
    }
    const pool = [...prior, ...accepted];
    if (repeatsHeadlineSource(item, pool, [])) continue;
    if (pool.some((other) => canonicalUrl(other.url || '') === canonicalUrl(item.url || ''))) continue;
    if (headlineWindow([...pool, item]).includes(item)) {
      const window = headlineWindow(pool);
      const titleTwins = window.filter((other) => similarTitle(other.title || '', item.title || ''));
      const entityTwins = window.filter((other) => (
        !similarTitle(other.title || '', item.title || '')
        && !isOwnSource(other)
        && sameStory(other, item)
      ));
      const titleBlocks = titleTwins.some((other) => (
        isOwnSource(other) || !accepted.includes(other) || storyPreference(other) <= storyPreference(item)
      ));
      const entityBlocks = entityTwins.some((other) => storyPreference(other) <= storyPreference(item));
      if (titleBlocks || entityBlocks) continue;
      for (const twin of [...titleTwins, ...entityTwins]) {
        const index = accepted.indexOf(twin);
        if (index >= 0) accepted.splice(index, 1);
      }
    }
    accepted.push(item);
  }
  return accepted;
}

/**
 * Last guard for the BYU sports cap. Keeps the highest-ranked sports story in
 * this edition, and drops a kept sports story that would put more than two in
 * the newest 15 headlines.
 */
export function dropExcessByuSports(picks, prior = []) {
  const kept = [...picks];
  const sportsKept = () => kept
    .filter(isByuSports)
    .sort((left, right) => byuSportsRank(right) - byuSportsRank(left) || (right.score || 0) - (left.score || 0));
  while (sportsKept().length > LIMITS.byuSportsEdition) {
    const weakest = sportsKept()[sportsKept().length - 1];
    kept.splice(kept.indexOf(weakest), 1);
  }
  while (headlineByuSports([...prior, ...kept]).length > LIMITS.byuSportsHeadlines) {
    const windowSports = headlineByuSports([...prior, ...kept]);
    const droppable = windowSports
      .filter((item) => kept.includes(item))
      .sort((left, right) => byuSportsRank(left) - byuSportsRank(right) || (left.score || 0) - (right.score || 0));
    if (!droppable.length) break;
    kept.splice(kept.indexOf(droppable[0]), 1);
  }
  return kept;
}

export function stripPublisherSuffix(title, source = '') {
  let next = String(title || '').replace(/\s+/g, ' ').trim();
  const names = [source, source.replace(/^the /i, '')].filter((name) => name && name.toLowerCase() !== 'google news');
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    next = next.replace(new RegExp(`\\s+[-–—]\\s+${escaped}\\s*$`, 'i'), '').trim();
  }
  next = next.replace(/\s+[-–—]\s+(?:[A-Z0-9][\w&.'’]*\s*){1,6}$/, (suffix) => (
    /\b(news|tribune|times|post|journal|herald|press|illustrated|living|dispatch|wire|report|daily|magazine|review|sun|bee|mercury)\b/i.test(suffix)
      ? ''
      : suffix
  )).trim();
  return next;
}

export function scoreCandidate(candidate) {
  const blob = `${candidate.title} ${candidate.description || ''}`;
  let score = 0;
  if (HARD_NEWS_RE.test(blob)) score += 5;
  if (TOPIC_RE.test(blob)) score += 1;
  if (SPORTS_RE.test(blob) && !HARD_NEWS_RE.test(blob)) score -= 3;
  if (isBoxScore(candidate)) score -= 6;
  if (isByuSports(candidate)) {
    const rank = byuSportsRank(candidate);
    if (rank >= 3) score += 2;
    else if (rank <= 0) score -= 2;
  }
  if (/\bbyu\b/i.test(blob) && HARD_NEWS_RE.test(blob)) score += 2;
  if (candidate.newsy) score += 2;
  return score;
}

export function templateSummary(candidate) {
  const title = candidate.title.replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim();
  const source = candidate.source.trim();
  let text;
  if (candidate.subreddit) {
    text = `An ${candidate.subreddit} post claims ${title}.`;
  } else if (candidate.blog) {
    text = `A ${source} post argues ${title}.`;
  } else if (candidate.type === 'video' || candidate.type === 'podcast') {
    text = `${source} discusses ${title}.`;
  } else {
    text = `${source} reports ${title}.`;
  }
  text = text.replace(TIME_WORDS_RE, '').replace(/\s{2,}/g, ' ').replace(/\s+([.!?])/g, '$1').trim();
  if (!/[.!?]$/.test(text)) text += '.';
  return text;
}

export function summaryProblems(summary, candidate) {
  const problems = [];
  const text = typeof summary === 'string' ? summary.trim() : '';
  if (text.length < 20 || text.length > 500) problems.push('length');
  const sentences = text.split(/(?<=[.!?])\s+/).filter((part) => part.trim());
  if (sentences.length < 1 || sentences.length > 2) problems.push('sentences');
  if (TIME_WORDS_RE.test(text)) problems.push('time-of-day');
  if (isTitleEcho(text, candidate)) problems.push('title-echo');
  if (candidate.subreddit) {
    const expected = new RegExp(`^An ${candidate.subreddit} post claims\\b`, 'i');
    if (!expected.test(text)) problems.push('reddit-wording');
  } else if (!namesSource(text, candidate.source)) {
    problems.push('source-name');
  }
  if (candidate.blog && !/\b(argues|writes|says|contends|comments|commentary|post)\b/i.test(text)) {
    problems.push('blog-framing');
  }
  return problems;
}

function namesSource(summary, source) {
  const text = summary.toLowerCase();
  const name = source.toLowerCase().trim();
  if (text.includes(name)) return true;
  const distinctive = name
    .replace(/^the /, '')
    .replace(/\(substack\)/, '')
    .replace(/\b(podcast|news|inc\.?)\b/g, '')
    .trim();
  if (distinctive.length >= 4 && text.includes(distinctive)) return true;
  const token = distinctive.split(/\s+/).find((word) => word.length >= 5);
  return Boolean(token && text.includes(token));
}

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'jr', 'sr', 'prof', 'rev', 'gen', 'sen', 'rep', 'gov',
  'lt', 'col', 'sgt', 'inc', 'ltd', 'co', 'no', 'vol', 'fig', 'etc', 'vs', 'al', 'mt', 'ft',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);

function isAbbreviation(token) {
  if (/^(?:[A-Za-z]\.){1,3}[A-Za-z]?\.?$/.test(token)) return true;
  const bare = token.replace(/\.+$/, '');
  if (/^[A-Za-z]$/.test(bare)) return true;
  return ABBREVIATIONS.has(bare.toLowerCase());
}

/** First sentences, without cutting at initials such as "W." or "U.S." */
export function firstSentences(text, count) {
  const sentences = [];
  let start = 0;
  for (let index = 0; index < text.length && sentences.length < count; index += 1) {
    const mark = text[index];
    if ((mark !== '.' && mark !== '!' && mark !== '?') || !/\s/.test(text[index + 1] || '')) continue;
    let wordStart = index;
    while (wordStart > start && !/\s/.test(text[wordStart - 1])) wordStart -= 1;
    const token = text.slice(wordStart, index + 1);
    if (mark === '.' && isAbbreviation(token)) continue;
    sentences.push(text.slice(start, index + 1).trim());
    start = index + 1;
    while (text[start] === ' ') start += 1;
    index = start - 1;
  }
  if (sentences.length < count && start < text.length) {
    const rest = text.slice(start).trim();
    if (rest) sentences.push(rest);
  }
  return sentences.slice(0, count).join(' ');
}

function plainText(value) {
  return decodeEntities(String(value || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Google News descriptions are the headline, a gap, and the publisher name. */
export function isTitleEcho(text, candidate) {
  const body = plainText(text).replace(/[.!?]+$/g, '').trim().toLowerCase();
  const title = plainText(candidate?.title).replace(/[.!?]+$/g, '').trim().toLowerCase();
  if (!body || !title || body.length < 12) return false;
  const source = plainText(candidate?.source).toLowerCase();
  let stripped = body;
  if (source) {
    const escaped = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    stripped = stripped.replace(new RegExp(`(?:\\s*[-–—|:]+\\s*|\\s+)${escaped}\\s*$`, 'i'), '').trim();
  }
  return stripped === title;
}

const LOWERCASE_STARTERS = new Set([
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'it', 'its', 'in', 'on', 'at', 'as', 'after', 'before',
  'when', 'while', 'with', 'for', 'from', 'new', 'how', 'why', 'what', 'who', 'some', 'many', 'most', 'several',
  'more', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'one', 'during', 'over', 'under',
  'about', 'across', 'amid', 'although', 'because', 'if', 'once', 'since', 'after', 'there', 'they', 'we', 'he', 'she',
]);

/**
 * "reports ..." for a description that starts with a common word, and
 * "reports that ..." when it starts with a name, so a proper noun such as
 * "Deseret News" keeps its capital letter.
 */
export function attribution(text) {
  const first = (text.match(/^[A-Za-z’']+/) || [''])[0];
  if (first && LOWERCASE_STARTERS.has(first.toLowerCase())) {
    return `reports ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  }
  return `reports that ${text}`;
}

/** One sentence from the source description. Used when Gemini does not answer. */
export function descriptionSummary(candidate) {
  let text = plainText(candidate.description);
  if (!text || isTitleEcho(text, candidate)) text = plainText(candidate.pageDescription);
  if (!text || isTitleEcho(text, candidate)) return '';
  text = text.replace(TIME_WORDS_RE, '').replace(/\s{2,}/g, ' ').replace(/\s+([.!?])/g, '$1').trim();
  if (!text) return '';
  let summary = firstSentences(text, 1);
  if (summary.length < 40) {
    const two = firstSentences(text, 2);
    if (two) summary = two;
  }
  if (summary.length > 320) summary = `${summary.slice(0, 317).replace(/\s+\S*$/, '').trim()}.`;
  if (!/[.!?]$/.test(summary)) summary += '.';
  if (candidate.subreddit) {
    if (!new RegExp(`^An ${candidate.subreddit} post claims\\b`, 'i').test(summary)) {
      summary = `An ${candidate.subreddit} post claims ${summary.charAt(0).toLowerCase()}${summary.slice(1)}`;
    }
  } else if (!namesSource(summary, candidate.source)) {
    summary = `${candidate.source} ${attribution(summary)}`;
  }
  if (candidate.blog && !/\b(argues|writes|says|contends|comments|commentary|post)\b/i.test(summary)) {
    summary = summary.replace(/\breports (?:that )?/i, 'writes in a post that ');
  }
  return summary.replace(/\s{2,}/g, ' ').trim();
}

export function usableSummary(summary, candidate) {
  const offered = typeof summary === 'string' ? summary.trim() : '';
  const attempts = [offered, offered ? firstSentences(offered, 1) : '', descriptionSummary(candidate)];
  for (const attempt of attempts) {
    if (attempt && summaryProblems(attempt, candidate).length === 0) return attempt;
  }
  return '';
}

function tokens(title) {
  const stop = new Set(['with', 'from', 'that', 'this', 'after', 'about', 'their', 'have', 'will', 'says', 'said']);
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 3 && !stop.has(word)),
  );
}

export function similarTitle(left, right) {
  const a = tokens(left);
  const b = tokens(right);
  if (a.size < 3 || b.size < 3) return false;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / Math.min(a.size, b.size) >= 0.6;
}

const GENERIC_STORY_TOKENS = new Set([
  'with', 'from', 'that', 'this', 'after', 'about', 'their', 'have', 'will', 'says', 'said',
  'mormon', 'mormons', 'latter', 'saint', 'saints', 'church', 'jesus', 'christ', 'lds',
  'temple', 'temples', 'news', 'report', 'reports', 'according', 'utah', 'county',
  'official', 'officials', 'officially', 'member', 'members', 'faith', 'community',
  'president', 'leader', 'leaders', 'people', 'year', 'years', 'next', 'another',
  'first', 'second', 'third', 'into', 'over', 'under', 'more', 'than', 'been', 'were',
  'when', 'what', 'where', 'which', 'while', 'also', 'just',
]);

const TEMPLE_PLACE_IGNORE = new Set([
  'lds', 'mormon', 'latter', 'latterday', 'day', 'saint', 'saints', 'another', 'new',
  'next', 'the', 'utah', 'county', 'city', 'planned', 'existing', 'dedicated',
  'announced', 'future', 'local', 'area', 'community', 'stake', 'ward', 'first',
  'second', 'third', 'house', 'open', 'construction', 'groundbreaking', 'ninth',
  'tenth', 'eighth', 'seventh', 'sixth', 'fifth', 'fourth',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'monday', 'tuesday', 'wednesday',
  'thursday', 'friday', 'saturday', 'sunday', 'court', 'question', 'response',
  'addition', 'fact', 'order', 'honor', 'snowstorm', 'winter', 'summer', 'spring',
  'fall', 'video', 'footage', 'exclusive',
]);

const PLACE_FUNCTION_WORDS = new Set([
  'for', 'the', 'and', 'of', 'with', 'amid', 'during', 'after', 'before', 'from',
  'into', 'over', 'near', 'as', 'by', 'on', 'to', 'at',
]);

const PLACE_SECOND_WORDS = new Set([
  'lake', 'springs', 'city', 'peak', 'diego', 'george', 'louis', 'quarters',
  'hill', 'heights', 'grove', 'park', 'vista', 'beach', 'harbor', 'harbour',
  'valley', 'ridge', 'falls', 'bay', 'island', 'west', 'east', 'north', 'south',
  'antonio', 'francisco', 'jose', 'paulo', 'aires',
]);

const PLACE_PREFIX_WORDS = new Set(['mount', 'mt', 'st', 'saint', 'san', 'santa', 'fort', 'port', 'los', 'las']);

const TEMPLE_ACTIONS = [
  ['groundbreaking', /\b(ground\s*breaking|broke ground|breaks ground|breaking ground|construction kickoff|construction (?:begins|begun|underway|starts|started)|starts construction|begins construction|kickoff for .{0,40}temple|temple begins construction)\b/i],
  ['dedication', /\b(dedicat(?:ion|ed|es|ing))\b/i],
  ['open-house', /\bopen\s*hous(?:e|es)\b/i],
  ['announced', /\b(announc(?:ed|es|ing)|plans to build|planned (?:new )?temple|new temple (?:planned|announced))\b/i],
  ['renovation', /\b(renovat(?:ion|e|es|ing|ed)|retrofit|seismic)\b/i],
];

const INDEPENDENT_HOSTS = [
  'apnews.com', 'ap.org', 'reuters.com', 'nytimes.com', 'washingtonpost.com', 'wsj.com',
  'latimes.com', 'usatoday.com', 'npr.org', 'bbc.com', 'bbc.co.uk', 'cnn.com',
  'nbcnews.com', 'abcnews.go.com', 'cbsnews.com', 'theguardian.com', 'religionnews.com',
  'fox13now.com', 'kutv.com', 'abc4.com', 'good4utah.com', 'kuer.org', 'kjzz.org',
  'politico.com', 'theatlantic.com',
];

const INDEPENDENT_SOURCE_RE =
  /\b(associated press|ap news|reuters|new york times|washington post|wall street journal|los angeles times|usa today|\bnpr\b|\bbbc\b|\bcnn\b|nbc news|abc news|cbs news|the guardian|religion news service|fox 13|\bkutv\b|abc ?4|\bkuer\b|\bkjzz\b)\b/i;

const FRIENDLY_HOSTS = ['ldsliving.com'];
const FRIENDLY_SOURCE_RE = /\blds living\b/i;

function storyText(item) {
  return [item?.title, item?.summary, item?.description].filter(Boolean).join('. ');
}

function distinctiveTokens(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 3 && !GENERIC_STORY_TOKENS.has(word)),
  );
}

/** High overlap of distinctive words in the title plus summary. Kept strict so generic temple or church wording does not merge two stories. */
export function similarStoryText(left, right) {
  const a = distinctiveTokens(storyText(left));
  const b = distinctiveTokens(storyText(right));
  if (a.size < 2 || b.size < 2) return false;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared >= 3 && shared / Math.min(a.size, b.size) >= 0.5;
}

function normalizePlace(name) {
  const cleaned = String(name || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = cleaned
    .split(' ')
    .filter((word) => word && !TEMPLE_PLACE_IGNORE.has(word) && !PLACE_FUNCTION_WORDS.has(word));
  if (!parts.length) return '';
  if (parts.length >= 2 && (PLACE_PREFIX_WORDS.has(parts[0]) || PLACE_SECOND_WORDS.has(parts[1]))) {
    return parts.slice(0, 2).join(' ');
  }
  return parts[0];
}

function extractTemplePlaces(text) {
  const places = new Set();
  const raw = String(text || '');
  const patterns = [
    /\b([A-Za-z][A-Za-z.'’-]+(?:\s+[A-Za-z][A-Za-z.'’-]+){0,3})\s+(?:utah\s+)?temples?\b/gi,
    /\btemples?\b(?:[^.]{0,60}?)\bin\s+([A-Za-z][A-Za-z.'’-]+(?:\s+[A-Za-z][A-Za-z.'’-]+)?)/gi,
    /\bin\s+([A-Za-z][A-Za-z.'’-]+(?:\s+[A-Za-z][A-Za-z.'’-]+)?)\b(?:[^.]{0,80}?)\btemples?\b/gi,
  ];
  for (const pattern of patterns) {
    for (const match of raw.matchAll(pattern)) {
      const place = normalizePlace(match[1]);
      if (place.length >= 3) places.add(place);
    }
  }
  return places;
}

function extractTempleActions(text) {
  const actions = new Set();
  const raw = String(text || '');
  for (const [name, pattern] of TEMPLE_ACTIONS) {
    if (pattern.test(raw)) actions.add(name);
  }
  return actions;
}

export function sameTempleEvent(left, right) {
  const leftPlaces = extractTemplePlaces(storyText(left));
  const rightPlaces = extractTemplePlaces(storyText(right));
  if (![...leftPlaces].some((place) => rightPlaces.has(place))) return false;
  const leftActions = extractTempleActions(storyText(left));
  const rightActions = extractTempleActions(storyText(right));
  for (const action of leftActions) if (rightActions.has(action)) return true;
  return false;
}

function normalizeOpponent(name) {
  const parts = String(name || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(?:no|number)\s*\d+\b/g, ' ')
    .replace(/\b(?:the|university|univ|college)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((word) => word && word !== 'byu' && word !== 'brigham' && word !== 'young' && word !== 'cougars' && !TEAM_MASCOTS.has(word));
  if (!parts.length) return '';
  if (parts[0] === 'san' || parts[0] === 'saint' || parts[0] === 'st' || parts[0] === 'utah' || parts[0] === 'ohio' || parts[0] === 'iowa' || parts[0] === 'kansas' || parts[0] === 'texas' || parts[0] === 'florida' || parts[0] === 'arizona' || parts[0] === 'oregon' || parts[0] === 'washington' || parts[0] === 'michigan' || parts[0] === 'penn' || parts[0] === 'north' || parts[0] === 'south' || parts[0] === 'west' || parts[0] === 'east' || parts[0] === 'new') {
    return parts.slice(0, Math.min(3, parts.length)).join(' ');
  }
  return parts[0];
}

function extractOpponents(text) {
  const opponents = new Set();
  const raw = String(text || '');
  const patterns = [
    /\b(?:byu|brigham young|cougars)\b.{0,48}?\b(?:beats?|defeats?|defeated|beat|over|against|versus|vs\.?|falls? to|fell to|loses? to|lost to|hosts?|visits?|knocks? off|tops|downs|routs|edges|upsets?)\s+(?:no\.\s*\d+\s+)?([A-Za-z][A-Za-z.&'’-]+(?:\s+[A-Za-z][A-Za-z.&'’-]+){0,3})/gi,
    /\b(?:no\.\s*\d+\s+)?([A-Za-z][A-Za-z.&'’-]+(?:\s+[A-Za-z][A-Za-z.&'’-]+){0,3})\s+(?:beats?|defeats?|defeated|beat|hosts?|visits?|knocks? off|tops|downs|routs|edges|upsets?)\s+(?:no\.\s*\d+\s+)?(?:byu|brigham young|cougars)\b/gi,
    /\b([A-Za-z][A-Za-z.&'’-]+(?:\s+[A-Za-z][A-Za-z.&'’-]+){0,3})\s+\d{1,3}\s*[-–]\s*(?:byu|brigham young|cougars)\b/gi,
    /\b(?:byu|brigham young|cougars)\s+\d{1,3}\s*[-–]\s*\d{1,3}\s+([A-Za-z][A-Za-z.&'’-]+(?:\s+[A-Za-z][A-Za-z.&'’-]+){0,3})/gi,
    /\b(?:byu|brigham young|cougars)\b.{0,40}?\b(?:win|victory|loss|heartbreaker)\b.{0,24}?\b(?:over|against|to)\s+(?:no\.\s*\d+\s+)?([A-Za-z][A-Za-z.&'’-]+(?:\s+[A-Za-z][A-Za-z.&'’-]+){0,3})/gi,
    /\b(?:win|victory|loss|recap)\b.{0,24}?\b(?:over|against|versus|vs\.?)\s+(?:no\.\s*\d+\s+)?([A-Za-z][A-Za-z.&'’-]+(?:\s+[A-Za-z][A-Za-z.&'’-]+){0,3})/gi,
  ];
  for (const pattern of patterns) {
    for (const match of raw.matchAll(pattern)) {
      const opponent = normalizeOpponent(match[1]);
      if (opponent.length >= 3) opponents.add(opponent);
    }
  }
  return opponents;
}

function sportOf(item) {
  const text = `${storyText(item)} ${item?.url || ''}`;
  if (/\/ncaaf\/|\/college-football\/|\/cfb\//i.test(text)) return 'football';
  if (/\/ncaab\/|\/college-basketball\/|\/mens-basketball\/|\/womens-basketball\//i.test(text)) return 'basketball';
  for (const [name, pattern] of SPORT_WORDS) {
    if (pattern.test(text)) return name;
  }
  return '';
}

function isGameCoverage(item) {
  const text = storyText(item);
  if (!BYU_RE.test(text) && !/\b(?:brigham young|cougars)\b/i.test(text)) return false;
  return GAME_RESULT_RE.test(text) || SPORTS_RE.test(text) || GAME_RE.test(text) || isBoxScore(item);
}

/** Two outlets reporting the same BYU game result, including a box-score line. */
export function sameGameResult(left, right) {
  if (!isGameCoverage(left) || !isGameCoverage(right)) return false;
  const leftText = storyText(left);
  const rightText = storyText(right);
  const leftSport = sportOf(left);
  const rightSport = sportOf(right);
  if (leftSport && rightSport && leftSport !== rightSport) return false;
  const leftOpponents = extractOpponents(leftText);
  const rightOpponents = extractOpponents(rightText);
  if (![...leftOpponents].some((name) => rightOpponents.has(name))) return false;
  return GAME_RESULT_RE.test(leftText) && GAME_RESULT_RE.test(rightText);
}

/**
 * True when two items cover the same event: near-identical titles, high
 * title-and-summary overlap, the same temple action, or the same BYU game.
 */
export function sameStory(left, right) {
  if (similarTitle(left?.title || '', right?.title || '')) return true;
  if (similarStoryText(left, right)) return true;
  if (sameTempleEvent(left, right)) return true;
  return sameGameResult(left, right);
}

export function isIndependentOutlet(item) {
  const host = hostOf(item?.url || '');
  if (INDEPENDENT_HOSTS.some((name) => host === name || host.endsWith(`.${name}`))) return true;
  return INDEPENDENT_SOURCE_RE.test(item?.source || '');
}

export function isChurchFriendly(item) {
  if (item?.church || isChurch(item?.source || '', item?.url || '')) return true;
  const host = hostOf(item?.url || '');
  if (FRIENDLY_HOSTS.some((name) => host === name || host.endsWith(`.${name}`))) return true;
  return FRIENDLY_SOURCE_RE.test(item?.source || '');
}

/**
 * Lower is better: Salt Lake Tribune, then independent outlets, then everyone
 * else, then church-owned or church-friendly sources.
 */
export function sourcePreference(item) {
  if (item?.tribune || isTribune(item?.source || '', item?.url || '', item?.show)) return 0;
  if (isIndependentOutlet(item)) return 1;
  if (isChurchFriendly(item)) return 3;
  return 2;
}

/**
 * Same-story ranking. A real recap beats a generic box score; among recaps
 * the existing source order still holds.
 */
export function storyPreference(item) {
  return (isBoxScore(item) ? 10 : 0) + sourcePreference(item);
}

function storyTwins(item, others) {
  return others.filter((other) => {
    if (isOwnSource(other)) return similarTitle(other.title || '', item.title || '');
    return sameStory(other, item);
  });
}

function hasEqualOrBetterStory(candidate, others) {
  if (isOwnSource(candidate)) return false;
  return storyTwins(candidate, others).some((other) => (
    isOwnSource(other) || storyPreference(other) <= storyPreference(candidate)
  ));
}

export function countsOf(items) {
  const counts = {
    total: items.length,
    article: 0,
    video: 0,
    podcast: 0,
    reddit: 0,
    church: 0,
    tribune: 0,
    blog: 0,
    satire: 0,
    gu: 0,
    own: 0,
    exmormon: 0,
    mormon: 0,
  };
  for (const item of items) addCount(counts, item);
  counts.total = items.length;
  return counts;
}

function addCount(counts, item) {
  counts[item.type] = (counts[item.type] || 0) + 1;
  if (item.church) counts.church += 1;
  if (item.tribune) counts.tribune += 1;
  if (item.blog) counts.blog += 1;
  if (item.satire) counts.satire += 1;
  if (item.generallyUnquotable) counts.gu += 1;
  if (item.ownChannel) counts.own += 1;
  if (item.subreddit === 'r/exmormon') counts.exmormon += 1;
  if (item.subreddit === 'r/mormon') counts.mormon += 1;
}

function majorEnough(item) {
  return item.major === true && HARD_NEWS_RE.test(`${item.title} ${item.description || ''} ${item.summary || ''}`);
}

export function rejectionReason(candidate, existing, chosen, options = {}) {
  const { allowReddit = true, satireAllowed = true } = options;
  if (isGenericSports(candidate)) return 'sports';
  if (isShoppingPost(candidate)) return 'shopping';
  if (isByuSports(candidate)) {
    const editionSports = editionByuSports(existing, chosen);
    if (
      editionSports.length >= LIMITS.byuSportsEdition
      && !editionSports.some((item) => byuSportsRank(candidate) > byuSportsRank(item))
    ) {
      return 'byu-sports-cap';
    }
    const prior = [...(options.headlineItems || []), ...existing, ...chosen, candidate];
    if (
      itemInHeadlineWindow(candidate, prior)
      && headlineByuSports(prior).length > LIMITS.byuSportsHeadlines
      && !editionSports.some((item) => byuSportsRank(candidate) > byuSportsRank(item))
    ) {
      return 'byu-sports-cap';
    }
  }
  if (candidate.type === 'tiktok' || /tiktok\.com/i.test(candidate.url)) return 'tiktok';
  if (candidate.type === 'reddit' && !allowReddit) return 'reddit-images-off';
  if (candidate.culturalHall && !candidate.culturalHallNews) return 'cultural-hall';
  const combined = [...existing, ...chosen];
  if (combined.some((item) => canonicalUrl(item.url) === canonicalUrl(candidate.url))) return 'duplicate-url';
  // Items kept earlier in this edition count as headlines too. A second pass
  // after a failed page check passes them as `existing`, not as `chosen`.
  const prior = [...(options.headlineItems || []), ...existing];
  if (repeatsHeadlineSource(candidate, prior, chosen)) return 'repeat-source';
  if (candidate.ownChannel && combined.some((item) => item.ownChannel)) return 'own-channel-cap';
  if (candidate.generallyUnquotable && combined.filter((item) => item.generallyUnquotable).length >= 1) return 'gu-cap';
  if (candidate.subreddit === 'r/exmormon' && combined.some((item) => item.subreddit === 'r/exmormon')) return 'subreddit-cap';
  if (candidate.subreddit === 'r/mormon' && combined.some((item) => item.subreddit === 'r/mormon')) return 'subreddit-cap';
  if (candidate.satire && (!satireAllowed || combined.some((item) => item.satire))) return 'satire-cap';
  if (candidate.tribune && combined.filter((item) => item.tribune).length >= LIMITS.tribune) return 'tribune-cap';
  if (candidate.blog && combined.filter((item) => item.blog).length >= LIMITS.blog) return 'blog-cap';
  if (candidate.church) {
    const churchCount = combined.filter((item) => item.church).length;
    const ceiling = majorEnough(candidate) ? LIMITS.churchMajor : LIMITS.church;
    if (churchCount >= ceiling) return 'church-cap';
    if (churchCount >= LIMITS.church && !majorEnough(candidate)) return 'church-cap';
  }
  if (combined.some((item) => similarTitle(item.title, candidate.title))) return 'duplicate-story';
  if (headlineWindow(prior).some((item) => similarTitle(item.title || '', candidate.title))) return 'duplicate-story';
  if (hasEqualOrBetterStory(candidate, combined)) return 'duplicate-story';
  if (hasEqualOrBetterStory(candidate, headlineWindow(prior))) return 'duplicate-story';
  const counts = countsOf(combined);
  if (counts.total >= LIMITS.total && !candidate.ownChannel) return 'total-cap';
  if (candidate.type === 'article' && counts.article >= LIMITS.articleMax) return 'article-cap';
  if (candidate.type === 'video' && counts.video >= LIMITS.videoMax) return 'video-cap';
  if (candidate.type === 'podcast' && counts.podcast >= LIMITS.podcastMax) return 'podcast-cap';
  if (candidate.type === 'reddit' && counts.reddit >= LIMITS.redditMax) return 'reddit-cap';
  return '';
}

function byPreference(left, right) {
  if (left.ownChannel !== right.ownChannel) return left.ownChannel ? -1 : 1;
  if (left.ownChannel && left.short !== right.short) return left.short ? 1 : -1;
  if (left.newsy !== right.newsy) return left.newsy ? -1 : 1;
  if (isByuSports(left) && isByuSports(right)) {
    const rank = byuSportsRank(right) - byuSportsRank(left);
    if (rank) return rank;
  }
  return (right.score || 0) - (left.score || 0) || right.publishedAt.localeCompare(left.publishedAt);
}

/** Keep non-sports order, but try higher-ranked BYU sports candidates first. */
function prioritizeByuSports(list) {
  const sports = list.filter(isByuSports).sort(byPreference);
  let index = 0;
  return list.map((item) => (isByuSports(item) ? sports[index++] : item));
}

/**
 * Code picks the edition. Gemini may supply a preferred id order; anything it
 * skips is still eligible to fill a cap that is under its target.
 */
export function chooseItems(pool, existing, options) {
  const ordered = [...pool].sort(byPreference);
  const preferred = [];
  const seen = new Set();
  for (const id of options.preferredIds || []) {
    const found = ordered.find((item) => item.candidateId === id);
    if (found && !seen.has(found.candidateId)) {
      preferred.push(found);
      seen.add(found.candidateId);
    }
  }
  for (const item of ordered) {
    if (!seen.has(item.candidateId)) preferred.push(item);
  }
  preferred.splice(0, preferred.length, ...prioritizeByuSports(preferred));
  const chosen = [];
  const take = (item, extra = {}) => {
    const twins = isOwnSource(item) ? [] : chosen.filter((entry) => !isOwnSource(entry) && sameStory(entry, item));
    if (twins.some((entry) => storyPreference(entry) <= storyPreference(item))) return false;
    let withoutTwin = twins.length ? chosen.filter((entry) => !twins.includes(entry)) : chosen;
    if (isByuSports(item)) {
      const weaker = withoutTwin.filter((entry) => isByuSports(entry) && byuSportsRank(entry) < byuSportsRank(item));
      if (weaker.length) withoutTwin = withoutTwin.filter((entry) => !weaker.includes(entry));
    }
    if (rejectionReason(item, existing, withoutTwin, { ...options, ...extra })) return false;
    for (const twin of twins) chosen.splice(chosen.indexOf(twin), 1);
    if (isByuSports(item)) {
      for (const weaker of chosen.filter((entry) => isByuSports(entry) && byuSportsRank(entry) < byuSportsRank(item))) {
        chosen.splice(chosen.indexOf(weaker), 1);
      }
    }
    chosen.push(item);
    return true;
  };

  for (const item of ordered) {
    if (!item.ownChannel) continue;
    if (take(item)) break;
  }

  const need = (type, target) => {
    const have = [...existing, ...chosen].filter((item) => item.type === type).length;
    return Math.max(0, target - have);
  };
  const takeType = (type, target) => {
    let remaining = need(type, target);
    if (remaining <= 0) return;
    for (const item of preferred) {
      if (remaining <= 0) break;
      if (item.type !== type || chosen.includes(item)) continue;
      if (take(item)) remaining -= 1;
    }
  };

  takeType('podcast', LIMITS.podcastIdeal);
  takeType('video', LIMITS.videoMax);
  takeType('article', LIMITS.articleMax);
  if (options.allowReddit) takeType('reddit', LIMITS.redditMax);

  const total = () => existing.length + chosen.length;
  if (total() < 8) {
    for (const item of preferred) {
      if (total() >= 8) break;
      if (item.score < 0 || chosen.includes(item)) continue;
      take(item, { allowRepeatShow: true });
    }
  }
  if (total() < 10) {
    takeType('podcast', LIMITS.podcastMax);
    for (const item of preferred) {
      if (total() >= 10) break;
      if (item.score < 0 || chosen.includes(item)) continue;
      take(item);
    }
  }
  for (const item of preferred) {
    if (total() >= LIMITS.total) break;
    if (item.score < 0 || chosen.includes(item)) continue;
    take(item);
  }
  return chosen;
}

export function blockedShowsFrom(items) {
  const ranked = [...items].sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  const shows = new Set();
  for (const item of ranked.slice(0, 20)) {
    if ((item.type === 'video' || item.type === 'podcast') && item.show && !item.ownChannel) shows.add(item.show);
  }
  return shows;
}

export function satireRecently(dayMap, date) {
  const previous = previousDate(date);
  const before = previousDate(previous);
  for (const day of [previous, before]) {
    const file = dayMap.get(day);
    if (!file) continue;
    for (const edition of file.editions || []) {
      for (const item of edition.items || []) {
        if (item.satire === true) return true;
      }
    }
  }
  return false;
}

export function feedItemsOn(dayFile) {
  if (!dayFile) return [];
  const items = [];
  for (const edition of dayFile.editions || []) {
    for (const item of edition.items || []) items.push({ ...item, edition: edition.name });
  }
  return items;
}

export function refreshFlags(item) {
  const show = item.ownChannel ? 'own-channel' : showKeyFor(item.source, item.url, item.title);
  const ownChannel = item.type === 'video' && (item.ownChannel || show === 'own-channel');
  return {
    ...item,
    show: ownChannel ? 'own-channel' : show,
    ownChannel,
    generallyUnquotable: show === 'generally-unquotable' || item.generallyUnquotable === true,
    church: isChurch(item.source, item.url),
    tribune: isTribune(item.source, item.url, ownChannel ? 'own-channel' : show),
    blog: isBlog(item.source, item.url, item.blog === true),
    satire: ownChannel ? false : item.satire === true || isSatire(item.source, item.url),
  };
}

export function annotateFeedItem(item) {
  const show = showKeyFor(item.source || '', item.url || '', item.title || '');
  const ownChannel = item.type === 'video' && (show === 'own-channel' || item.source === 'Mormon News Roundup');
  return {
    ...item,
    show: ownChannel ? 'own-channel' : show,
    ownChannel,
    short: isShortUrl(item.url || '', item.title || ''),
    generallyUnquotable: show === 'generally-unquotable',
    culturalHall: show === 'cultural-hall',
    church: isChurch(item.source || '', item.url || ''),
    tribune: isTribune(item.source || '', item.url || '', show),
    blog: isBlog(item.source || '', item.url || '', false),
    satire: item.satire === true || isSatire(item.source || '', item.url || ''),
    subreddit: item.subreddit || (item.type === 'reddit' ? item.source : ''),
  };
}

export function itemIsLate(iso, day) {
  return etDate(iso) === day && etHour(iso) >= 12;
}

export function onDate(iso, day) {
  return etDate(iso) === day;
}
