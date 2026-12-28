import { _4pdaSource } from '../sources/4pda.js';
import { adaptAppPost } from '../app-post.js';

// https://4pda.to/forum/index.php?showtopic=590411
const url =
  'https://4pda.to/forum/index.php?m=2373711&psb=oXRsb3NvbaCeoZ2dc21vcXFrbm1vcGtvbnSecJ1ycnI_&act=st_rss&st=590411';

const adapter = (post) => adaptAppPost({ ...post, title: 'Сбер' });

export const sber4pda = new _4pdaSource(url).with(adapter);
