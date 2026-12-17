import { fetch as defaultFetch } from '../http.js';
import { getAppId, hasAppLink, isAppLink } from '../app-link.js';
import { Source } from '../source.js';

const NAMED_ENTITIES = Object.assign(Object.create(null), {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
});

const CHALLENGE_MARKERS = [
  'challenge-platform',
  'cf-challenge',
  'turnstile',
  'smartcaptcha',
  'showcaptcha',
  'g-recaptcha',
  'h-captcha',
];

const LINK_PLACEHOLDER_PREFIX = '\u0000LINK_';
const LINK_PLACEHOLDER_SUFFIX = '\u0000';
const RAW_URL_PATTERN = /^https?:\/\//i;
const COMMENT_HEADER_LOOKBACK_CHARS = 3000;
const MAX_RESOLVED_LINKS_CACHE = 2000;
const MAX_UNICODE_CODE_POINT = 0x10ffff;

const decodeHtmlEntities = (text) =>
  text
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (match, dec, hex, name) => {
      if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? match;
      const codePoint = dec ? Number(dec) : parseInt(hex, 16);
      if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > MAX_UNICODE_CODE_POINT) {
        return match;
      }
      return String.fromCodePoint(codePoint);
    })
    .replace(/\u00a0/g, ' ');

const stripTagsToText = (html) =>
  decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

const htmlToLines = (html) => {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|li|div)>/gi, '\n')
    .replace(/<(?:p|li|div)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  const decoded = decodeHtmlEntities(withBreaks);
  return decoded
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
};

const extractBalancedDiv = (html, openTagStart) => {
  const openTagEnd = html.indexOf('>', openTagStart);
  if (openTagEnd === -1) return null;

  const divTagPattern = /<(\/?)div\b[^>]*>/gi;
  divTagPattern.lastIndex = openTagStart;

  let depth = 0;
  let match;
  while ((match = divTagPattern.exec(html)) !== null) {
    const isClosing = match[1] === '/';
    depth += isClosing ? -1 : 1;
    if (depth === 0) {
      return {
        innerHtml: html.slice(openTagEnd + 1, match.index),
        endIndex: divTagPattern.lastIndex,
      };
    }
  }

  return null;
};

export const extractCommentListHtml = (pageHtml) => {
  const match = /<div\b[^>]*\bid\s*=\s*"comment-list"[^>]*>/i.exec(pageHtml);
  if (!match) return null;

  const extracted = extractBalancedDiv(pageHtml, match.index);
  return extracted ? extracted.innerHtml : null;
};

const isChallengePage = (html) => {
  const lowercase = html.toLowerCase();
  for (const marker of CHALLENGE_MARKERS) {
    if (lowercase.includes(marker)) return true;
  }
  return false;
};

const parsePepperDate = (headerHtml) => {
  const timestampPattern = /title="(\d{1,2}\s+[A-Za-z]+\s+\d{4},\s+\d{2}:\d{2}(?::\d{2})?)"/g;
  let rawDate = null;
  let match;
  while ((match = timestampPattern.exec(headerHtml)) !== null) {
    rawDate = match[1];
  }
  if (!rawDate) return null;

  const parsed = new Date(`${rawDate} GMT+0300`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const parseCommentAuthor = (headerHtml, commentId) => {
  const authorPattern = new RegExp(`id\\s*=\\s*"${commentId}_link"[^>]*>([\\s\\S]*?)<\\/div>`, 'i');
  const match = authorPattern.exec(headerHtml);
  if (!match) return '';
  return stripTagsToText(match[1]);
};

const parseCommentsFromListHtml = (commentListHtml) => {
  const commentStartPattern = /<div\b[^>]*\bid\s*=\s*"parent_comment_(\d+)"[^>]*>/gi;
  const comments = [];
  let previousEndIndex = 0;
  let match;

  while ((match = commentStartPattern.exec(commentListHtml)) !== null) {
    const id = Number(match[1]);
    const extracted = extractBalancedDiv(commentListHtml, match.index);
    if (!extracted) continue;

    const headerStart = Math.max(previousEndIndex, match.index - COMMENT_HEADER_LOOKBACK_CHARS);
    const headerHtml = commentListHtml.slice(headerStart, match.index);
    const author = parseCommentAuthor(headerHtml, id);
    const publishedAt = parsePepperDate(headerHtml);

    comments.push({
      id,
      author,
      publishedAt,
      html: extracted.innerHtml,
    });

    previousEndIndex = extracted.endIndex;
    commentStartPattern.lastIndex = extracted.endIndex;
  }

  return comments;
};

export const parseComments = (pageHtml) => {
  const commentListHtml = extractCommentListHtml(pageHtml);
  if (commentListHtml === null) return [];
  return parseCommentsFromListHtml(commentListHtml);
};

const extractAnchors = (contentHtml, baseUrl) => {
  const anchorPattern = /<a\b[^>]*\bhref\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const anchors = [];
  let match;

  while ((match = anchorPattern.exec(contentHtml)) !== null) {
    const rawHref = decodeHtmlEntities(match[1]).trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;

    let href;
    try {
      href = new URL(rawHref, baseUrl).href;
    } catch {
      continue;
    }

    anchors.push({
      start: match.index,
      end: anchorPattern.lastIndex,
      href,
      innerHtml: match[2],
      anchorText: stripTagsToText(match[2]),
    });
  }

  return anchors;
};

const isPepperHost = (urlString) => {
  try {
    const { hostname } = new URL(urlString);
    return hostname === 'pepper.ru' || hostname.endsWith('.pepper.ru');
  } catch {
    return false;
  }
};

const isPepperVisitUrl = (urlString) => {
  try {
    const url = new URL(urlString);
    return isPepperHost(url.href) && url.pathname.startsWith('/visit/');
  } catch {
    return false;
  }
};

export const unwrapRedirectUrl = (location, baseUrl) => {
  try {
    const redirectUrl = new URL(location, baseUrl);
    const wrappedUrl = redirectUrl.searchParams.get('url');
    if (wrappedUrl && RAW_URL_PATTERN.test(wrappedUrl)) {
      return new URL(wrappedUrl).href;
    }
    return redirectUrl.href;
  } catch {
    return null;
  }
};

const shouldSkipVisitResolution = (anchorText) => RAW_URL_PATTERN.test(anchorText) && !hasAppLink(anchorText);

const joinCleanParts = (parts) =>
  parts
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');

const getSameLineContext = (tokenizedText, tokenIndex) => {
  const token = `${LINK_PLACEHOLDER_PREFIX}${tokenIndex}${LINK_PLACEHOLDER_SUFFIX}`;
  const index = tokenizedText.indexOf(token);
  if (index === -1) return { before: '', after: '' };

  const lineStart = tokenizedText.lastIndexOf('\n', index);
  const lineEnd = tokenizedText.indexOf('\n', index + token.length);
  const line = tokenizedText.slice(lineStart + 1, lineEnd === -1 ? tokenizedText.length : lineEnd);
  const rawBefore = tokenizedText.slice(lineStart + 1, index);
  const rawAfter = tokenizedText.slice(index + token.length, lineEnd === -1 ? tokenizedText.length : lineEnd);

  const prevPlaceholderEnd = rawBefore.lastIndexOf(LINK_PLACEHOLDER_SUFFIX);
  const hasPrevLinkOnLine = prevPlaceholderEnd !== -1;
  let before = (hasPrevLinkOnLine ? rawBefore.slice(prevPlaceholderEnd + 1) : rawBefore).trim();

  const nextPlaceholderStart = rawAfter.indexOf(LINK_PLACEHOLDER_PREFIX);
  const hasNextLinkOnLine = nextPlaceholderStart !== -1;
  let after = (hasNextLinkOnLine ? rawAfter.slice(0, nextPlaceholderStart) : rawAfter).trim();

  if (hasPrevLinkOnLine || hasNextLinkOnLine) {
    const trimmedLine = line.trim();
    const lineSide =
      trimmedLine.startsWith(LINK_PLACEHOLDER_PREFIX) && !trimmedLine.endsWith(LINK_PLACEHOLDER_SUFFIX)
        ? 'after'
        : 'before';
    if (hasNextLinkOnLine && lineSide === 'before') after = '';
    if (hasPrevLinkOnLine && lineSide === 'after') before = '';
  }

  return { before, after };
};

const stripSameLineSuffix = (segment, consumedPrefix) => {
  if (!consumedPrefix || !segment.startsWith(consumedPrefix)) return segment;
  return segment.slice(consumedPrefix.length).trim();
};

const stripSameLinePrefix = (segment, consumedSuffix) => {
  if (!consumedSuffix || !segment.endsWith(consumedSuffix)) return segment;
  return segment.slice(0, segment.length - consumedSuffix.length).trim();
};

const pairLinksWithContext = (contentHtml, allAnchors, resolutions) => {
  const candidates = [];
  let tokenizedHtml = '';
  let cursor = 0;

  for (const anchor of allAnchors) {
    tokenizedHtml += contentHtml.slice(cursor, anchor.start);
    const resolution = resolutions.get(anchor);

    if (resolution && resolution.status !== 'skip') {
      const linkIndex = candidates.length;
      candidates.push({
        link: resolution.link,
        anchorText: anchor.anchorText,
      });
      tokenizedHtml += `${LINK_PLACEHOLDER_PREFIX}${linkIndex}${LINK_PLACEHOLDER_SUFFIX}`;
    } else if (!RAW_URL_PATTERN.test(anchor.anchorText)) {
      tokenizedHtml += anchor.innerHtml;
    }

    cursor = anchor.end;
  }

  tokenizedHtml += contentHtml.slice(cursor);
  if (candidates.length === 0) return [];

  const tokenizedText = htmlToLines(tokenizedHtml);
  const segments = tokenizedText.split(/\u0000LINK_\d+\u0000/).map((segment) => segment.replace(/\s+/g, ' ').trim());

  if (candidates.length === 1) {
    const entry = candidates[0];
    if (!entry.link) return [];
    const anchorLabel = RAW_URL_PATTERN.test(entry.anchorText) ? '' : entry.anchorText;
    const text = joinCleanParts([segments[0] ?? '', anchorLabel, segments[1] ?? '']);
    return [{ link: entry.link, text }];
  }

  const defaultSide = !segments[0] && Boolean(segments[candidates.length]) ? 'after' : 'before';
  const sameLines = candidates.map((_, index) => getSameLineContext(tokenizedText, index));

  const results = [];
  for (let i = 0; i < candidates.length; i++) {
    const entry = candidates[i];
    if (!entry.link) continue;

    const anchorLabel = RAW_URL_PATTERN.test(entry.anchorText) ? '' : entry.anchorText;
    const sameLine = sameLines[i];

    if (sameLine.before || sameLine.after) {
      results.push({
        link: entry.link,
        text: joinCleanParts([sameLine.before, anchorLabel, sameLine.after]),
      });
      continue;
    }

    const prevAfter = i > 0 ? sameLines[i - 1].after : '';
    const nextBefore = i + 1 < candidates.length ? sameLines[i + 1].before : '';
    const before = stripSameLineSuffix(segments[i] ?? '', prevAfter);
    const after = stripSameLinePrefix(segments[i + 1] ?? '', nextBefore);

    let side;
    if (Boolean(before) !== Boolean(after)) {
      side = after ? 'after' : 'before';
    } else {
      side = defaultSide;
    }

    const adjacentText = side === 'after' ? after : before;
    const text =
      side === 'after' ? joinCleanParts([anchorLabel, adjacentText]) : joinCleanParts([adjacentText, anchorLabel]);
    results.push({ link: entry.link, text });
  }

  return results;
};

const comparePostsChronologically = (a, b) => {
  if (a.commentId !== b.commentId) return a.commentId - b.commentId;
  return a.linkIndex - b.linkIndex;
};

export class PepperSource extends Source {
  constructor(url, { fetch = defaultFetch } = {}) {
    super(url);
    this.fetch = fetch;
    this.resolvedLinks = new Map();
    this.seededMaxCommentId = null;
  }

  buildCommentsUrl() {
    const pageUrl = new URL(this.url);
    pageUrl.searchParams.set('sort_by', 'desc');
    return pageUrl.href;
  }

  cacheResolvedLink(visitUrl, resolved) {
    if (this.resolvedLinks.size >= MAX_RESOLVED_LINKS_CACHE) {
      const oldestKey = this.resolvedLinks.keys().next().value;
      this.resolvedLinks.delete(oldestKey);
    }
    this.resolvedLinks.set(visitUrl, resolved);
  }

  async resolveVisitUrl(visitUrl) {
    if (this.resolvedLinks.has(visitUrl)) {
      return this.resolvedLinks.get(visitUrl);
    }

    try {
      let response = await this.fetch(visitUrl, { method: 'HEAD', redirect: 'manual' });
      if (response.status === 405) {
        await response.body?.cancel?.().catch(() => {});
        response = await this.fetch(visitUrl, { method: 'GET', redirect: 'manual' });
      }

      const location = response.headers.get('location');
      await response.body?.cancel?.().catch(() => {});

      if (!location) return null;

      let directLocation;
      try {
        directLocation = new URL(location, visitUrl).href;
      } catch {
        return null;
      }
      if (isPepperHost(directLocation)) return null;

      const resolved = unwrapRedirectUrl(directLocation, visitUrl);
      if (!resolved || isPepperHost(resolved)) return null;

      this.cacheResolvedLink(visitUrl, resolved);
      return resolved;
    } catch (error) {
      console.error(`Failed to resolve Pepper visit URL ${visitUrl}:`, error);
      return null;
    }
  }

  async resolveAnchorLink(anchor) {
    if (isAppLink(anchor.href)) {
      return { status: 'resolved', link: anchor.href };
    }
    if (!isPepperVisitUrl(anchor.href) || shouldSkipVisitResolution(anchor.anchorText)) {
      return { status: 'skip', link: null };
    }

    const resolved = await this.resolveVisitUrl(anchor.href);
    if (!resolved) {
      return { status: 'unresolved', link: null };
    }
    if (!isAppLink(resolved)) {
      return { status: 'skip', link: null };
    }
    return { status: 'resolved', link: resolved };
  }

  async fetchPageComments(pageUrl) {
    let response;
    let html;
    try {
      response = await this.fetch(pageUrl);
      html = await response.text();
    } catch (error) {
      throw new Error(`Failed to fetch Pepper page ${pageUrl}: ${error.message}`, { cause: error });
    }

    if (!response.ok) {
      throw new Error(`Pepper request failed with HTTP ${response.status} for ${pageUrl}`);
    }

    const commentListHtml = extractCommentListHtml(html);
    if (commentListHtml === null) {
      if (isChallengePage(html)) {
        throw new Error(`Captcha detected on Pepper page ${pageUrl}`);
      }
      throw new Error(`Comments container not found on Pepper page ${pageUrl}`);
    }

    return parseCommentsFromListHtml(commentListHtml);
  }

  async fetchPosts() {
    const pageUrl = this.buildCommentsUrl();
    const comments = await this.fetchPageComments(pageUrl);
    const rawPosts = [];
    let maxCommentId = 0;

    for (const comment of comments) {
      if (comment.id > maxCommentId) {
        maxCommentId = comment.id;
      }
      if (this.seededMaxCommentId !== null && comment.id <= this.seededMaxCommentId) {
        continue;
      }

      const anchors = extractAnchors(comment.html, this.url);
      if (anchors.length === 0) continue;

      const resolutions = new Map();
      let hasResolvedApp = false;
      for (const anchor of anchors) {
        const resolution = await this.resolveAnchorLink(anchor);
        resolutions.set(anchor, resolution);
        if (resolution.status === 'resolved') {
          hasResolvedApp = true;
        }
      }

      if (!hasResolvedApp) continue;

      const pairedEntries = pairLinksWithContext(comment.html, anchors, resolutions);

      for (let linkIndex = 0; linkIndex < pairedEntries.length; linkIndex++) {
        const entry = pairedEntries[linkIndex];
        rawPosts.push({
          commentId: comment.id,
          linkIndex,
          author: comment.author,
          description: entry.text,
          link: entry.link,
          publishedAt: comment.publishedAt,
        });
      }
    }

    if (this.seededMaxCommentId === null) {
      this.seededMaxCommentId = maxCommentId;
    }

    rawPosts.sort(comparePostsChronologically);

    const posts = [];
    const seenIds = new Set();

    for (const rawPost of rawPosts) {
      const post = {
        author: rawPost.author,
        description: rawPost.description,
        link: rawPost.link,
        publishedAt: rawPost.publishedAt,
      };
      const index = posts.length;
      const transformed = this.adapter(post, index, posts);
      if (!transformed || !transformed.link) continue;

      const dedupeKey = getAppId(transformed.link) ?? transformed.link;
      if (seenIds.has(dedupeKey)) continue;
      seenIds.add(dedupeKey);
      posts.push(transformed);
    }

    return posts;
  }
}
