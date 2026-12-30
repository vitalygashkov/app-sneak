import { expect, it } from 'vitest';
import { adaptAppPost } from '../src/app-post.ts';
import { extractAppEntries } from '../src/link-context.ts';
import { _4pdaSource } from '../src/sources/4pda.ts';

it('emits every app of a 4PDA post with its own name', async () => {
  const anchor = (href: string) => `<a title="Ссылка" rel="nofollow" href="${href}" target="_blank">${href}</a>`;
  const vtb = 'https://apps.apple.com/ru/app/id6825755059';
  const alfa = 'https://apps.apple.com/ru/app/id6828524389';
  const rss = `<?xml version="1.0"?><rss><channel><item>
    <title>author</title>
    <link>https://4pda.to/forum/index.php?act=findpost&amp;pid=1</link>
    <description><![CDATA[
${anchor(vtb)} - ВТБ инвестиции<br /><br />${anchor(alfa)} - Альфа Банк Беларусь
]]></description>
    <pubDate>Mon, 28 Dec 2026 08:31:17 +0000</pubDate>
  </item></channel></rss>`;
  const source = new _4pdaSource('https://4pda.example/rss', { fetch: async () => new Response(rss) });

  const posts = await source.with(adaptAppPost).fetchPosts();

  expect(posts.map(({ title, link }) => ({ title, link }))).toEqual([
    { title: 'ВТБ Инвестиции', link: 'https://apps.apple.com/app/id6825755059' },
    { title: 'Альфа-Банк Беларусь', link: 'https://apps.apple.com/app/id6828524389' },
  ]);
});

it('shares an app heading with the links below it that have no name of their own', () => {
  const link = (id: number) => `<a href="https://apps.apple.com/app/id${id}">https://apps.apple.com/app/id${id}</a>`;
  const html = `ВТБ Инвестиции<br />${link(1)} (Россия)<br />${link(2)} (Казахстан)<br />Альфа-Банк<br />${link(3)}<br />${link(4)}<br />Сбер<br />${link(5)}<br />${link(6)} - Озон<br />Новый Банк<br />${link(7)} (Россия)`;

  expect(extractAppEntries(html).map((entry) => entry.text)).toEqual([
    'ВТБ Инвестиции (Россия)',
    'ВТБ Инвестиции (Казахстан)',
    'Альфа-Банк',
    'Альфа-Банк',
    'Сбер',
    '- Озон',
    'Новый Банк (Россия)',
  ]);
});
