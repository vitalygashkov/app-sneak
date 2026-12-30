import { expect, it } from 'vitest';
import { fetchPostedAppIds } from '../src/channel.ts';

const message = (id: number, link: string) => `<div data-post="Chan/${id}"><a href="${link}">app</a></div>`;
const pages: Record<string, string> = {
  'https://t.me/s/Chan': `<a href="/s/Chan?before=20" data-before="20"></a>${message(20, 'https://apps.apple.com/ru/app/x/id111?l=ru&amp;mt=8')}`,
  'https://t.me/s/Chan?before=20': message(1, 'https://testflight.apple.com/join/AbC'),
};

it('collects app IDs from every page of the channel', async () => {
  const ids = await fetchPostedAppIds('Chan', { fetch: async (url) => new Response(pages[url]) });
  expect([...ids]).toEqual(['111', 'AbC']);
});

it('throws instead of returning an incomplete list', async () => {
  const brokenHistory = async (url: string) => new Response(pages[url], { status: url.includes('before') ? 500 : 200 });
  await expect(fetchPostedAppIds('Chan', { fetch: brokenHistory })).rejects.toThrow(/HTTP 500/);

  const noMessages = async () => new Response('<html></html>');
  await expect(fetchPostedAppIds('Chan', { fetch: noMessages })).rejects.toThrow(/No messages/);
});
