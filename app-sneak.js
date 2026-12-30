import { Bot, session } from 'grammy';
import { fetchPostedAppIds } from './src/channel.js';
import { Feed } from './src/feed.js';
import { tbank4pda } from './src/apps/tbank.js';
import { sber4pda } from './src/apps/sber.js';
import { sanctioned4pda } from './src/apps/any.js';
import { sanctionedPepper } from './src/apps/pepper.js';
import { escapeHtml } from './src/util.js';

const bot = new Bot(process.env.TG_BOT_TOKEN);
bot.use(session({ initial: () => ({}) }));
bot
  .start({
    allowed_updates: [
      'message',
      'chat_member',
      'channel_post',
      'inline_query',
      'callback_query',
      'chat_join_request',
      'my_chat_member',
    ],
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

const channelId = Number(process.env.TG_CHANNEL_ID);

const publish = async (post) => {
  const text = post.title ? `<b>${escapeHtml(post.title)}</b>\n${escapeHtml(post.link)}` : post.description;
  await bot.api.sendMessage(channelId, text, {
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
};

const fetchPostedIds = async () => {
  const { username } = await bot.api.getChat(channelId);
  if (!username) throw new Error('Channel must be public: posted apps are read from its t.me page');
  return fetchPostedAppIds(username);
};

const feed = new Feed([sanctionedPepper, tbank4pda, sber4pda, sanctioned4pda], { fetchPostedIds, publish });
// Waits until Telegram is reachable: after a system boot the network may not be up yet
await bot.init();
feed.watch();
