// Writes to .env, where the secrets live, and leaves everything else in it as it is.
import { copyFile, readFile, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A value as Node reads it back from an .env file. */
export function quoted(value) {
  const v = String(value);
  if (/^[\w./:@%+=,-]*$/.test(v)) return v;
  const mark = ['"', "'", '`'].find((q) => !v.includes(q) && !(q === '"' && v.includes('\\')));
  if (!mark || /[\r\n]/.test(v)) throw new Error('That has characters an .env file can\'t hold.');
  return mark + v + mark;
}

/** The text of an .env file with these values in it: in their own lines, or at the end. */
export function withValues(text, values) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  for (const [name, value] of Object.entries(values)) {
    const line = `${name}=${quoted(value)}`;
    const at = lines.findIndex((l) => new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`).test(l));
    if (at >= 0) lines[at] = line;
    else lines.splice(lines.at(-1) === '' ? -1 : lines.length, 0, line);
  }
  return lines.join(eol);
}

/** Put values in .env, and in this program's own settings, so they count at once. */
export async function saveEnv(values, path = join(root, '.env')) {
  if (!existsSync(path)) await copyFile(join(root, '.env.example'), path);
  await writeFile(`${path}.new`, withValues(await readFile(path, 'utf8'), values), { mode: 0o600 });
  await rename(`${path}.new`, path);
  Object.assign(process.env, values);
}
