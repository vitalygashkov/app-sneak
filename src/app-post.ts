import { isAppLink, toShortLink } from './app-link.ts';
import { parseAppName } from './app-name.ts';
import type { AppPost } from './source.ts';
import { escapeHtml } from './util.ts';

const MAX_TELEGRAM_MESSAGE_LENGTH = 4096;

const truncateText = (text: string, maxLength: number) => {
  if (maxLength <= 0) return '';
  if (text.length <= maxLength) return text;
  if (maxLength === 1) return '…';
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
};

const formatFallbackDescription = (text: string, link: string) => {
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

/**
 * Turns a post holding one app link and its text into a channel update.
 * `post.title` is an optional fallback for sources dedicated to a single app.
 */
export const adaptAppPost = (post: AppPost): AppPost | null => {
  if (!isAppLink(post.link)) return null;

  const title = parseAppName(post.description) ?? post.title ?? '';
  const link = toShortLink(post.link);
  if (!title) {
    console.log(`Unrecognized app name: ${post.description} (${link})`);
  }

  const description = formatFallbackDescription(post.description, link);

  return {
    ...post,
    link,
    title,
    description,
  };
};
