import { _4pdaSource } from '../sources/4pda.ts';
import { adaptAppPost } from '../app-post.ts';
import type { AppPost } from '../source.ts';

// https://4pda.to/forum/index.php?showtopic=590411
const url =
  'https://4pda.to/forum/index.php?m=2373711&psb=oXRsb3NvbaCeoZ2dc21vcXFrbm1vcGtvbnSecJ1ycnI_&act=st_rss&st=590411';

const adapter = (post: AppPost) => adaptAppPost({ ...post, title: 'Сбер' });

export const sber4pda = new _4pdaSource(url).with(adapter);
