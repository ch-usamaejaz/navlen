// Reading Gmail, with a pretend mail server on this computer: nothing here reaches the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { ImapFlow } from 'imapflow';
import { useMailbox } from '../src/gmail.js';

const letter = (n) => `Subject: Letter ${n}\r\n\r\nHello ${n}\r\n`;
const mail = (n) => `* ${n} FETCH (UID ${n} BODY[] {${letter(n).length}}\r\n${letter(n)})\r\n`;
const threeLetters = (socket, tag) => socket.write(`${mail(1)}${mail(2)}${mail(3)}${tag} OK done\r\n`);

/** Runs `work` in a mailbox on that server, which answers a search or a download with `send`. */
async function inMailbox(work, send = threeLetters) {
  const server = createServer((socket) => {
    socket.on('error', () => {});
    socket.write('* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] ready\r\n');
    socket.on('data', (data) => {
      for (const line of data.toString().split('\r\n').filter(Boolean)) {
        const [tag, ...words] = line.split(' ');
        const command = words.filter((w) => w !== 'UID')[0]?.toUpperCase();
        if (command === 'FETCH' || command === 'SEARCH') { send(socket, tag); return; }
        if (command === 'LOGOUT') { socket.end(`* BYE\r\n${tag} OK bye\r\n`); return; }
        if (command === 'CAPABILITY') socket.write('* CAPABILITY IMAP4rev1\r\n');
        if (command === 'LIST') socket.write('* LIST () "/" "INBOX"\r\n');
        if (command === 'EXAMINE') socket.write('* 3 EXISTS\r\n* FLAGS (\\Seen)\r\n* OK [UIDVALIDITY 1] ok\r\n* OK [UIDNEXT 4] ok\r\n');
        socket.write(`${tag} OK ${command === 'EXAMINE' ? '[READ-ONLY] ' : ''}done\r\n`);
      }
    });
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const client = new ImapFlow({
    host: '127.0.0.1', port: server.address().port, secure: false, doSTARTTLS: false, auth: { user: 'sam', pass: 'x' }, logger: false,
  });
  try { return await useMailbox(client, 'INBOX', work); } finally { server.close(); }
}

async function download(client) {
  const out = [];
  for await (const message of client.fetch('1:*', { uid: true, source: true })) out.push(message.source.toString());
  return out;
}

test('gmail: hands over what is in the mailbox', async () => {
  assert.deepEqual(await inMailbox(download), [letter(1), letter(2), letter(3)]);
});

const search = (client) => client.search({ from: 'sam@example.com' }, { uid: true });

test('gmail: hands over what a search finds', async () => {
  assert.deepEqual(await inMailbox(search, (socket, tag) => socket.write(`* SEARCH 1 3\r\n${tag} OK done\r\n`)), [1, 3]);
});

test('gmail: a connection that breaks off is an error, not the end of the program or half the mail', async () => {
  await assert.rejects(inMailbox(download, (socket) => socket.write(mail(1), () => socket.resetAndDestroy())), /^Error: The connection to Gmail broke off \(.+\)$/);
  await assert.rejects(inMailbox(download, (socket) => socket.end(mail(1) + mail(2))), /^Error: The connection to Gmail broke off/);
  await assert.rejects(inMailbox(search, (socket) => socket.resetAndDestroy()), /^Error: The connection to Gmail broke off \(.+\)$/);
  await assert.rejects(inMailbox(search, (socket) => socket.end()), /^Error: The connection to Gmail broke off/);
});

test('gmail: an error of the work itself stays what it is', async () => {
  await assert.rejects(inMailbox(async () => { throw new Error('the database is away'); }), /^Error: the database is away$/);
});
