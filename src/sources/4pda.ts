import { DOMParser } from '@xmldom/xmldom';
import { fetch as defaultFetch, type Fetch } from '../http.ts';
import { extractAppEntries } from '../link-context.ts';
import { Source, type AppPost } from '../source.ts';

const tryParseXml = (xmlString: string) => {
  try {
    const parser = new DOMParser();
    return parser.parseFromString(xmlString, 'text/xml');
  } catch (error) {
    console.log(xmlString);
    console.error(error);
    return null;
  }
};

const parseDate = (text: string | null | undefined) => {
  const date = new Date(text ?? '');
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Emits one post per app link: a forum post listing several apps becomes several feed posts. */
export class _4pdaSource extends Source {
  fetch: Fetch;

  constructor(rss: string, { fetch = defaultFetch }: { fetch?: Fetch } = {}) {
    super(rss);
    this.fetch = fetch;
  }

  async fetchPosts() {
    const response = await this.fetch(this.url);
    const xmlString = await response.text();
    if (xmlString.includes('challenge-platform')) {
      console.error('Captcha detected');
    }
    const xml = tryParseXml(xmlString);
    if (!xml) return [];
    const items = xml.getElementsByTagName('item');
    const posts: AppPost[] = [];
    for (const item of items) {
      const title = item.getElementsByTagName('title')[0]?.textContent ?? '';
      const description = item.getElementsByTagName('description')[0]?.textContent;
      const pubDate = item.getElementsByTagName('pubDate')[0]?.textContent;
      const link = item.getElementsByTagName('link')[0]?.textContent ?? undefined;
      const publishedAt = parseDate(pubDate);
      for (const entry of extractAppEntries(description ?? '', link)) {
        const post: AppPost = { author: title, description: entry.text, link: entry.link, publishedAt };
        const transformed = this.adapter(post);
        if (!transformed) continue;
        const exists = posts.find((p) => p.link === transformed.link);
        if (exists) continue;
        posts.push(transformed);
      }
    }
    return posts;
  }
}
