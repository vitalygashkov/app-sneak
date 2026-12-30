// Runs the bot in the background and starts it with the system: `node service.js install|uninstall`.
// Linux uses a systemd user service, macOS a LaunchAgent.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

const APP_DIR = import.meta.dirname;
const RESTART_DELAY_SECONDS = 30;

const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' });

const tryRun = (command, ...args) => {
  try {
    execFileSync(command, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

// process.execPath points inside one exact version, which the next Node upgrade may delete.
// The same binary found through PATH (Homebrew, mise) usually keeps working, except fnm's per-shell links.
const findNode = () => {
  const dirs = process.env.PATH.split(delimiter).filter((dir) => !dir.includes('fnm_multishells'));
  const candidates = dirs.map((dir) => join(dir, 'node'));
  const isCurrentNode = (path) => existsSync(path) && realpathSync(path) === realpathSync(process.execPath);
  return candidates.find(isCurrentNode) ?? process.execPath;
};

const getProgram = () => [findNode(), '--env-file=.env.local', 'app-sneak.js'];

const systemd = () => {
  const name = 'app-sneak.service';
  const file = join(homedir(), '.config/systemd/user', name);
  const escape = (value) => value.replaceAll('%', '%%');
  const quote = (value) => `"${escape(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

  return {
    file,
    logs: 'journalctl --user -u app-sneak -f',
    render: () => `[Unit]
Description=App Sneak
StartLimitIntervalSec=0

[Service]
WorkingDirectory=${escape(APP_DIR)}
ExecStart=${getProgram().map(quote).join(' ')}
Restart=always
RestartSec=${RESTART_DELAY_SECONDS}

[Install]
WantedBy=default.target
`,
    start: () => {
      // Without lingering, user services start at login and stop at logout
      if (!tryRun('loginctl', 'enable-linger', userInfo().username)) {
        console.warn('To start the bot at boot, before you log in, run: sudo loginctl enable-linger "$USER"');
      }
      run('systemctl', '--user', 'daemon-reload');
      run('systemctl', '--user', 'enable', name);
      run('systemctl', '--user', 'restart', name);
    },
    stop: () => {
      if (existsSync(file)) run('systemctl', '--user', 'disable', '--now', name);
    },
    cleanup: () => run('systemctl', '--user', 'daemon-reload'),
  };
};

const launchd = () => {
  const label = 'app-sneak';
  const domain = `gui/${userInfo().uid}`;
  const file = join(homedir(), 'Library/LaunchAgents', `${label}.plist`);
  const logPath = join(homedir(), 'Library/Logs', `${label}.log`);
  const string = (value) => `<string>${value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</string>`;
  const target = `${domain}/${label}`;
  const isLoaded = () => tryRun('launchctl', 'print', target);
  // bootout may return before the bot exits, and starting it again too early fails.
  // `bootout --wait` would do this, but macOS 15 doesn't have it.
  const stop = () => {
    if (!isLoaded()) return;
    tryRun('launchctl', 'bootout', target);
    for (let attempt = 0; isLoaded(); attempt++) {
      if (attempt === 20) throw new Error(`Could not stop the bot, try: launchctl bootout ${target}`);
      run('sleep', '0.5');
    }
  };

  return {
    file,
    logs: `tail -f ${logPath}`,
    render: () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(label)}
  <key>WorkingDirectory</key>${string(APP_DIR)}
  <key>ProgramArguments</key><array>${getProgram().map(string).join('')}</array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>${RESTART_DELAY_SECONDS}</integer>
  <key>StandardOutPath</key>${string(logPath)}
  <key>StandardErrorPath</key>${string(logPath)}
</dict>
</plist>
`,
    start: () => {
      stop();
      run('launchctl', 'bootstrap', domain, file);
    },
    stop,
    cleanup: () => {},
  };
};

/** Also applies updates: running it again rewrites the service and restarts the bot with the current code. */
const install = (service) => {
  if (!existsSync(join(APP_DIR, '.env.local'))) {
    throw new Error('Create .env.local first (see .env.example): the background service reads its settings from there');
  }
  mkdirSync(dirname(service.file), { recursive: true });
  writeFileSync(service.file, service.render());
  service.start();
  console.log(`App Sneak runs in the background and will start with the system.\nLogs: ${service.logs}`);
};

/** A failed stop throws before the service file is removed, so uninstall can be repeated. */
const uninstall = (service) => {
  service.stop();
  rmSync(service.file, { force: true });
  service.cleanup();
  console.log('App Sneak was stopped and will no longer start with the system.');
};

const platforms = { linux: systemd, darwin: launchd };
const commands = { install, uninstall };

try {
  const platform = platforms[process.platform];
  if (!platform) throw new Error('The background service supports only Linux and macOS');
  const command = commands[process.argv[2]];
  if (!command) throw new Error('Usage: node service.js install|uninstall');
  command(platform());
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
