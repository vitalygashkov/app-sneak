# App Sneak

App Sneak is a service for web scraping information about the latest updates of **Russian sanctioned iOS apps**.

The service has integration with **Telegram**: a **bot** for sending notifications to the specified Telegram channel.

The channel must be **public**: before each refresh the bot reads its `t.me/s/<channel>` page to find out which apps were already posted. Apps from the last 14 days that are missing there get published, including those that appeared while the bot was off.

## Quick start

- Install [Node.js](https://nodejs.org/en/download/) 26 LTS (22.18 or newer works)
- Install project dependencies: `npm i`

### Development

- Copy `.env.example` to `.env.local` and fill in the required environment variables
- Run the bot: `npm run dev`
- Check types and run tests: `npm run check`. Node runs `.ts` files without checking types, so run it before pushing

### Production

Set environment variables on your server ([example for Dokploy](https://docs.dokploy.com/docs/core/variables)) where the bot will be running.

- Run the bot: `npm start`

Every push to `main` that passes checks is deployed to the server by [GitHub Actions](.github/workflows/check.yml). To undo a bad deploy, revert the commit.

### Run in the background

On Linux (systemd) and macOS, the bot can run without an open terminal, restart after crashes and start with the system. It needs a filled in `.env.local`.

- Stop the bot if it already runs in a terminal: two copies conflict with each other
- Install and start: `npm run service:install`
- Update: `git pull`, `npm i`, then `npm run service:install` again
- Stop and remove: `npm run service:uninstall`

Logs: `journalctl --user -u app-sneak -f` on Linux, `~/Library/Logs/app-sneak.log` on macOS. On macOS the bot starts when you log in.
