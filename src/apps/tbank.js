import { _4pdaSource } from '../sources/4pda.js';
import { adaptAppPost } from '../app-post.js';

// https://4pda.to/forum/index.php?showtopic=1064562
const url =
  'https://4pda.to/forum/index.php?m=2373711&psb=cEM7PkI-PG9tcGxsQjw-QEA6PTw-Pzo-PUNtP2xBQUE_&act=st_rss&st=1064562';

const adapter = (post) => {
  const title = /инвестици/i.test(post.description) ? 'Т-Инвестиции' : 'Т-Банк';
  return adaptAppPost({ ...post, title });
};

export const tbank4pda = new _4pdaSource(url).with(adapter);
