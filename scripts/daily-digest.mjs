#!/usr/bin/env node
/**
 * Morning email: the top headlines from the live feed, sent as a Brevo
 * campaign to the "MNR Daily Headlines" list. Run by
 * .github/workflows/daily-digest.yml. The API key comes only from the
 * BREVO_API_KEY environment variable and is never printed.
 *
 * DIGEST_MODE
 *   scheduled  Send once per Eastern day, at whatever hour the cron actually starts.
 *   send       Same once-per-Eastern-day send, for a manual run.
 *   test       One campaign test to DIGEST_TEST_EMAIL. Does not email the list.
 *   dry_run    Build the email and write it to the job summary. No Brevo calls.
 */
import { appendFileSync, writeFileSync } from 'node:fs';

import {
  DIGEST_MAX_RECIPIENTS,
  buildDigestHtml,
  buildDigestText,
  DIGEST_LIST_ID,
  campaignListIds,
  campaignName,
  campaignOnEasternDay,
  easternClock,
  pickDigestStories,
  subjectFor,
} from './digest/build.mjs';

const FEED_URL = (process.env.FEED_URL || 'https://mormonnewsroundup.github.io/mormon-news-roundup/feed').replace(/\/+$/, '');
const BREVO = 'https://api.brevo.com/v3';
const MODE = (process.env.DIGEST_MODE || 'scheduled').trim();
const LIST_NAME = (process.env.DIGEST_LIST_NAME || 'MNR Daily Headlines').trim();
const SENDER = {
  name: (process.env.BREVO_SENDER_NAME || 'Mormon News Roundup').trim(),
  email: (process.env.BREVO_SENDER_EMAIL || 'kolob@mormonnewsroundup.org').trim(),
};

function log(message) {
  console.log(message);
}

function summary(markdown) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

async function getJson(url) {
  const response = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

async function loadDays() {
  const index = await getJson(`${FEED_URL}/index.json?ts=${Date.now()}`);
  const dates = [...(index.days ?? [])].sort().reverse().slice(0, 3);
  const days = [];
  for (const date of dates) days.push(await getJson(`${FEED_URL}/days/${date}.json?ts=${Date.now()}`));
  return days;
}

function apiKey() {
  const key = (process.env.BREVO_API_KEY || '').trim();
  if (!key) {
    throw new Error(
      'BREVO_API_KEY is missing. Add it under Settings > Secrets and variables > Actions > New repository secret, named exactly BREVO_API_KEY.',
    );
  }
  return key;
}

async function brevo(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${BREVO}${path}`, {
    method,
    headers: {
      'api-key': apiKey(),
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : null),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    // Brevo error bodies hold a code and a message, never the key.
    throw new Error(`Brevo ${method} ${path.split('?')[0]} answered ${response.status}: ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : {};
}

async function findList() {
  const configured = Number(process.env.BREVO_DIGEST_LIST_ID || '');
  if (Number.isInteger(configured) && configured > 0) return brevo(`/contacts/lists/${configured}`);
  for (let offset = 0; offset < 500; offset += 50) {
    const page = await brevo(`/contacts/lists?limit=50&offset=${offset}`);
    const match = (page.lists ?? []).find((list) => String(list.name).trim().toLowerCase() === LIST_NAME.toLowerCase());
    if (match) return brevo(`/contacts/lists/${match.id}`);
    if ((page.lists ?? []).length < 50) break;
  }
  throw new Error(`No Brevo list named "${LIST_NAME}". Create it, or set BREVO_DIGEST_LIST_ID.`);
}

async function listsOn(campaign) {
  const inline = campaignListIds(campaign);
  if (inline.length > 0) return inline;
  if (!campaign?.id) return [];
  const detail = await brevo(`/emailCampaigns/${campaign.id}?excludeHtmlContent=true`);
  return campaignListIds(detail);
}

/**
 * A campaign to this list that Brevo already sent or scheduled on today's
 * Eastern date. Drafts (campaign tests) are ignored. Throws if Brevo cannot
 * be read; the caller must not send in that case.
 */
async function alreadySentToday(listId, now) {
  const today = easternClock(now).date;
  for (let offset = 0; offset < 400; offset += 50) {
    const page = await brevo(`/emailCampaigns?limit=50&offset=${offset}&sort=desc&excludeHtmlContent=true`);
    const campaigns = page.campaigns ?? [];
    for (const campaign of campaigns) {
      if (!campaignOnEasternDay(campaign, today)) continue;
      const lists = await listsOn(campaign);
      if (lists.includes(Number(listId))) return campaign;
    }
    if (campaigns.length < 50) break;
  }
  return null;
}

async function main() {
  const now = process.env.DIGEST_NOW ? new Date(process.env.DIGEST_NOW) : new Date();
  const { date } = easternClock(now);
  log(`Mode ${MODE}. Eastern date ${date}.`);

  if (!['scheduled', 'send', 'test', 'dry_run'].includes(MODE)) throw new Error(`Unknown DIGEST_MODE "${MODE}".`);

  if ((MODE === 'scheduled' || MODE === 'send' || MODE === 'test') && !(process.env.BREVO_API_KEY || '').trim()) {
    const message =
      'BREVO_API_KEY is not set yet, so no email was sent. Add it under Settings > Secrets and variables > Actions, named exactly BREVO_API_KEY.';
    // The scheduled run stays green until the key exists, so it does not email a failure every morning.
    if (MODE === 'scheduled') {
      console.log(`::warning::${message}`);
      summary(`### Daily email not set up\n${message}`);
      return;
    }
    throw new Error(message);
  }

  const stories = pickDigestStories(await loadDays(), now);
  if (stories.length === 0) {
    log('No new stories in the last 24 hours. Skipping the email.');
    summary(`### Daily email skipped\nNo new stories in the feed in the last 24 hours (${date}).`);
    return;
  }

  const subject = subjectFor(stories);
  const text = buildDigestText(stories);
  log(`${stories.length} stories. Subject: ${subject}`);
  summary(`### Daily email ${date} (${MODE})\n**${subject}**\n\n\`\`\`\n${text}\n\`\`\``);

  if (MODE === 'dry_run') {
    if (process.env.DIGEST_OUT) writeFileSync(process.env.DIGEST_OUT, buildDigestHtml(stories, now));
    log('Dry run. Nothing sent.');
    return;
  }

  if (MODE === 'test') {
    const to = (process.env.DIGEST_TEST_EMAIL || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new Error('DIGEST_TEST_EMAIL is missing or not an email address.');
    // A campaign test, not a transactional message. {{ unsubscribe }} is filled
    // in only for campaigns, and it removes the reader from this list.
    const list = await findList();
    const campaign = await brevo('/emailCampaigns', {
      method: 'POST',
      body: {
        name: `${campaignName(date)} test ${now.getTime()}`,
        subject: `[Test] ${subject}`,
        previewText: 'The top Mormon news stories this morning.',
        sender: SENDER,
        htmlContent: buildDigestHtml(stories, now),
        recipients: { listIds: [Number(list.id)] },
      },
    });
    await brevo(`/emailCampaigns/${campaign.id}/sendTest`, { method: 'POST', body: { emailTo: [to] } });
    log('Test copy sent to the test address only.');
    summary('Test copy sent to the test address only. No subscribers were emailed.');
    return;
  }

  const name = campaignName(date);
  let list;
  let prior;
  try {
    list = await findList();
    const guardIds = [...new Set([DIGEST_LIST_ID, Number(list.id)])];
    for (const id of guardIds) {
      prior = await alreadySentToday(id, now);
      if (prior) break;
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`::error::Not sending. Could not check whether today's email already went out. ${reason}`);
    summary(`### Daily email skipped\nCould not verify an earlier send today, so nothing was sent.\n\n${reason}`);
    return;
  }
  if (prior) {
    log(`Campaign #${prior.id} (${prior.status}) to list ${DIGEST_LIST_ID} was already sent or scheduled on ${date}. Once a day only.`);
    summary(`### Daily email skipped\nCampaign #${prior.id} was already sent or scheduled today (${date}).`);
    return;
  }

  const recipients = Number(list.uniqueSubscribers ?? list.totalSubscribers ?? 0);
  log(`List "${list.name}" (#${list.id}) has ${recipients} subscribers.`);
  if (recipients === 0) {
    log('No subscribers yet. Skipping.');
    summary('No subscribers on the list yet, so nothing was sent.');
    return;
  }
  if (recipients > DIGEST_MAX_RECIPIENTS) {
    throw new Error(
      `${recipients} subscribers is over the ${DIGEST_MAX_RECIPIENTS} safety cap for Brevo's free plan (300 emails a day). Not sending. Upgrade the Brevo plan, then raise DIGEST_MAX_RECIPIENTS.`,
    );
  }

  const campaign = await brevo('/emailCampaigns', {
    method: 'POST',
    body: {
      name,
      subject,
      previewText: 'The top Mormon news stories this morning.',
      sender: SENDER,
      htmlContent: buildDigestHtml(stories, now),
      recipients: { listIds: [Number(list.id)] },
    },
  });
  await brevo(`/emailCampaigns/${campaign.id}/sendNow`, { method: 'POST' });
  log(`Sent campaign #${campaign.id} to ${recipients} subscribers.`);
  summary(`Sent campaign #${campaign.id} to ${recipients} subscribers.`);
}

main().catch((error) => {
  console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
