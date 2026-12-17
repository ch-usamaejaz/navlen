// How Navlen reaches MySQL: the login from .env, the same for everything that connects.
import mysql from 'mysql2/promise';

/** True for a host on this computer, or one that only a local network knows by name, like Docker's "mysql". */
const isNear = (host) => !host || host === '::1' || /^127\./.test(host) || !/[.:]/.test(host);

/**
 * The login, as the driver wants it. MySQL 8 forgets who logged in when it restarts. It then wants the
 * password encrypted with its own key, and the driver only asks for that key when it's told to. Here it may:
 * nobody can stand in between. A server further away has to be one the driver trusts.
 */
export function login(env = process.env) {
  return {
    host: env.MYSQL_HOST,
    port: Number(env.MYSQL_PORT || 3306),
    user: env.MYSQL_USER,
    password: env.MYSQL_PASSWORD,
    ...(isNear(env.MYSQL_HOST) ? { allowPublicKeyRetrieval: true } : {}),
  };
}

/** One connection, to no database in particular unless `more` names it. */
export const connect = (more = {}, env = process.env) => mysql.createConnection({ ...login(env), ...more });

/** Make the database, unless it's there. */
export async function ensureDatabase(name, env = process.env) {
  const conn = await connect({}, env);
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally { await conn.end(); }
}

const CANT_CONNECT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'PROTOCOL_CONNECTION_LOST']);
const REFUSED = new Set(['ER_ACCESS_DENIED_ERROR', 'ER_NOT_SUPPORTED_AUTH_MODE']);
const NO_RIGHTS = new Set(['ER_DBACCESS_DENIED_ERROR']);
const UNSAFE = 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED';
/** What keeps us from the database, in a sentence, or null when the error is about something else. */
export function databaseTrouble(e, env = process.env) {
  const at = `${env.MYSQL_HOST || 'localhost'}:${env.MYSQL_PORT || 3306}`;
  if (REFUSED.has(e?.code)) return `MySQL at ${at} doesn't accept the user and password in .env.`;
  if (NO_RIGHTS.has(e?.code)) return `MySQL at ${at} doesn't let the user "${env.MYSQL_USER}" use the database "${env.MYSQL_DATABASE}". Give it all rights on that database, or use another user.`;
  if (!e?.fatal) return null; // the rest only counts when it ends the connection
  if (CANT_CONNECT.has(e.code)) return `MySQL doesn't answer at ${at}. Is it running?`;
  if (e.code === UNSAFE) return `MySQL at ${at} is on another computer, and its password would travel there unprotected. Use a MySQL on this computer, or one you reach through an SSH tunnel.`;
  return null;
}
