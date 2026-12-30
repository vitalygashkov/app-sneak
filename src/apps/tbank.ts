import { _4pdaSource } from '../sources/4pda.ts';
import { adaptAppPost } from '../app-post.ts';
import type { AppPost } from '../source.ts';

// https://4pda.to/forum/index.php?showtopic=1064562
const url =
  'https://4pda.to/forum/index.php?m=2373711&psb=cEM7PkI-PG9tcGxsQjw-QEA6PTw-Pzo-PUNtP2xBQUE_&act=st_rss&st=1064562';

const adapter = (post: AppPost) => {
  const update = adaptAppPost({ ...post, title: 'Т-Банк' });
  // Any word order counts here: "Инвестиции Т-Банка" is not the bank app
  if (update?.title === 'Т-Банк' && /инвестици/i.test(post.description)) update.title = 'Т-Инвестиции';
  return update;
};

export const tbank4pda = new _4pdaSource(url).with(adapter);
