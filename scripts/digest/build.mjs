/**
 * Pure helpers for the morning email. No network here, so
 * scripts/daily-digest.test.mjs can run them.
 */

export const DIGEST_MAX_STORIES = 8;
export const DIGEST_MIN_STORIES = 5;
/** A story counts as new for this long after it was published. */
export const DIGEST_NEW_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Older stories may top the email up to the minimum, but not from further back than this. */
export const DIGEST_TOPUP_WINDOW_MS = 48 * 60 * 60 * 1000;
/** Free Brevo plans send 300 emails a day. Stop short of that. */
export const DIGEST_MAX_RECIPIENTS = 280;
export const OWN_SOURCE = 'Mormon News Roundup';
export const APP_STORE_URL = 'https://apps.apple.com/app/id6828436962';
export const CAMPAIGN_PREFIX = 'MNR Daily Headlines';

const TIME_ZONE = 'America/New_York';

/** YYYY-MM-DD and hour on the Eastern clock. */
export function easternClock(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/**
 * Kept for the old 7–10 AM window. Scheduled runs no longer use it: GitHub
 * starts those jobs hours late, so the script sends once per Eastern day instead.
 */
export function isMorningWindow(now) {
  const { hour } = easternClock(now);
  return hour >= 7 && hour < 10;
}

export function campaignName(easternDate) {
  return `${CAMPAIGN_PREFIX} ${easternDate}`;
}

/** Brevo list "MNR Daily Headlines". */
export const DIGEST_LIST_ID = 11;

const SENT_OR_SCHEDULED = new Set(['sent', 'queued', 'inprocess', 'archive', 'suspended']);

function campaignInstantDay(value) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return easternClock(parsed).date;
}

/** List ids on a Brevo campaign, whether the API returns numbers or `{ id }` objects. */
export function campaignListIds(campaign) {
  const recipients = campaign?.recipients ?? {};
  const raw = recipients.lists ?? recipients.listIds ?? [];
  return raw
    .map((entry) => Number(typeof entry === 'object' && entry ? entry.id : entry))
    .filter((id) => Number.isInteger(id) && id > 0);
}

/**
 * True when this campaign was sent or scheduled on the given Eastern day.
 * Drafts, including campaign tests, do not count.
 */
export function campaignOnEasternDay(campaign, easternDate) {
  const status = String(campaign?.status ?? '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (!SENT_OR_SCHEDULED.has(status)) return false;
  return campaignInstantDay(campaign?.sentDate) === easternDate || campaignInstantDay(campaign?.scheduledAt) === easternDate;
}

/** A campaign to this list that already went out, or is scheduled, on this Eastern day. */
export function earlierDigestCampaign(campaigns, listId, easternDate) {
  const wanted = Number(listId);
  return (
    campaigns.find((campaign) => campaignListIds(campaign).includes(wanted) && campaignOnEasternDay(campaign, easternDate)) ??
    null
  );
}

function sourceKey(item) {
  return String(item.channel || item.source || '').trim().toLowerCase();
}

/** Every item from the given day files, newest first, one per source (Mormon News Roundup exempt). */
export function rankStories(days) {
  const seen = new Set();
  const ids = new Set();
  const items = [];
  for (const day of days) {
    for (const edition of day?.editions ?? []) {
      for (const item of edition?.items ?? []) {
        if (!item || typeof item.title !== 'string' || typeof item.url !== 'string') continue;
        if (!/^https:\/\//.test(item.url)) continue;
        if (ids.has(item.id)) continue;
        const time = Date.parse(item.publishedAt);
        if (!Number.isFinite(time)) continue;
        ids.add(item.id);
        items.push({ ...item, time });
      }
    }
  }
  items.sort((a, b) => b.time - a.time);
  const picked = [];
  for (const item of items) {
    const key = sourceKey(item);
    const own = key === OWN_SOURCE.toLowerCase();
    if (!own && key && seen.has(key)) continue;
    if (key) seen.add(key);
    picked.push(item);
  }
  return picked;
}

/**
 * Stories for this morning. Empty when nothing was published in the last
 * day, which means the email is skipped.
 */
export function pickDigestStories(days, now) {
  const ranked = rankStories(days).filter((item) => item.time <= now.getTime() + 5 * 60 * 1000);
  const fresh = ranked.filter((item) => now.getTime() - item.time <= DIGEST_NEW_WINDOW_MS);
  if (fresh.length === 0) return [];
  const chosen = fresh.slice(0, DIGEST_MAX_STORIES);
  if (chosen.length < DIGEST_MIN_STORIES) {
    for (const item of ranked) {
      if (chosen.length >= DIGEST_MIN_STORIES) break;
      if (chosen.includes(item)) continue;
      if (now.getTime() - item.time > DIGEST_TOPUP_WINDOW_MS) continue;
      chosen.push(item);
    }
  }
  return chosen;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (match, name) => {
    const lower = name.toLowerCase();
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
    return ENTITIES[lower] ?? match;
  });
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** One line: the first sentence, cut at a word near 160 characters. */
export function oneLine(summary, limit = 160) {
  const clean = decodeEntities(summary).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  // Initials such as "Robert R." and short titles do not end the line.
  const sentence = clean.match(/^.{20,}?(?<!\b(?:[A-Z]|Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|U\.S))[.!?](?=\s|$)/)?.[0] ?? clean;
  if (sentence.length <= limit) return sentence;
  const cut = sentence.slice(0, limit);
  const space = cut.lastIndexOf(' ');
  return `${(space > 80 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

export function displaySource(item) {
  return decodeEntities(item.channel || item.source || '').trim();
}

/** Headline text for the email. Drops #shorts and other #tags, then leftover separators. */
export function emailTitle(title) {
  let text = decodeEntities(title).replace(/#\w+/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  text = text.replace(/(?:\s*[-|–—]+\s*)+$/u, '').trim();
  text = text.replace(/(?:\s+[.…,;:]+)+$/u, '').trim();
  return text.replace(/\s+/g, ' ').trim();
}

export function subjectFor(stories) {
  const lead = emailTitle(stories[0]?.title ?? '');
  const clipped = lead.length > 70 ? lead.slice(0, 70).replace(/\s+\S*$/, '') : lead;
  const short = emailTitle(clipped);
  return short ? `Today's Mormon News: ${short}` : "Today's Mormon News";
}

function longDate(now) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(now);
}

/**
 * Email HTML. {{ unsubscribe }} is Brevo's campaign tag for the
 * unsubscribe link; Brevo fills it in for each reader.
 */
export function buildDigestHtml(stories, now, { unsubscribeTag = '{{ unsubscribe }}' } = {}) {
  const navy = '#1D1838';
  const gold = '#F5E6B3';
  const cream = '#F6F1E7';
  const rows = stories
    .map((item) => {
      const title = escapeHtml(emailTitle(item.title));
      const source = escapeHtml(displaySource(item));
      const line = escapeHtml(oneLine(item.summary));
      const url = escapeHtml(item.url);
      return `
        <tr><td style="padding:16px 0;border-bottom:1px solid #E4DCCB;">
          <div style="font:700 11px/1.4 Arial,Helvetica,sans-serif;letter-spacing:1px;text-transform:uppercase;color:#5E5878;">${source}</div>
          <a href="${url}" style="display:block;margin-top:4px;font:700 19px/1.3 Georgia,'Times New Roman',serif;color:${navy};text-decoration:none;">${title}</a>
          ${line ? `<div style="margin-top:6px;font:15px/1.5 Arial,Helvetica,sans-serif;color:#3A3550;">${line}</div>` : ''}
          <a href="${url}" style="display:inline-block;margin-top:8px;font:700 14px/1.4 Arial,Helvetica,sans-serif;color:#3F2D86;">Read the story &rarr;</a>
        </td></tr>`;
    })
    .join('');
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mormon News Roundup</title></head>
<body style="margin:0;padding:0;background:${cream};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFCF7;border-radius:12px;overflow:hidden;">
        <tr><td style="background:${navy};padding:22px 24px;border-bottom:4px solid ${gold};">
          <div style="font:700 24px/1.2 Georgia,'Times New Roman',serif;color:#FFFFFF;">Mormon News Roundup</div>
          <div style="margin-top:6px;font:14px/1.4 Arial,Helvetica,sans-serif;color:${gold};">Today's top stories &middot; ${escapeHtml(longDate(now))}</div>
        </td></tr>
        <tr><td style="padding:4px 24px 8px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}
          </table>
        </td></tr>
        <tr><td align="center" style="padding:20px 24px 24px;">
          <a href="${APP_STORE_URL}" style="display:inline-block;background:${navy};color:${gold};font:700 16px/1 Arial,Helvetica,sans-serif;text-decoration:none;padding:14px 22px;border-radius:10px;">Get the Mormon News Roundup app</a>
          <div style="margin-top:10px;font:13px/1.5 Arial,Helvetica,sans-serif;color:#5E5878;">More stories, videos, and podcasts all day, free on the App Store.</div>
        </td></tr>
        <tr><td style="padding:16px 24px 22px;background:#EFE8DA;font:12px/1.6 Arial,Helvetica,sans-serif;color:#5E5878;text-align:center;">
          You are getting this because you signed up for the Mormon News Roundup daily email.<br>
          Not affiliated with or endorsed by The Church of Jesus Christ of Latter-day Saints.<br>
          <a href="${unsubscribeTag}" style="color:#3F2D86;">Unsubscribe</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/** Plain-text twin for the job summary and dry runs. */
export function buildDigestText(stories) {
  return stories
    .map((item, index) => `${index + 1}. ${emailTitle(item.title)}\n   ${displaySource(item)}: ${oneLine(item.summary)}\n   ${item.url}`)
    .join('\n\n')
    .concat(`\n\nGet the app: ${APP_STORE_URL}`);
}
