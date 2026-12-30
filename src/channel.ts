import { fetch as defaultFetch, type Fetch } from './http.ts';
import { getAppId } from './app-link.ts';

/**
 * Reads IDs of all apps ever posted in a public Telegram channel from its web preview (bots can't read channel history).
 * Throws if any page can't be read: an incomplete list would lead to duplicate posts.
 */
export const fetchPostedAppIds = async (username: string, { fetch = defaultFetch }: { fetch?: Fetch } = {}) => {
  const channelUrl = `https://t.me/s/${username}`;
  const ids = new Set<string>();
  let before = Infinity;

  while (true) {
    const url = before === Infinity ? channelUrl : `${channelUrl}?before=${before}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Channel request failed with HTTP ${response.status} for ${url}`);
    const html = await response.text();
    if (!html.includes('data-post="')) throw new Error(`No messages found on ${url}`);

    for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
      const id = getAppId(href);
      if (id) ids.add(id);
    }

    const next = Number(/data-before="(\d+)"/.exec(html)?.[1]);
    if (!next || next >= before) return ids;
    before = next;
  }
};
