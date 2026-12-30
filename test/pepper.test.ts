import { describe, expect, it, vi } from 'vitest';
import {
  PepperSource,
  extractCommentListHtml,
  parseComments,
  unwrapRedirectUrl,
} from '../src/sources/pepper.ts';
import { adaptAppPost } from '../src/app-post.ts';
import type { Fetch } from '../src/http.ts';

const DISCUSSION_URL =
  'https://www.pepper.ru/discussions/spisok-vsex-klonov-prilozenii-dostupnyx-v-app-store-357097';

const buildCommentHtml = ({
  id,
  author,
  timestamp,
  bodyHtml,
}: {
  id: number;
  author: string;
  timestamp: string;
  bodyHtml: string;
}) => `
  <div id="post_${id}">
    <div id="${id}_link">${author}</div>
    <div title="${timestamp.slice(0, -3)} cursor-pointer" title="${timestamp}">relative</div>
    <!-- comment content -->
    <div class="content-formatting" id = "parent_comment_${id}">
      ${bodyHtml}
    </div>
    <!-- comment content end -->
  </div>
`;

const buildPageHtml = (commentsHtml: string, topCommentHtml = '') => `
  <!DOCTYPE html>
  <html>
    <body>
      <div id="top-comments-content">${topCommentHtml}</div>
      <div id="comment-list">
        ${commentsHtml}
      </div>
      <div id="after-comments"><a href="https://www.pepper.ru/visit/discussion-comments-4/999/999">ignored</a></div>
    </body>
  </html>
`;

const makeResponse = ({
  status = 200,
  body = '',
  headers = {},
}: { status?: number; body?: string; headers?: Record<string, string> } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(headers),
  text: async () => body,
});

describe('PepperSource helpers', () => {
  it('extracts only #comment-list and ignores top comments and trailing blocks', () => {
    const html = buildPageHtml(
      buildCommentHtml({
        id: 21257112,
        author: 'nickdice',
        timestamp: '15 December 2026, 21:51:36',
        bodyHtml: '<p>Т бизнес</p>',
      }),
      buildCommentHtml({
        id: 19711422,
        author: 'top_user',
        timestamp: '01 January 2026, 10:00:00',
        bodyHtml: '<p>Top comment</p>',
      }),
    );

    const listHtml = extractCommentListHtml(html);
    expect(listHtml).toContain('parent_comment_21257112');
    expect(listHtml).not.toContain('parent_comment_19711422');
    expect(listHtml).not.toContain('after-comments');

    const comments = parseComments(html);
    expect(comments).toHaveLength(1);
    expect(comments[0].id).toBe(21257112);
    expect(comments[0].author).toBe('nickdice');
    expect(comments[0].publishedAt?.toISOString()).toBe('2026-12-15T18:51:36.000Z');
  });

  it('passes through direct redirect locations without a wrapper query param', () => {
    expect(
      unwrapRedirectUrl(
        'https://testflight.apple.com/join/IviU4Oqh',
        'https://www.pepper.ru/visit/discussion-comments-4/1/2',
      ),
    ).toBe('https://testflight.apple.com/join/IviU4Oqh');
  });
});

describe('PepperSource.fetchPosts', () => {
  it('resolves single-link, multi-link, mixed-direction, and list comments in chronological order', async () => {
    const pageHtml = buildPageHtml(
      [
        buildCommentHtml({
          id: 21257112,
          author: 'nickdice',
          timestamp: '15 December 2026, 21:51:36',
          bodyHtml:
            '<p>Т бизнес&nbsp;</p><p><a href="https://www.pepper.ru/visit/discussion-comments-4/21257112/1">https://apps.apple.com/app/...</a></p>',
        }),
        buildCommentHtml({
          id: 21247157,
          author: 'VADIMNEXT',
          timestamp: '14 December 2026, 11:20:06',
          bodyHtml:
            '<p>Новый красный банк - <a href="https://www.pepper.ru/visit/discussion-comments-4/21247157/2">А</a></p>',
        }),
        buildCommentHtml({
          id: 21200001,
          author: 'same_line_before',
          timestamp: '06 December 2026, 10:00:00',
          bodyHtml:
            '<p>ВТБ — <a href="https://apps.apple.com/ru/app/vtb-inline/id6800000014">https://apps.apple.com/ru/a...</a>, Сбер — <a href="https://apps.apple.com/ru/app/sber-inline/id6800000015">https://apps.apple.com/ru/a...</a></p>',
        }),
        buildCommentHtml({
          id: 21200002,
          author: 'same_line_after',
          timestamp: '06 December 2026, 11:00:00',
          bodyHtml:
            '<p>Нашёл клоны:</p><p><a href="https://apps.apple.com/ru/app/sber-after/id6800000016">https://apps.apple.com/ru/a...</a> Сбер, <a href="https://apps.apple.com/ru/app/vtb-after/id6800000017">https://apps.apple.com/ru/a...</a> ВТБ</p>',
        }),
        buildCommentHtml({
          id: 21200000,
          author: 'mixed_author',
          timestamp: '05 December 2026, 10:00:00',
          bodyHtml: `
            <p>Сбер <a href="https://www.pepper.ru/visit/discussion-comments-4/21200000/12">https://apps.apple.com/ru/a...</a></p>
            <p><a href="https://www.pepper.ru/visit/discussion-comments-4/21200000/13">https://apps.apple.com/ru/a...</a> ВТБ</p>
          `,
        }),
        buildCommentHtml({
          id: 21161016,
          author: 'Loolu',
          timestamp: '01 December 2026, 11:14:20',
          bodyHtml: `
            <p><a href="https://www.pepper.ru/visit/discussion-comments-4/21161016/3">https://apps.apple.com/ru/a...</a><br>Питер тройка</p>
            <p><a href="https://www.pepper.ru/visit/discussion-comments-4/21161016/4">https://apps.apple.com/ru/a...</a></p>
            <p>ВК все регионы</p>
          `,
        }),
        buildCommentHtml({
          id: 20771587,
          author: 'kapitan_kbr',
          timestamp: '25 September 2026, 16:05:56',
          bodyHtml: `
            <p>Т-Банк (Spotluma)</p>
            <p><a href="https://www.pepper.ru/visit/discussion-comments-4/20771587/5">https://apps.apple.com/ru/a...</a></p>
            <p><br></p>
            <p>Yota (Atoy)</p>
            <p><a href="https://www.pepper.ru/visit/discussion-comments-4/20771587/6">https://apps.apple.com/ru/a...</a></p>
          `,
        }),
        buildCommentHtml({
          id: 20497552,
          author: 'list_author',
          timestamp: '10 August 2026, 12:00:00',
          bodyHtml: `
            <ul>
              <li><strong><a href="https://www.pepper.ru/visit/discussion-comments-4/20497552/7">Черника Онлайн</a></strong> — СургутНефтеГазБанк</li>
              <li><strong><a href="https://www.pepper.ru/visit/discussion-comments-4/20497552/8">GetQuot</a></strong> — ВТБ Инвестиции</li>
            </ul>
          `,
        }),
        buildCommentHtml({
          id: 20277272,
          author: 'proof_author',
          timestamp: '01 August 2026, 09:00:00',
          bodyHtml: `
            <p>СберБизнесс <a href="https://www.pepper.ru/visit/discussion-comments-4/20277272/9">https://apps.apple.com/ru/app/...</a></p>
            <p><a href="https://www.pepper.ru/visit/discussion-comments-4/20277272/10">https://www.sberbank.ru/help/business</a></p>
          `,
        }),
        buildCommentHtml({
          id: 20100000,
          author: 'testflight_client',
          timestamp: '01 July 2026, 09:00:00',
          bodyHtml:
            '<p><a href="https://www.pepper.ru/visit/discussion-comments-4/20100000/11">https://apps.apple.com/kz/a...</a><br>РЖД</p>',
        }),
      ].join('\n'),
    );

    const redirects = new Map([
      ['https://www.pepper.ru/visit/discussion-comments-4/21257112/1', 'https://apps.apple.com/app/id6838293256'],
      ['https://www.pepper.ru/visit/discussion-comments-4/21247157/2', 'https://apps.apple.com/ru/app/life/id6755696667'],
      ['https://www.pepper.ru/visit/discussion-comments-4/21200000/12', 'https://apps.apple.com/ru/app/sber/id6800000012'],
      ['https://www.pepper.ru/visit/discussion-comments-4/21200000/13', 'https://apps.apple.com/ru/app/vtb/id6800000013'],
      ['https://www.pepper.ru/visit/discussion-comments-4/21161016/3', 'https://apps.apple.com/ru/app/strelka/id6804635291'],
      ['https://www.pepper.ru/visit/discussion-comments-4/21161016/4', 'https://apps.apple.com/ru/app/vk/id6812868768'],
      ['https://www.pepper.ru/visit/discussion-comments-4/20771587/5', 'https://apps.apple.com/ru/app/spotluma/id6755181069'],
      ['https://www.pepper.ru/visit/discussion-comments-4/20771587/6', 'https://apps.apple.com/ru/app/atoy/id6450411829'],
      ['https://www.pepper.ru/visit/discussion-comments-4/20497552/7', 'https://apps.apple.com/ru/app/chernika/id6700000001'],
      ['https://www.pepper.ru/visit/discussion-comments-4/20497552/8', 'https://apps.apple.com/ru/app/getquot/id6700000002'],
      ['https://www.pepper.ru/visit/discussion-comments-4/20277272/9', 'https://apps.apple.com/ru/app/ai-dente/id6762000017'],
      ['https://www.pepper.ru/visit/discussion-comments-4/20100000/11', 'https://apps.apple.com/kz/app/testflight/id899247664?l=ru'],
    ]);

    const mockFetch = vi.fn<Fetch>(async (url) => {
      if (url.startsWith(DISCUSSION_URL)) {
        return makeResponse({ status: 200, body: pageHtml });
      }
      const target = redirects.get(url);
      if (target) {
        return makeResponse({
          status: 302,
          headers: { location: `https://links.rudeal.com/?cid=216591&url=${encodeURIComponent(target)}` },
        });
      }
      return makeResponse({ status: 404 });
    });

    const source = new PepperSource(DISCUSSION_URL, { fetch: mockFetch }).with(adaptAppPost);
    const posts = await source.fetchPosts();

    expect(posts.map((p) => ({ title: p.title, link: p.link }))).toEqual([
      { title: 'СберБизнес', link: 'https://apps.apple.com/app/id6762000017' },
      { title: 'Сургутнефтегазбанк', link: 'https://apps.apple.com/app/id6700000001' },
      { title: 'ВТБ Инвестиции', link: 'https://apps.apple.com/app/id6700000002' },
      { title: 'Т-Банк', link: 'https://apps.apple.com/app/id6755181069' },
      { title: 'Yota', link: 'https://apps.apple.com/app/id6450411829' },
      { title: 'Тройка', link: 'https://apps.apple.com/app/id6804635291' },
      { title: 'VK', link: 'https://apps.apple.com/app/id6812868768' },
      { title: 'Сбер', link: 'https://apps.apple.com/app/id6800000012' },
      { title: 'ВТБ', link: 'https://apps.apple.com/app/id6800000013' },
      { title: 'ВТБ', link: 'https://apps.apple.com/app/id6800000014' },
      { title: 'Сбер', link: 'https://apps.apple.com/app/id6800000015' },
      { title: 'Сбер', link: 'https://apps.apple.com/app/id6800000016' },
      { title: 'ВТБ', link: 'https://apps.apple.com/app/id6800000017' },
      { title: 'Альфа-Банк', link: 'https://apps.apple.com/app/id6755696667' },
      { title: 'Т-Бизнес', link: 'https://apps.apple.com/app/id6838293256' },
    ]);

    expect(mockFetch).not.toHaveBeenCalledWith(
      'https://www.pepper.ru/visit/discussion-comments-4/20277272/10',
      expect.anything(),
    );

    const callsAfterFirstFetch = mockFetch.mock.calls.length;
    expect(await source.fetchPosts()).toEqual(posts);
    expect(mockFetch.mock.calls.length - callsAfterFirstFetch).toBe(1);
  });

  it('retries links whose /visit/ returned 403 or a wrapped Pepper challenge redirect', async () => {
    const visit403 = 'https://www.pepper.ru/visit/discussion-comments-4/100/1';
    const visitChallenge = 'https://www.pepper.ru/visit/discussion-comments-4/101/2';

    const nextHtml = buildPageHtml(
      [
        buildCommentHtml({
          id: 101,
          author: 'u2',
          timestamp: '15 December 2026, 12:00:00',
          bodyHtml: `<p>ВТБ <a href="${visitChallenge}">https://apps.apple.com/ru/a...</a></p>`,
        }),
        buildCommentHtml({
          id: 100,
          author: 'u1',
          timestamp: '15 December 2026, 11:00:00',
          bodyHtml: `<p>Сбер <a href="${visit403}">https://apps.apple.com/ru/a...</a></p>`,
        }),
      ].join('\n'),
    );

    let attempt = 0;
    const mockFetch = vi.fn<Fetch>(async (url) => {
      if (url.startsWith(DISCUSSION_URL)) {
        attempt++;
        return makeResponse({ status: 200, body: nextHtml });
      }
      if (attempt === 1 && url === visit403) {
        return makeResponse({ status: 403 });
      }
      if (attempt === 1 && url === visitChallenge) {
        return makeResponse({
          status: 302,
          headers: { location: '/showcaptcha?url=https%3A%2F%2Fapps.apple.com%2Fru%2Fapp%2Fvtb%2Fid222' },
        });
      }
      if (url === visit403) {
        return makeResponse({ status: 302, headers: { location: 'https://apps.apple.com/ru/app/sber/id111' } });
      }
      if (url === visitChallenge) {
        return makeResponse({ status: 302, headers: { location: 'https://apps.apple.com/ru/app/vtb/id222' } });
      }
      return makeResponse({ status: 404 });
    });

    const source = new PepperSource(DISCUSSION_URL, { fetch: mockFetch }).with(adaptAppPost);

    expect(await source.fetchPosts()).toEqual([]);

    const recovered = await source.fetchPosts();
    expect(recovered.map((p) => ({ title: p.title, link: p.link }))).toEqual([
      { title: 'Сбер', link: 'https://apps.apple.com/app/id111' },
      { title: 'ВТБ', link: 'https://apps.apple.com/app/id222' },
    ]);
  });

  it('preserves context boundaries on partial multi-link resolution', async () => {
    const sberVisit = 'https://www.pepper.ru/visit/discussion-comments-4/200/1';
    const vtbVisit = 'https://www.pepper.ru/visit/discussion-comments-4/200/2';
    const partialHtml = buildPageHtml(
      buildCommentHtml({
        id: 200,
        author: 'u1',
        timestamp: '15 December 2026, 12:00:00',
        bodyHtml: `
          <p>Сбер</p>
          <p><a href="${sberVisit}">https://apps.apple.com/ru/a...</a></p>
          <p>ВТБ</p>
          <p><a href="${vtbVisit}">https://apps.apple.com/ru/a...</a></p>
        `,
      }),
    );

    let attempt = 0;
    const mockFetch = vi.fn<Fetch>(async (url) => {
      if (url.startsWith(DISCUSSION_URL)) {
        attempt++;
        return makeResponse({ status: 200, body: partialHtml });
      }
      if (url === sberVisit) {
        return attempt === 1
          ? makeResponse({ status: 503 })
          : makeResponse({ status: 302, headers: { location: 'https://apps.apple.com/ru/app/sber/id111' } });
      }
      if (url === vtbVisit) {
        return makeResponse({ status: 302, headers: { location: 'https://apps.apple.com/ru/app/vtb/id222' } });
      }
      return makeResponse({ status: 404 });
    });

    const source = new PepperSource(DISCUSSION_URL, { fetch: mockFetch }).with(adaptAppPost);
    const first = await source.fetchPosts();
    expect(first.map((p) => ({ title: p.title, link: p.link }))).toEqual([
      { title: 'ВТБ', link: 'https://apps.apple.com/app/id222' },
    ]);

    const second = await source.fetchPosts();
    expect(second.map((p) => ({ title: p.title, link: p.link }))).toEqual([
      { title: 'Сбер', link: 'https://apps.apple.com/app/id111' },
      { title: 'ВТБ', link: 'https://apps.apple.com/app/id222' },
    ]);
  });

  it('handles out-of-range HTML entities, does not double-decode, and caps oversized fallbacks', async () => {
    const pageHtml = buildPageHtml(
      buildCommentHtml({
        id: 300,
        author: 'u1',
        timestamp: '15 December 2026, 12:00:00',
        bodyHtml:
          '<p>Неизвестный &amp;#65; &#9999999999; <a href="https://apps.apple.com/ru/app/demo/id999?l=ru&amp;mt=8">link</a></p>',
      }),
    );

    const mockFetch = vi.fn(async () => makeResponse({ status: 200, body: pageHtml }));
    const source = new PepperSource(DISCUSSION_URL, { fetch: mockFetch }).with(adaptAppPost);
    const posts = await source.fetchPosts();

    expect(posts).toHaveLength(1);
    expect(posts[0].title).toBe('');
    expect(posts[0].link).toBe('https://apps.apple.com/app/id999');
    expect(posts[0].description).toBe(
      'Неизвестный &amp;#65; &amp;#9999999999; link\nhttps://apps.apple.com/app/id999',
    );

    const longPost = adaptAppPost({
      author: 'u1',
      description: `${'<'.repeat(5000)} текст`,
      link: 'https://apps.apple.com/ru/app/demo/id999',
      publishedAt: new Date('2026-12-16T10:00:00Z'),
    });
    expect(longPost?.description.length).toBeLessThanOrEqual(4096);
    expect(longPost?.description.endsWith('https://apps.apple.com/app/id999')).toBe(true);
  });

  it('throws on captcha and HTTP errors so Feed can isolate failures', async () => {
    const captchaFetch = vi.fn(async () =>
      makeResponse({ status: 200, body: '<html><body><div class="cf-challenge">captcha</div></body></html>' }),
    );
    const captchaSource = new PepperSource(DISCUSSION_URL, { fetch: captchaFetch }).with(adaptAppPost);
    await expect(captchaSource.fetchPosts()).rejects.toThrow(/Captcha detected/);

    const unavailable = new PepperSource(DISCUSSION_URL, { fetch: async () => makeResponse({ status: 503 }) });
    await expect(unavailable.fetchPosts()).rejects.toThrow(/HTTP 503/);
  });
});
