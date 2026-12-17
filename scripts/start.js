// npm start: everything Navlen needs to run, and then Navlen. The first time it installs the packages and
// asks for your MySQL login; after that it only starts. Your resume and the Gemini key go in the dashboard.
//
//   npm start               set up what's missing, start, and open the dashboard
//   npm start -- --no-open  the same, without opening the browser
//
// Only what comes with Node is imported up here, because there may be no packages yet.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { connect as dial } from 'node:net';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (name) => join(root, name);
const say = (text = '') => console.log(text);
const stop = (text) => { say(`\n${text}\n`); process.exit(1); };
const isWindows = process.platform === 'win32';

if (Number(process.versions.node.split('.')[0]) < 22) {
  stop(`Navlen needs Node.js 22 or later, and this is ${process.versions.node}. Get it at https://nodejs.org, then run npm start again.`);
}

// --- packages ---------------------------------------------------------------------------------------

/** npm writes down what it installed; older than the list of what's needed means something changed. */
function packagesAreThere() {
  const installed = at('node_modules/.package-lock.json');
  return existsSync(installed) && statSync(installed).mtimeMs >= statSync(at('package-lock.json')).mtimeMs - 1000;
}
if (!packagesAreThere()) {
  say('Installing the packages. This takes a minute, and only happens the first time and after an update.');
  // npm is a script for the shell on Windows; the command has nothing in it from outside.
  const { status } = spawnSync('npm install --no-fund --no-audit', { cwd: root, stdio: 'inherit', shell: true });
  if (status !== 0) stop("The packages couldn't be installed. What npm says is above; fix that and run npm start again.");
}

// --- the database -----------------------------------------------------------------------------------------

if (!existsSync(at('.env'))) copyFileSync(at('.env.example'), at('.env'));
const env = { ...parseEnv(readFileSync(at('.env'), 'utf8')), ...process.env };
env.MYSQL_HOST ||= 'localhost';
env.MYSQL_PORT ||= '3306';
env.MYSQL_USER ||= 'root';
env.MYSQL_DATABASE ||= 'navlen';

const { databaseTrouble, ensureDatabase } = await import('../src/mysql.js');
const { saveEnv } = await import('../src/env-file.js');

/** Log in to MySQL and make the database: null when that works, otherwise the error. */
const tryLogin = () => ensureDatabase(env.MYSQL_DATABASE, env).then(() => null, (e) => e);

/** One line from the keyboard. A password isn't shown while you type it. */
function ask(question, { hidden = false } = {}) {
  return new Promise((resolve, reject) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let isAsked = false;
    const write = rl._writeToOutput.bind(rl);
    rl._writeToOutput = (text) => { if (!hidden || !isAsked || /^[\r\n]+$/.test(text)) write(text); };
    rl.on('SIGINT', () => { rl.close(); reject(new Error('stopped')); });
    rl.question(question, (answer) => { rl.close(); resolve(hidden ? answer : answer.trim()); });
    isAsked = true;
  });
}

const HOW_TO_GET_MYSQL = `If you don't have MySQL yet, the quickest way is Docker. This starts one that comes back after a restart:

  docker run -d --name navlen-mysql --restart unless-stopped -p 127.0.0.1:3306:3306 -v navlen-mysql:/var/lib/mysql -e MYSQL_ROOT_PASSWORD=choose-a-password mysql:8.0

Or install MySQL 8 from https://dev.mysql.com/downloads/mysql/.`;

let problem = await tryLogin();
if (problem) {
  if (!process.stdin.isTTY) stop(`${databaseTrouble(problem, env) ?? problem.message}\nPut the login in .env (MYSQL_HOST, MYSQL_PORT, MYSQL_USER and MYSQL_PASSWORD) and run npm start again.`);
  say('\nNavlen keeps everything in a MySQL database on your computer.');
  try {
    while (problem) {
      const trouble = databaseTrouble(problem, env);
      if (!trouble) stop(`MySQL says: ${problem.message}`);
      if (/ACCESS_DENIED|AUTH_MODE/.test(problem.code)) {
        if (problem.code === 'ER_DBACCESS_DENIED_ERROR') say(`\n${trouble}`);
        else say(env.MYSQL_PASSWORD ? "\nMySQL doesn't accept that login." : '\nLog in to it. Press Enter to keep what\'s in brackets.');
        env.MYSQL_USER = (await ask(`  User [${env.MYSQL_USER}]: `)) || env.MYSQL_USER;
        env.MYSQL_PASSWORD = await ask('  Password: ', { hidden: true });
      } else {
        say(`\n${trouble}\n\n${HOW_TO_GET_MYSQL}\n`);
        const where = await ask(`Press Enter when it's running, or type where it is [${env.MYSQL_HOST}:${env.MYSQL_PORT}]: `);
        const [, host, port] = /^(.*?)(?::(\d+))?$/.exec(where);
        env.MYSQL_HOST = host || env.MYSQL_HOST;
        env.MYSQL_PORT = port || env.MYSQL_PORT;
      }
      problem = await tryLogin();
    }
  } catch { stop('Stopped. Run npm start to go on.'); }
}
const login = Object.fromEntries(['MYSQL_HOST', 'MYSQL_PORT', 'MYSQL_USER', 'MYSQL_PASSWORD', 'MYSQL_DATABASE'].map((k) => [k, env[k] ?? '']));
const kept = parseEnv(readFileSync(at('.env'), 'utf8'));
if (Object.keys(login).some((k) => !process.env[k] && login[k] !== (kept[k] ?? ''))) await saveEnv(login);

// --- Navlen ---------------------------------------------------------------------------------------------------

const API_PORT = env.PORT || '3001';
const WEB_PORT = env.WEB_PORT || '5173';
const dashboard = `http://localhost:${WEB_PORT}`;

/** Whether something listens on a port of this computer. */
const isTaken = (port, host = 'localhost') => new Promise((resolve) => {
  const socket = dial({ port: Number(port), host });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
const isNavlen = () => fetch(`http://127.0.0.1:${API_PORT}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);

function open(url) {
  if (process.argv.includes('--no-open') || process.env.CI) return;
  const [command, ...args] = isWindows ? ['cmd', '/c', 'start', '', url] : process.platform === 'darwin' ? ['open', url] : ['xdg-open', url];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

if (await isTaken(API_PORT, '127.0.0.1')) {
  if (await isNavlen() && await isTaken(WEB_PORT)) {
    say(`\nNavlen is running already: ${dashboard}\n`);
    open(dashboard);
    process.exit(0);
  }
  stop(`Another program uses port ${API_PORT}. ${await isNavlen() ? "It's Navlen's server; stop that one first." : 'Stop it, or put another PORT in .env.'}`);
}
if (await isTaken(WEB_PORT)) stop(`Another program uses port ${WEB_PORT}, where the dashboard goes. Stop it and run npm start again.`);

const shared = { cwd: root, env: { ...env, API_PORT } };
const server = spawn(process.execPath, ['src/server.js'], { ...shared, stdio: ['ignore', 'ignore', 'inherit'] });
// Vite stops when its input ends, so it gets one that stays open for as long as this runs. It also refuses
// to start beside the demo (--bypass-lock); whether the port is free was asked above.
const web = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', WEB_PORT, '--strictPort', '--bypass-lock', '--logLevel', 'error'], { ...shared, stdio: ['pipe', 'inherit', 'inherit'] });

let isStopping = false;
function end(code = 0) {
  if (isStopping) return;
  isStopping = true;
  for (const child of [server, web]) child.kill();
  process.exitCode = code;
  // The keyboard can keep this running after the questions at the start, so it doesn't wait for that.
  setTimeout(() => process.exit(code), 1500).unref();
}
process.on('SIGINT', () => end());
process.on('SIGTERM', () => end());
for (const [name, child] of [['server', server], ['dashboard', web]]) {
  // Ctrl+C reaches them too, sometimes before it gets here.
  child.on('exit', (code) => setTimeout(() => { if (!isStopping) { say(`\nThe ${name} stopped (${code}). What went wrong is above.`); end(1); } }, 400));
}

const isReady = async () => (await isNavlen()) && (await fetch(dashboard, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false));
let isUp = false;
for (let tries = 0; tries < 120 && !isStopping && !isUp; tries++) {
  isUp = await isReady();
  if (isUp) {
    await fetch(`http://127.0.0.1:${API_PORT}/api/quota`).catch(() => {}); // the first question makes the tables
    say(`\nNavlen is at ${dashboard}\nKeep this window open. Ctrl+C stops it, and npm start starts it again.\n`);
    open(dashboard);
  } else await new Promise((r) => { setTimeout(r, 500); });
}
if (!isUp && !isStopping) say(`\nNavlen has started, but it doesn't answer at ${dashboard} yet. Open that address in a minute, or stop this with Ctrl+C and run npm start again.\n`);
