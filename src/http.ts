import { Impit } from 'impit';

/** The part of `fetch` the scrapers use, so tests can replace it with a stub. */
export type Fetch = (url: string, init?: { method?: 'GET' | 'HEAD'; redirect?: 'manual' }) => Promise<{
  ok: boolean;
  status: number;
  headers: Headers;
  body?: ReadableStream | null;
  text(): Promise<string>;
}>;

export const impit = new Impit({
  browser: 'chrome',
  ignoreTlsErrors: true,
});

export const fetch: Fetch = impit.fetch.bind(impit);
