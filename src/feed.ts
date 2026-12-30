import { setTimeout as sleep } from 'timers/promises';
import { dateNow } from './util.ts';
import { getAppId } from './app-link.ts';
import type { AppPost, Source } from './source.ts';

// Refresh all feed sources (every 2 hours by default)
const getRefreshInterval = () => Number(process.env.REFRESH_INTERVAL_MINUTES ?? 120) * 60 * 1000;

// Delay between requests to each source (10-20 minutes by default)
const getThrottlingDelay = () => (1 + Math.random()) * Number(process.env.THROTTLING_MINUTES ?? 10) * 60 * 1000;

// Apps missing from the channel are published only if they are newer than this, so old source history never floods it
const MAX_POST_AGE_DAYS = 14;

const isRecent = (date: Date) => Date.now() - date.getTime() < MAX_POST_AGE_DAYS * 24 * 60 * 60 * 1000;

const log = (message: string) => console.log(`[${dateNow()}] ${message}`);
const logError = (message: string, error: unknown) => console.error(`[${dateNow()}] ${message}`, error);

interface FeedOptions {
  fetchPostedIds: () => Promise<Set<string>>;
  publish: (post: AppPost) => Promise<void>;
}

/**
 * Publishes apps found in `sources` that are not in the channel yet, including those missed while the bot was off.
 * `fetchPostedIds` returns IDs of apps already in the channel, `publish` sends one post there.
 */
export class Feed {
  sources: Pick<Source, 'url' | 'fetchPosts'>[];
  fetchPostedIds: FeedOptions['fetchPostedIds'];
  publish: FeedOptions['publish'];
  postedIds = new Set<string>();
  channelWasRead = false;
  failedIds = new Set<string>();

  constructor(sources: Feed['sources'], { fetchPostedIds, publish }: FeedOptions) {
    this.sources = sources;
    this.fetchPostedIds = fetchPostedIds;
    this.publish = publish;
  }

  /** Returns false while the channel has never been read: publishing blindly could post duplicates. */
  async syncPostedIds() {
    const failedBeforeRead = [...this.failedIds];
    try {
      const ids = await this.fetchPostedIds();
      // A failed send may still have reached the channel, so it's retried only now that `ids` can tell
      for (const id of failedBeforeRead) {
        this.failedIds.delete(id);
        this.postedIds.delete(id);
      }
      // Keep IDs published by this process, the channel page may lag behind
      this.postedIds = new Set([...this.postedIds, ...ids]);
      this.channelWasRead = true;
      log(`Found ${ids.size} apps in the channel`);
    } catch (error) {
      logError('Failed to read posted apps from the channel:', error);
    }
    return this.channelWasRead;
  }

  async publishNew(posts: AppPost[]) {
    const stats = { published: 0, failed: 0, alreadyPosted: 0, tooOld: 0, undated: 0 };
    const oldestFirst = posts.toSorted((a, b) => Number(a.publishedAt) - Number(b.publishedAt));

    for (const post of oldestFirst) {
      const id = getAppId(post.link);
      if (!id) throw new Error(`Not an app link: ${post.link}`);
      if (this.postedIds.has(id)) {
        stats.alreadyPosted++;
        continue;
      }
      // It could be of any age, so it's only logged: publishing might flood the channel with old apps
      if (!post.publishedAt) {
        stats.undated++;
        log(`Skipped a post without a readable date [${post.author}] ${post.title}: ${post.link}`);
        continue;
      }
      if (!isRecent(post.publishedAt)) {
        stats.tooOld++;
        continue;
      }

      // Reserved before sending, so an overlapping refresh can't publish it twice
      this.postedIds.add(id);
      try {
        await this.publish(post);
        stats.published++;
        log(`Published [${post.author}] ${post.title}: ${post.link}`);
      } catch (error) {
        this.failedIds.add(id);
        stats.failed++;
        logError(`Failed to publish ${post.link}, will retry on next refresh:`, error);
      }
    }

    log(
      `${posts.length} posts: ${stats.published} published, ${stats.failed} failed, ` +
        `${stats.alreadyPosted} already in channel, ${stats.tooOld} older than ${MAX_POST_AGE_DAYS} days, ${stats.undated} without a date`,
    );
  }

  async refresh() {
    log('Refreshing feed...');
    if (!(await this.syncPostedIds())) {
      log('Skipping refresh until the channel can be read');
      return;
    }

    for (const source of this.sources) {
      log(`Fetching posts from ${source.url}`);
      try {
        await this.publishNew(await source.fetchPosts());
      } catch (error) {
        logError(`Failed to fetch posts from ${source.url}:`, error);
        continue;
      }

      const delay = getThrottlingDelay();
      log(`Waiting for ${Math.round(delay / 1000)}s before parsing next source...`);
      await sleep(delay);
    }
  }

  async watch({ interval = getRefreshInterval() } = {}) {
    await this.refresh();
    return setInterval(() => this.refresh(), interval);
  }
}
