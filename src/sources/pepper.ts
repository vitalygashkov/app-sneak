import { fetch as defaultFetch, type Fetch } from '../http.ts';
import { hasAppLink, isAppLink } from '../app-link.ts';
import {
  RAW_URL_PATTERN,
  extractAnchors,
  pairLinksWithContext,
  stripTagsToText,
  type Anchor,
  type LinkResolution,
} from '../link-context.ts';
import { Source, type AppPost } from '../source.ts';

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

interface PepperComment {
  id: number;
  author: string;
  publishedAt: Date | null;
  html: string;
}

const extractBalancedDiv = (html: string, openTagStart: number) => {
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

export const extractCommentListHtml = (pageHtml: string) => {
  const match = /<div\b[^>]*\bid\s*=\s*"comment-list"[^>]*>/i.exec(pageHtml);
  if (!match) return null;

  const extracted = extractBalancedDiv(pageHtml, match.index);
  return extracted ? extracted.innerHtml : null;
};

const isChallengePage = (html: string) => {
  const lowercase = html.toLowerCase();
  for (const marker of CHALLENGE_MARKERS) {
    if (lowercase.includes(marker)) return true;
  }
  return false;
};

const parsePepperDate = (headerHtml: string) => {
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

const parseCommentAuthor = (headerHtml: string, commentId: number) => {
  const authorPattern = new RegExp(`id\\s*=\\s*"${commentId}_link"[^>]*>([\\s\\S]*?)<\\/div>`, 'i');
  const match = authorPattern.exec(headerHtml);
  if (!match) return '';
  return stripTagsToText(match[1]);
};

const parseCommentsFromListHtml = (commentListHtml: string) => {
  const commentStartPattern = /<div\b[^>]*\bid\s*=\s*"parent_comment_(\d+)"[^>]*>/gi;
  const comments: PepperComment[] = [];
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

export const parseComments = (pageHtml: string) => {
  const commentListHtml = extractCommentListHtml(pageHtml);
  if (commentListHtml === null) return [];
  return parseCommentsFromListHtml(commentListHtml);
};

const isPepperHost = (urlString: string) => {
  try {
    const { hostname } = new URL(urlString);
    return hostname === 'pepper.ru' || hostname.endsWith('.pepper.ru');
  } catch {
    return false;
  }
};

const isPepperVisitUrl = (urlString: string) => {
  try {
    const url = new URL(urlString);
    return isPepperHost(url.href) && url.pathname.startsWith('/visit/');
  } catch {
    return false;
  }
};

export const unwrapRedirectUrl = (location: string, baseUrl: string) => {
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

const shouldSkipVisitResolution = (anchorText: string) => RAW_URL_PATTERN.test(anchorText) && !hasAppLink(anchorText);

interface RawPost extends AppPost {
  commentId: number;
  linkIndex: number;
}

const comparePostsChronologically = (a: RawPost, b: RawPost) => {
  if (a.commentId !== b.commentId) return a.commentId - b.commentId;
  return a.linkIndex - b.linkIndex;
};

export class PepperSource extends Source {
  fetch: Fetch;
  resolvedLinks = new Map<string, string>();

  constructor(url: string, { fetch = defaultFetch }: { fetch?: Fetch } = {}) {
    super(url);
    this.fetch = fetch;
  }

  buildCommentsUrl() {
    const pageUrl = new URL(this.url);
    pageUrl.searchParams.set('sort_by', 'desc');
    return pageUrl.href;
  }

  cacheResolvedLink(visitUrl: string, resolved: string) {
    if (this.resolvedLinks.size >= MAX_RESOLVED_LINKS_CACHE) {
      const [oldestKey] = this.resolvedLinks.keys();
      this.resolvedLinks.delete(oldestKey);
    }
    this.resolvedLinks.set(visitUrl, resolved);
  }

  async resolveVisitUrl(visitUrl: string) {
    const cached = this.resolvedLinks.get(visitUrl);
    if (cached) return cached;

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

  async resolveAnchorLink(anchor: Anchor): Promise<LinkResolution> {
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

  async fetchPageComments(pageUrl: string) {
    let response;
    let html;
    try {
      response = await this.fetch(pageUrl);
      html = await response.text();
    } catch (error) {
      throw new Error(`Failed to fetch Pepper page ${pageUrl}: ${error instanceof Error ? error.message : error}`, { cause: error });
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
    const rawPosts: RawPost[] = [];

    for (const comment of comments) {
      const anchors = extractAnchors(comment.html, this.url);
      if (anchors.length === 0) continue;

      const resolutions = new Map<Anchor, LinkResolution>();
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

    rawPosts.sort(comparePostsChronologically);

    const posts: AppPost[] = [];

    for (const rawPost of rawPosts) {
      const post: AppPost = {
        author: rawPost.author,
        description: rawPost.description,
        link: rawPost.link,
        publishedAt: rawPost.publishedAt,
      };
      const transformed = this.adapter(post);
      if (!transformed || !transformed.link) continue;

      posts.push(transformed);
    }

    return posts;
  }
}
