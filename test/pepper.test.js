import { describe, expect, it, vi } from 'vitest';
import {
  PepperSource,
  extractCommentListHtml,
  parseComments,
  unwrapRedirectUrl,
} from '../src/sources/pepper.js';
import { adaptPepperPost } from '../src/apps/pepper.js';
import { Feed } from '../src/feed.js';
import { Source } from '../src/source.js';

const DISCUSSION_URL =
  'https://www.pepper.ru/discussions/spisok-vsex-klonov-prilozenii-dostupnyx-v-app-store-357097';

const buildCommentHtml = ({ id, author, timestamp, bodyHtml }) => `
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

const buildPageHtml = (commentsHtml, topCommentHtml = '') => `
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

const makeResponse = ({ status = 200, body = '', headers = {} } = {}) => ({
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

    const mockFetch = vi.fn(async (url) => {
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

    const source = new PepperSource(DISCUSSION_URL, { fetch: mockFetch }).with(adaptPepperPost);
    const posts = await source.fetchPosts();

    expect(posts.map((p) => ({ title: p.title, link: p.link }))).toEqual([
      { title: 'СберБизнес', link: 'https://apps.apple.com/ru/app/ai-dente/id6762000017' },
      { title: 'Сургутнефтегазбанк', link: 'https://apps.apple.com/ru/app/chernika/id6700000001' },
      { title: 'ВТБ Инвестиции', link: 'https://apps.apple.com/ru/app/getquot/id6700000002' },
      { title: 'Т-Банк', link: 'https://apps.apple.com/ru/app/spotluma/id6755181069' },
      { title: 'Yota', link: 'https://apps.apple.com/ru/app/atoy/id6450411829' },
      { title: 'Тройка', link: 'https://apps.apple.com/ru/app/strelka/id6804635291' },
      { title: 'VK', link: 'https://apps.apple.com/ru/app/vk/id6812868768' },
      { title: 'Сбер', link: 'https://apps.apple.com/ru/app/sber/id6800000012' },
      { title: 'ВТБ', link: 'https://apps.apple.com/ru/app/vtb/id6800000013' },
      { title: 'ВТБ', link: 'https://apps.apple.com/ru/app/vtb-inline/id6800000014' },
      { title: 'Сбер', link: 'https://apps.apple.com/ru/app/sber-inline/id6800000015' },
      { title: 'Сбер', link: 'https://apps.apple.com/ru/app/sber-after/id6800000016' },
      { title: 'ВТБ', link: 'https://apps.apple.com/ru/app/vtb-after/id6800000017' },
      { title: 'Альфа-Банк', link: 'https://apps.apple.com/ru/app/life/id6755696667' },
      { title: 'Т-Бизнес', link: 'https://apps.apple.com/app/id6838293256' },
    ]);

    expect(mockFetch).not.toHaveBeenCalledWith(
      'https://www.pepper.ru/visit/discussion-comments-4/20277272/10',
      expect.anything(),
    );

    const callsAfterFirstFetch = mockFetch.mock.calls.length;
    expect(await source.fetchPosts()).toEqual([]);
    expect(mockFetch.mock.calls.length - callsAfterFirstFetch).toBe(1);
  });

  it('retries post-startup /visit/ 403 and wrapped Pepper challenge redirects, and ignores late startup links', async () => {
    const oldVisit = 'https://www.pepper.ru/visit/discussion-comments-4/50/0';
    const visit403 = 'https://www.pepper.ru/visit/discussion-comments-4/100/1';
    const visitChallenge = 'https://www.pepper.ru/visit/discussion-comments-4/101/2';

    const seedHtml = buildPageHtml(
      buildCommentHtml({
        id: 50,
        author: 'old_user',
        timestamp: '10 December 2026, 10:00:00',
        bodyHtml: `<p>Альфа банк <a href="${oldVisit}">https://apps.apple.com/ru/a...</a></p>`,
      }),
    );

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
        buildCommentHtml({
          id: 50,
          author: 'old_user',
          timestamp: '10 December 2026, 10:00:00',
          bodyHtml: `<p>Альфа банк <a href="${oldVisit}">https://apps.apple.com/ru/a...</a></p>`,
        }),
      ].join('\n'),
    );

    let attempt = 0;
    const mockFetch = vi.fn(async (url) => {
      if (url.startsWith(DISCUSSION_URL)) {
        attempt++;
        return makeResponse({ status: 200, body: attempt === 1 ? seedHtml : nextHtml });
      }
      if (url === oldVisit) {
        return attempt === 1
          ? makeResponse({ status: 429 })
          : makeResponse({ status: 302, headers: { location: 'https://apps.apple.com/ru/app/alfa/id50' } });
      }
      if (attempt === 2 && url === visit403) {
        return makeResponse({ status: 403 });
      }
      if (attempt === 2 && url === visitChallenge) {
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

    const source = new PepperSource(DISCUSSION_URL, { fetch: mockFetch }).with(adaptPepperPost);

    // Fetch 1 (seed): oldVisit fails 429, seededMaxCommentId becomes 50
    expect(await source.fetchPosts()).toEqual([]);

    // Fetch 2: old comment 50 is skipped even though oldVisit would now succeed; new comments 100 & 101 fail transiently
    expect(await source.fetchPosts()).toEqual([]);

    // Fetch 3: new comments 100 & 101 retry and recover; old comment 50 still does not emit
    const recovered = await source.fetchPosts();
    expect(recovered.map((p) => ({ title: p.title, link: p.link }))).toEqual([
      { title: 'Сбер', link: 'https://apps.apple.com/ru/app/sber/id111' },
      { title: 'ВТБ', link: 'https://apps.apple.com/ru/app/vtb/id222' },
    ]);
  });

  it('preserves context boundaries on partial multi-link resolution', async () => {
    const sberVisit = 'https://www.pepper.ru/visit/discussion-comments-4/200/1';
    const vtbVisit = 'https://www.pepper.ru/visit/discussion-comments-4/200/2';
    const seedHtml = buildPageHtml(
      buildCommentHtml({
        id: 100,
        author: 'seed',
        timestamp: '14 December 2026, 12:00:00',
        bodyHtml: '<p>Т-Банк <a href="https://apps.apple.com/ru/app/seed/id100">link</a></p>',
      }),
    );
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
    const mockFetch = vi.fn(async (url) => {
      if (url.startsWith(DISCUSSION_URL)) {
        attempt++;
        return makeResponse({ status: 200, body: attempt === 1 ? seedHtml : partialHtml });
      }
      if (url === sberVisit) {
        return attempt === 2
          ? makeResponse({ status: 503 })
          : makeResponse({ status: 302, headers: { location: 'https://apps.apple.com/ru/app/sber/id111' } });
      }
      if (url === vtbVisit) {
        return makeResponse({ status: 302, headers: { location: 'https://apps.apple.com/ru/app/vtb/id222' } });
      }
      return makeResponse({ status: 404 });
    });

    const source = new PepperSource(DISCUSSION_URL, { fetch: mockFetch }).with(adaptPepperPost);
    await source.fetchPosts();

    const first = await source.fetchPosts();
    expect(first.map((p) => ({ title: p.title, link: p.link }))).toEqual([
      { title: 'ВТБ', link: 'https://apps.apple.com/ru/app/vtb/id222' },
    ]);

    const second = await source.fetchPosts();
    expect(second.map((p) => ({ title: p.title, link: p.link }))).toEqual([
      { title: 'Сбер', link: 'https://apps.apple.com/ru/app/sber/id111' },
      { title: 'ВТБ', link: 'https://apps.apple.com/ru/app/vtb/id222' },
    ]);
  });

  it('handles out-of-range HTML entities, does not double-decode, and caps oversized fallbacks and links', async () => {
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
    const source = new PepperSource(DISCUSSION_URL, { fetch: mockFetch }).with(adaptPepperPost);
    const posts = await source.fetchPosts();

    expect(posts).toHaveLength(1);
    expect(posts[0].title).toBe('');
    expect(posts[0].link).toBe('https://apps.apple.com/ru/app/demo/id999?l=ru&mt=8');
    expect(posts[0].description).toBe(
      'Неизвестный &amp;#65; &amp;#9999999999; link\nhttps://apps.apple.com/ru/app/demo/id999?l=ru&amp;mt=8',
    );

    const longPost = adaptPepperPost({
      author: 'u1',
      description: `${'<'.repeat(5000)} текст`,
      link: `https://apps.apple.com/ru/app/demo/id999?${'a=1&'.repeat(1200)}`,
      publishedAt: new Date('2026-12-16T10:00:00Z'),
    });
    expect(longPost?.link).toBe('https://apps.apple.com/ru/app/demo/id999');
    expect(longPost?.description.length).toBeLessThanOrEqual(4096);
    expect(longPost?.description.endsWith('https://apps.apple.com/ru/app/demo/id999')).toBe(true);

    const titledNearLimitLink = `https://apps.apple.com/ru/app/demo/id999?q=${'x'.repeat(4045)}`;
    const titledLongPost = adaptPepperPost({
      author: 'u1',
      description: 'Газпромбанк Инвестиции',
      link: titledNearLimitLink,
      publishedAt: new Date('2026-12-16T10:00:00Z'),
    });
    expect(titledLongPost?.title).toBe('Газпромбанк Инвестиции');
    expect(titledLongPost?.link).toBe('https://apps.apple.com/ru/app/demo/id999');
    expect(`<b>${titledLongPost?.title}</b>\n${titledLongPost?.link}`.length).toBeLessThanOrEqual(4096);

    const uncompactablePost = adaptPepperPost({
      author: 'u1',
      description: 'Газпромбанк Инвестиции',
      link: `https://apps.apple.com/app/id${'9'.repeat(4080)}`,
      publishedAt: new Date('2026-12-16T10:00:00Z'),
    });
    expect(uncompactablePost).toBeNull();
  });

  it('throws on captcha and HTTP errors so Feed can isolate failures and seed silently on recovery', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const captchaFetch = vi.fn(async () =>
      makeResponse({ status: 200, body: '<html><body><div class="cf-challenge">captcha</div></body></html>' }),
    );
    const captchaSource = new PepperSource(DISCUSSION_URL, { fetch: captchaFetch }).with(adaptPepperPost);
    await expect(captchaSource.fetchPosts()).rejects.toThrow(/Captcha detected/);

    const initialHtml = buildPageHtml(
      buildCommentHtml({
        id: 1,
        author: 'u1',
        timestamp: '14 December 2026, 10:00:00',
        bodyHtml: '<p>Т банк <a href="https://apps.apple.com/ru/app/a/id111">link</a></p>',
      }),
    );
    const updatedHtml = buildPageHtml(
      [
        buildCommentHtml({
          id: 2,
          author: 'u2',
          timestamp: '15 December 2026, 10:00:00',
          bodyHtml: '<p>Т бизнес <a href="https://apps.apple.com/ru/app/b/id222">link</a></p>',
        }),
        buildCommentHtml({
          id: 1,
          author: 'u1',
          timestamp: '14 December 2026, 10:00:00',
          bodyHtml: '<p>Т банк <a href="https://apps.apple.com/ru/app/a/id111">link</a></p>',
        }),
      ].join('\n'),
    );

    let pepperAttempt = 0;
    const recoveringFetch = vi.fn(async () => {
      pepperAttempt++;
      if (pepperAttempt === 1) return makeResponse({ status: 503, body: 'Unavailable' });
      return makeResponse({ status: 200, body: pepperAttempt === 2 ? initialHtml : updatedHtml });
    });

    class StubOtherSource extends Source {
      constructor() {
        super('https://4pda.example/rss');
        this.calls = 0;
      }
      async fetchPosts() {
        this.calls++;
        return [
          {
            author: '4pda',
            title: 'Сбер',
            description: 'Сбер',
            link: 'https://apps.apple.com/ru/app/sber/id333',
            publishedAt: new Date('2026-12-14T08:00:00Z'),
          },
        ];
      }
    }

    const pepper = new PepperSource(DISCUSSION_URL, { fetch: recoveringFetch }).with(adaptPepperPost);
    const other = new StubOtherSource();
    const feed = new Feed([pepper, other]);
    const emitted = [];
    feed.on('update', (post) => emitted.push(post));

    const prevThrottle = process.env.THROTTLING_MINUTES;
    process.env.THROTTLING_MINUTES = '0';
    try {
      await feed.refresh({ skipEmit: true });
      expect(other.calls).toBe(1);
      expect(emitted).toHaveLength(0);

      await feed.refresh();
      expect(other.calls).toBe(2);
      expect(emitted).toHaveLength(0);

      await feed.refresh();
      expect(emitted).toHaveLength(1);
      expect(emitted[0].title).toBe('Т-Бизнес');
      expect(emitted[0].link).toBe('https://apps.apple.com/ru/app/b/id222');
    } finally {
      errorSpy.mockRestore();
      if (prevThrottle === undefined) delete process.env.THROTTLING_MINUTES;
      else process.env.THROTTLING_MINUTES = prevThrottle;
    }
  });
});
