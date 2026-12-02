/**
 * App-wide settings the owner or curator may need to change.
 * Everything else in the app reads from here.
 */

/**
 * GitHub Pages project site for this repo. The path must match
 * `experiments.baseUrl` in app.json so the published website loads its
 * scripts. Local `npm run web` does not use this path.
 */
export const WEB_BASE_PATH = '/mormon-news-roundup';

/**
 * Where the live feed is hosted, with no trailing slash.
 *
 * The native app and the website both request:
 *   {FEED_BASE_URL}/index.json
 *   {FEED_BASE_URL}/days/YYYY-MM-DD.json
 *
 * Publishing a day does not change this string. Commit the JSON under feed/
 * and push to main. GitHub Actions copies that folder to this address.
 *
 * An empty string is only a local escape hatch: the app then reads the copy
 * of feed/ bundled into the build and never tries the network.
 */
export const FEED_BASE_URL = 'https://mormonnewsroundup.github.io/mormon-news-roundup/feed';

/**
 * Verified from the YouTube link published on https://mormonnewsroundup.org
 * (the site's own social profile URL). Not a guess.
 */
export const YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/@MormonNewsRoundup';

/** Also linked from mormonnewsroundup.org. */
export const PATREON_URL = 'https://www.patreon.com/MormonNewsRoundup';

export const WEBSITE_URL = 'https://mormonnewsroundup.org';

/** The public news page on the show's website. */
export const BREAKING_NEWS_URL = 'https://mormonnewsroundup.org/breaking-news';

/** App Store privacy policy and support pages. Also listed in app.json extra. */
export const PRIVACY_POLICY_URL = 'https://mormonnewsroundup.org/privacy';
export const APP_SUPPORT_URL = 'https://mormonnewsroundup.org/app-support';

/**
 * Non-consumable App Store product. This id already exists in App Store
 * Connect as a $0.99 Remove Ads purchase. There is no login and no receipt server.
 */
export const REMOVE_ADS_PRODUCT_ID = 'remove_ads';

export const REMOVE_ADS_PRICE_LABEL = '$0.99';

/** Visible label for the non-consumable. Kept even when the store price query fails. */
export const REMOVE_ADS_BUTTON_LABEL = `Remove Ads - ${REMOVE_ADS_PRICE_LABEL}`;

export const RESTORE_PURCHASES_LABEL = 'Restore Purchases';

/**
 * 1.0.2 keeps ads and the one-time Remove Ads purchase. The owner approved both.
 * AdMob app id, tracking text, and SKAdNetwork ids are in the
 * react-native-google-mobile-ads plugin in app.json. Development builds
 * request Google's test ad units; release builds use the live units.
 */
export const ADS_ENABLED = true;
export const IAP_ENABLED = true;

/**
 * Daily headlines email (1.0.4). Signups go to a Brevo hosted subscription
 * form that feeds the separate "MNR Daily Headlines" list, never the monthly
 * newsletter list. Paste the form's public "serve" URL here, for example
 * https://xxxxxxxx.sibforms.com/serve/MUIF... (Brevo > Contacts > Forms >
 * Share > link). It is a public URL, not an API key. The app never holds a
 * Brevo API key. While this is empty the signup stays hidden.
 */
export const DAILY_EMAIL_FORM_URL = 'https://535f5ebd.sibforms.com/serve/MUIFAFOFFvqhzy7wCZdyd6O51ROVyZE3XVZihA41-A-n1WIWlrAxh7cWQjYqEMIWhc_ul4EahYy85IOnHvo9RBALA7-HwEP3VXh9dCGLAC0oScU1OizbW571fyfe4Lg-eKuPUzo4kiKwvj10419LhcmzZcLmrCiy_M-5l7nOiCWWxFfI2k30o1nGo0JPXAqLoGcoqLOnidVQDQGCSQ==';

/** App Store page, linked from the daily email. */
export const APP_STORE_URL = 'https://apps.apple.com/app/id6828436962';

export function dailyEmailEnabled(): boolean {
  return /^https:\/\/[^/\s]+\.sibforms\.com\/serve\/\S+$/.test(DAILY_EMAIL_FORM_URL.trim());
}

export const APP_PITCH = 'Your Daily Mormon News: Unfiltered';

/** Opening paragraph on About. Shown as written, with no extra label. */
export const ABOUT_INTRO =
  'Mormon News Roundup is the premier app for a daily, unfiltered look at Mormon news: the headlines, investigations, lawsuits, videos, and podcasts about The Church of Jesus Christ of Latter-day Saints, all in one place.';

export const DISCLAIMER =
  'Not affiliated with or endorsed by The Church of Jesus Christ of Latter-day Saints.';

export function feedBaseUrl(): string {
  return FEED_BASE_URL.trim().replace(/\/+$/, '');
}

export function isBundledFeed(): boolean {
  return feedBaseUrl().length === 0;
}
