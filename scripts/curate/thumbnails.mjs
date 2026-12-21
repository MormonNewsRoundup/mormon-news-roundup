import { BROWSER_UA, fetchText } from './http.mjs';
import { decodeEntities } from './parse-feed.mjs';
import { youtubeId } from './rules.mjs';

const MIN_WIDTH = 400;

/** Site icons and tiny crops. "nologo" is not a logo. */
export function looksLikeIcon(url) {
  let path = String(url || '');
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    path = String(url || '');
  }
  const lower = path.toLowerCase();
  if (/favicon|site-icon|apple-touch-icon/.test(lower)) return true;
  if (/(^|[^a-z])logo([^a-z]|$)/.test(lower)) return true;
  const cropped = lower.match(/cropped-[^/]*?(\d{1,4})x(\d{1,4})/);
  if (cropped && (Number(cropped[1]) < 300 || Number(cropped[2]) < 300)) return true;
  if (/-(?:32x32|150x150)(?:\.[a-z0-9]+)?$/.test(lower)) return true;
  return false;
}

export function imageSize(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length >= 24 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) return jpegSize(buf);
  if (buf.length >= 16 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return webpSize(buf);
  }
  return null;
}

function jpegSize(buf) {
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    if (offset + 4 > buf.length) break;
    const length = buf.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

function webpSize(buf) {
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const start = buf.indexOf(Buffer.from([0x9d, 0x01, 0x2a]));
    if (start >= 0 && buf.length >= start + 7) {
      return {
        width: buf.readUInt16LE(start + 3) & 0x3fff,
        height: buf.readUInt16LE(start + 5) & 0x3fff,
      };
    }
  }
  return null;
}

function absoluteUrl(value, pageUrl) {
  if (!value) return '';
  try {
    const url = new URL(decodeEntities(value), pageUrl);
    // Some sites still publish http:// image addresses. Ask for the https copy.
    // The picture is fetched and measured before it is kept, so a dead one is dropped.
    if (url.protocol === 'http:') url.protocol = 'https:';
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function metaContent(html, kind, name) {
  const patterns = [
    new RegExp(`<meta[^>]+${kind}=["']${name}(?::secure_url|:src)?["'][^>]*content=["']([^"']+)["']`, 'gi'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*${kind}=["']${name}(?::secure_url|:src)?["']`, 'gi'),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match) return match[1];
  }
  return '';
}

export function pageImages(html, pageUrl) {
  return {
    og: absoluteUrl(metaContent(html, 'property', 'og:image'), pageUrl),
    twitter: absoluteUrl(metaContent(html, 'name', 'twitter:image'), pageUrl),
  };
}

async function fetchImage(url) {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': BROWSER_UA, accept: 'image/*,*/*', range: 'bytes=0-524287' },
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status !== 200 && response.status !== 206) return null;
  const type = response.headers.get('content-type') || '';
  if (/text\/html|application\/json/i.test(type)) return null;
  const buf = Buffer.from(await response.arrayBuffer());
  return { buf, type, finalUrl: response.url };
}

/** ok, small, icon, or unknown when the file could not be measured. */
export async function inspectImage(url) {
  if (!url || !url.startsWith('https://')) return { status: 'unknown' };
  if (looksLikeIcon(url)) return { status: 'icon' };
  try {
    const image = await fetchImage(url);
    if (!image) return { status: 'unknown' };
    const size = imageSize(image.buf);
    if (!size) return { status: 'unknown' };
    if (size.width < MIN_WIDTH) return { status: 'small', width: size.width };
    return { status: 'ok', url: image.finalUrl.startsWith('https://') ? image.finalUrl : url, width: size.width };
  } catch {
    return { status: 'unknown' };
  }
}

/** True when the file is a real picture at least about 400px wide. */
export async function acceptableImage(url) {
  const inspected = await inspectImage(url);
  return inspected.status === 'ok' ? inspected.url : '';
}

const SKIP_ARTICLE_IMAGE_RE =
  /banner|logo|avatar|gravatar|icon|sprite|pixel|emoji|spinner|badge|button|share|sponsor|advert|\/ads?\/|header|footer|placeholder|blank|1x1/i;

const STORY_BODY_OPEN_RE =
  /<(div|section|article|main)\b[^>]*(?:class|id)=["'][^"']*\b(?:entry-content|post-content|article-content|article-body|story-body|story-content|post-body|entry-body)\b[^"']*["'][^>]*>/i;

const ARTICLE_BODY_OPEN_RE = /<([a-z0-9]+)\b[^>]*\bitemprop=["']articleBody["'][^>]*>/i;

const COMMENT_ARTICLE_RE =
  /latest-comments|comment-meta|comment-excerpt|comment-body|wp-block-comment|recentcomments/i;

function tagName(openTag) {
  return (String(openTag).match(/^<([a-z0-9]+)/i) || [])[1] || '';
}

/** Inner HTML of the element that starts at `openIndex`, or the rest of the page. */
function innerHtml(html, openIndex, openTag) {
  const name = tagName(openTag);
  if (!name) return html.slice(openIndex);
  const start = openIndex + openTag.length;
  const pattern = new RegExp(`</?${name}\\b[^>]*>`, 'gi');
  pattern.lastIndex = start;
  let depth = 1;
  let match;
  while ((match = pattern.exec(html))) {
    if (match[0][1] === '/') depth -= 1;
    else if (!/\/>$/.test(match[0])) depth += 1;
    if (depth === 0) return html.slice(start, match.index);
  }
  return html.slice(start);
}

function firstOpenTag(html, pattern) {
  const match = pattern.exec(html);
  return match ? { index: match.index, tag: match[0] } : null;
}

function articleBlocks(html) {
  const blocks = [];
  const openRe = /<article\b[^>]*>/gi;
  let match;
  while ((match = openRe.exec(html))) {
    const inner = innerHtml(html, match.index, match[0]);
    blocks.push({ open: match[0], inner, index: match.index });
    openRe.lastIndex = match.index + match[0].length;
  }
  return blocks;
}

function looksLikeCommentArticle(block) {
  return COMMENT_ARTICLE_RE.test(`${block.open} ${block.inner.slice(0, 400)}`);
}

function articleScore(block) {
  const text = block.inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const images = (block.inner.match(/<img\b/gi) || []).length;
  let score = text.length + images * 200;
  if (/\b(?:type-post|hentry|single-post|post-\d+)\b/i.test(block.open)) score += 5000;
  return score;
}

/**
 * Main post body. WordPress blogs such as By Common Consent put the story in
 * `.entry-content` and use `<article>` for sidebar comment widgets, so the
 * first `<article>` on the page is often not the post.
 */
export function storyBodyHtml(html) {
  const source = String(html || '');
  const body = firstOpenTag(source, STORY_BODY_OPEN_RE) || firstOpenTag(source, ARTICLE_BODY_OPEN_RE);
  if (body) return innerHtml(source, body.index, body.tag);
  const articles = articleBlocks(source).filter((block) => !looksLikeCommentArticle(block));
  if (articles.length) {
    articles.sort((left, right) => articleScore(right) - articleScore(left) || left.index - right.index);
    return articles[0].inner;
  }
  return source;
}

function declaredImageArea(attrs) {
  const orig = attrs.match(/\bdata-orig-size=["'](\d+)\s*,\s*(\d+)["']/i);
  if (orig) return Number(orig[1]) * Number(orig[2]);
  const width = Number(attrs.match(/\bwidth=["']?(\d+)/i)?.[1] || 0);
  const height = Number(attrs.match(/\bheight=["']?(\d+)/i)?.[1] || 0);
  return width && height ? width * height : width;
}

/**
 * Pictures inside the story body. Used when a page has no usable og:image
 * or twitter:image. Site banners, logos, and avatars are skipped. Larger
 * declared photos are listed first so a 640px Christmas picture beats a
 * short collage that only barely clears the 400px width floor.
 */
export function articleImageUrls(html, pageUrl, limit = 6) {
  const scope = storyBodyHtml(html);
  const found = [];
  for (const tag of scope.matchAll(/<img\b[^>]*>/gi)) {
    const attrs = tag[0];
    if (SKIP_ARTICLE_IMAGE_RE.test(attrs.match(/\b(?:class|alt|id)=["']([^"']*)["']/gi)?.join(' ') || '')) continue;
    const raw = attrs.match(/\bdata-orig-file=["']([^"']+)["']/i)?.[1]
      || attrs.match(/\bdata-(?:lazy-)?src=["']([^"']+)["']/i)?.[1]
      || attrs.match(/\bsrc=["']([^"']+)["']/i)?.[1];
    const url = absoluteUrl(raw, pageUrl);
    if (!url || SKIP_ARTICLE_IMAGE_RE.test(url) || found.some((entry) => entry.url === url)) continue;
    found.push({ url, area: declaredImageArea(attrs), order: found.length });
  }
  found.sort((left, right) => (right.area - left.area) || (left.order - right.order));
  return found.slice(0, limit).map((entry) => entry.url);
}

/**
 * Aggregators such as The Mormon Newscast link to the story they summarize
 * ("Read the original article"). Returns that outside link, or ''.
 */
export function originalArticleLink(html, pageUrl) {
  let pageHost = '';
  try {
    pageHost = new URL(pageUrl).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
  const external = (href) => {
    const url = absoluteUrl(href, pageUrl);
    if (!url) return '';
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host && host !== pageHost ? url : '';
  };
  for (const anchor of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = decodeEntities(anchor[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (/read the original|original (?:article|story|report|reporting)|continue reading at|read more at/i.test(text)) {
      const found = external(anchor[1]);
      if (found) return found;
    }
  }
  const marker = html.search(/original reporting/i);
  if (marker >= 0) {
    const after = html.slice(marker, marker + 1500);
    for (const anchor of after.matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)) {
      const found = external(anchor[1]);
      if (found) return found;
    }
  }
  return '';
}

async function firstAcceptable(candidates) {
  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    const accepted = await acceptableImage(candidate);
    if (accepted) return accepted;
  }
  return '';
}

/**
 * og:image, then twitter:image, then the largest RSS image, then YouTube
 * maxres and hq. If the page has none, the largest real picture in the story
 * body, then the og:image of the original article the page links to.
 * Icons and pictures under 400px wide are skipped.
 */
export async function chooseThumbnail({ html = '', pageUrl = '', rssImages = [], videoId = '', followOriginal = true } = {}) {
  const fromPage = html ? pageImages(html, pageUrl) : { og: '', twitter: '' };
  const rss = [...rssImages]
    .filter((image) => image?.url)
    .sort((left, right) => (right.width || 0) - (left.width || 0));
  const candidates = [
    fromPage.og,
    fromPage.twitter,
    ...rss.map((image) => image.url),
  ];
  if (videoId) {
    candidates.push(`https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`);
    candidates.push(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
  }
  const direct = await firstAcceptable(candidates);
  if (direct || !html || videoId) return direct;
  const inStory = await firstAcceptable(articleImageUrls(html, pageUrl));
  if (inStory) return inStory;
  if (!followOriginal) return '';
  const original = originalArticleLink(html, pageUrl);
  if (!original) return '';
  try {
    const originalHtml = await fetchText(original, { maxBytes: 400_000 });
    return await chooseThumbnail({ html: originalHtml, pageUrl: original, followOriginal: false });
  } catch {
    return '';
  }
}

export function youtubeThumbId(url) {
  return youtubeId(url);
}
