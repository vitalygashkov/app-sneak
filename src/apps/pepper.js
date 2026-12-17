import { PepperSource } from '../sources/pepper.js';
import { getAppId, isAppLink } from '../app-link.js';
import { parseAppName } from '../app-name.js';
import { escapeHtml } from '../util.js';

export const PEPPER_DISCUSSION_URL =
  'https://www.pepper.ru/discussions/spisok-vsex-klonov-prilozenii-dostupnyx-v-app-store-357097';

const MAX_TELEGRAM_MESSAGE_LENGTH = 4096;

const truncateText = (text, maxLength) => {
  if (maxLength <= 0) return '';
  if (text.length <= maxLength) return text;
  if (maxLength === 1) return '…';
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
};

const TITLE_HTML_OVERHEAD = '<b></b>\n'.length;

const compactLink = (link, maxLength) => {
  if (maxLength <= 0) return null;
  if (escapeHtml(link).length <= maxLength) return link;
  try {
    const url = new URL(link);
    url.search = '';
    url.hash = '';
    if (escapeHtml(url.href).length <= maxLength) return url.href;
    const appId = getAppId(url.href);
    if (url.hostname === 'apps.apple.com' && appId) {
      const canonical = `https://apps.apple.com/app/id${appId}`;
      if (escapeHtml(canonical).length <= maxLength) return canonical;
    }
  } catch {
    // Reject uncompactable link
  }
  return null;
};

const formatFallbackDescription = (text, link) => {
  const safeLink = escapeHtml(link);
  if (!text) return safeLink;

  const maxTextLength = MAX_TELEGRAM_MESSAGE_LENGTH - safeLink.length - 1;
  let truncated = truncateText(text, maxTextLength);
  let safeText = escapeHtml(truncated);

  while (safeText.length > maxTextLength && truncated.length > 0) {
    const excess = safeText.length - maxTextLength;
    const shrinkBy = Math.max(1, Math.ceil(excess / 5));
    truncated = truncateText(text, Math.max(0, truncated.length - shrinkBy));
    safeText = escapeHtml(truncated);
  }

  return safeText ? `${safeText}\n${safeLink}` : safeLink;
};

export const adaptPepperPost = (post) => {
  if (!isAppLink(post.link)) return null;

  const title = parseAppName(post.description) ?? '';
  const maxLinkLength = title
    ? MAX_TELEGRAM_MESSAGE_LENGTH - escapeHtml(title).length - TITLE_HTML_OVERHEAD
    : MAX_TELEGRAM_MESSAGE_LENGTH;
  const link = compactLink(post.link, maxLinkLength);
  if (!link) return null;
  if (!title) {
    console.log(`[pepper] Unrecognized app name: ${post.description} (${link})`);
  }

  const description = formatFallbackDescription(post.description, link);

  return {
    ...post,
    link,
    title,
    description,
  };
};

export const sanctionedPepper = new PepperSource(PEPPER_DISCUSSION_URL).with(adaptPepperPost);
