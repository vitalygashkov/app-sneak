import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Feed } from '../src/feed.ts';
import type { AppPost } from '../src/source.ts';

const DAY = 24 * 60 * 60 * 1000;
const post = (id: number, ageDays: number): AppPost => ({
  author: 'a',
  title: `App ${id}`,
  description: '',
  link: `https://apps.apple.com/app/id${id}`,
  publishedAt: new Date(Date.now() - ageDays * DAY),
});
const source = (...posts: AppPost[]) => ({ url: 'stub', fetchPosts: async () => posts });

beforeEach(() => {
  vi.stubEnv('THROTTLING_MINUTES', '0');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('publishes recent apps missing from the channel once, oldest first, right after start', async () => {
  const publish = vi.fn();
  const broken = { url: 'broken', fetchPosts: async () => Promise.reject(new Error('503')) };
  const feed = new Feed([broken, source(post(1, 0), post(2, 1), post(3, 2), post(4, 60)), source(post(1, 0))], {
    fetchPostedIds: async () => new Set(['2']),
    publish,
  });

  await feed.refresh();
  await feed.refresh();

  expect(publish.mock.calls.map(([p]) => p.title)).toEqual(['App 3', 'App 1']);
});

it('retries an app that failed to send only after reading the channel again', async () => {
  const publish = vi.fn().mockRejectedValueOnce(new Error('network'));
  const fetchPostedIds = vi.fn(async () => new Set<string>());
  const feed = new Feed([source(post(1, 0), post(1, 1))], { fetchPostedIds, publish });

  await feed.refresh();
  expect(publish).toHaveBeenCalledTimes(1);

  fetchPostedIds.mockRejectedValueOnce(new Error('unreachable'));
  await feed.refresh();
  expect(publish).toHaveBeenCalledTimes(1);

  await feed.refresh();
  await feed.refresh();

  expect(publish).toHaveBeenCalledTimes(2);
});

it('publishes nothing until the channel has been read, then survives later read failures', async () => {
  const publish = vi.fn();
  const fetchPostedIds = vi
    .fn()
    .mockRejectedValueOnce(new Error('unreachable'))
    .mockResolvedValueOnce(new Set(['1']))
    .mockRejectedValueOnce(new Error('unreachable'));
  const feed = new Feed([source(post(1, 0))], { fetchPostedIds, publish });

  await feed.refresh();
  await feed.refresh();
  expect(publish).not.toHaveBeenCalled();

  feed.sources = [source(post(1, 0), post(2, 0))];
  await feed.refresh();
  expect(publish.mock.calls.map(([p]) => p.title)).toEqual(['App 2']);
});
