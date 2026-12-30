/** One app link found by a source, together with the text that describes it. */
export interface AppPost {
  author: string;
  title?: string;
  description: string;
  link: string;
  /** null when the source has no readable date, such posts are logged but never published */
  publishedAt: Date | null;
}

/** Changes a raw post before it gets to the feed, or drops it by returning null. */
export type PostAdapter = (post: AppPost) => AppPost | null;

export abstract class Source {
  url: string;
  adapter: PostAdapter = (post) => post;

  constructor(url: string) {
    this.url = url;
  }

  with(transformPost: PostAdapter) {
    this.adapter = transformPost;
    return this;
  }

  abstract fetchPosts(): Promise<AppPost[]>;
}
