import { _4pdaSource } from '../sources/4pda.js';
import { adaptAppPost } from '../app-post.js';

// https://4pda.to/forum/index.php?showtopic=1046078
const url =
  'https://4pda.to/forum/index.php?m=2373711&psb=cEM7PkI-PG9tcGxsQjw-QEA6PTw-Pzo-PUNtP2xBQUE_&act=st_rss&st=1046078';

export const sanctioned4pda = new _4pdaSource(url).with(adaptAppPost);
