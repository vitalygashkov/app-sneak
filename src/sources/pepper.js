import { fetch as defaultFetch } from '../http.js';
import { getAppId, hasAppLink, isAppLink } from '../app-link.js';
import { RAW_URL_PATTERN, extractAnchors, pairLinksWithContext, stripTagsToText } from '../link-context.js';
import { Source } from '../source.js';

const CHALLENGE_MARKERS = [
  'challenge-platform',
  'cf-challenge',
  'turnstile',
  'smartcaptcha',
  'showcaptcha',
  'g-recaptcha',
  'h-captcha',
];

const COMMENT_HEADER_LOOKBACK_CHARS = 3000;
const MAX_RESOLVED_LINKS_CACHE = 2000;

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
