import { isAppLink } from './app-link.ts';

const NAMED_ENTITIES: Partial<Record<string, string>> = Object.assign(Object.create(null), {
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

export interface Anchor {
  start: number;
  end: number;
  href: string;
  innerHtml: string;
  anchorText: string;
}

/** `unresolved` is an app link that could not be followed: it's left out, but still separates the texts around it. */
export type LinkResolution = { status: 'resolved'; link: string } | { status: 'unresolved' | 'skip'; link: null };

const LINK_PLACEHOLDER_PREFIX = '\u0000LINK_';
const LINK_PLACEHOLDER_SUFFIX = '\u0000';
export const RAW_URL_PATTERN = /^https?:\/\//i;
const MAX_UNICODE_CODE_POINT = 0x10ffff;

const decodeHtmlEntities = (text: string) =>
  text
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (match: string, dec: string | undefined, hex: string, name: string | undefined) => {
      if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? match;
      const codePoint = dec ? Number(dec) : parseInt(hex, 16);
      if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > MAX_UNICODE_CODE_POINT) {
        return match;
      }
      return String.fromCodePoint(codePoint);
    })
    .replace(/\u00a0/g, ' ');

export const stripTagsToText = (html: string) =>
  decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

const htmlToLines = (html: string) => {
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

export const extractAnchors = (contentHtml: string, baseUrl?: string) => {
  const anchorPattern = /<a\b[^>]*\bhref\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const anchors: Anchor[] = [];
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

const joinCleanParts = (parts: string[]) =>
  parts
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');

const getSameLineContext = (tokenizedText: string, tokenIndex: number) => {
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

const stripSameLineSuffix = (segment: string, consumedPrefix: string) => {
  if (!consumedPrefix || !segment.startsWith(consumedPrefix)) return segment;
  return segment.slice(consumedPrefix.length).trim();
};

const stripSameLinePrefix = (segment: string, consumedSuffix: string) => {
  if (!consumedSuffix || !segment.endsWith(consumedSuffix)) return segment;
  return segment.slice(0, segment.length - consumedSuffix.length).trim();
};

const isNote = (text: string) => /^\([^()]*\)$/.test(text);

/**
 * Pairs every app link in a post with the text that describes it, so posts listing several apps keep their names apart.
 */
export const pairLinksWithContext = (
  contentHtml: string,
  allAnchors: Anchor[],
  resolutions: Map<Anchor, LinkResolution>,
) => {
  const candidates: { link: string | null; anchorText: string }[] = [];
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

  const results: { link: string; text: string }[] = [];
  // Last text on its own line, shared by the links below it that have no text or only a note like "(Россия)"
  let heading = '';
  for (let i = 0; i < candidates.length; i++) {
    const entry = candidates[i];
    const prevAfter = i > 0 ? sameLines[i - 1].after : '';
    const before = stripSameLineSuffix(segments[i] ?? '', prevAfter);
    const above = stripSameLinePrefix(before, sameLines[i].before);
    if (above) heading = above;
    if (!entry.link) continue;

    const anchorLabel = RAW_URL_PATTERN.test(entry.anchorText) ? '' : entry.anchorText;
    const sameLine = sameLines[i];

    if (sameLine.before || sameLine.after) {
      const text = joinCleanParts([sameLine.before, anchorLabel, sameLine.after]);
      results.push({ link: entry.link, text: isNote(text) ? joinCleanParts([heading, text]) : text });
      continue;
    }

    const nextBefore = i + 1 < candidates.length ? sameLines[i + 1].before : '';
    const after = stripSameLinePrefix(segments[i + 1] ?? '', nextBefore);

    // With names above links, text below this link already belongs to the next one
    const afterIsNextHeading = defaultSide === 'before' && Boolean(heading) && i + 1 < candidates.length;

    let side;
    if (!before && afterIsNextHeading) {
      side = 'before';
    } else if (Boolean(before) !== Boolean(after)) {
      side = after ? 'after' : 'before';
    } else {
      side = defaultSide;
    }

    const adjacentText = (side === 'after' ? after : before) || (anchorLabel ? '' : heading);
    const text =
      side === 'after' ? joinCleanParts([anchorLabel, adjacentText]) : joinCleanParts([adjacentText, anchorLabel]);
    results.push({ link: entry.link, text });
  }

  return results;
};

/** Extracts `{ link, text }` entries from post HTML that links to the App Store or TestFlight directly. */
export const extractAppEntries = (contentHtml: string, baseUrl?: string) => {
  const anchors = extractAnchors(contentHtml, baseUrl);
  const resolutions = new Map<Anchor, LinkResolution>(
    anchors.map((anchor) => [
      anchor,
      isAppLink(anchor.href) ? { status: 'resolved', link: anchor.href } : { status: 'skip', link: null },
    ]),
  );
  return pairLinksWithContext(contentHtml, anchors, resolutions);
};
