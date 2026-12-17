// Your Gmail, read only, over IMAP with the app password in .env. The replies (src/inbox.js) and the job
// alerts (src/sources/linkedin-alerts.js and indeed-alerts.js) are read through here.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

/** Whether .env has a Gmail address and an app password. */
export const gmailReady = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

/** Opens a mailbox without marking anything as read, hands the client to `work` and logs out whatever happens. */
export const withMailbox = (work, mailbox = 'INBOX') => useMailbox(new ImapFlow({
  host: 'imap.gmail.com',
  port: 993,
  secure: true,
  auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
  logger: false,
}), mailbox, work);

/** What these addresses sent you in the last days: [{ html, text, date }]. */
export const mailsFrom = (senders, daysBack) => withMailbox(async (client) => {
  const since = new Date(Date.now() - daysBack * 24 * 3600 * 1000);
  const out = [];
  for (const from of senders) {
    const found = await client.search({ from, since }, { uid: true });
    if (!found?.length) continue;
    for await (const message of client.fetch(found, { envelope: true, source: true }, { uid: true })) {
      const { html, text, date } = await simpleParser(message.source, { skipImageLinks: true });
      out.push({ html, text, date: date ?? message.envelope?.date });
    }
  }
  return out;
});

/** The same with a client of your own (the tests have a pretend mail server). */
export async function useMailbox(client, mailbox, work) {
  let lost = null;
  // Without a listener, a connection that drops would end the whole program, a daily run included.
  client.on('error', (e) => { lost ??= e; });
  try {
    await client.connect();
  } catch (e) {
    if (e.authenticationFailed) throw new Error('Gmail refused the login: check GMAIL_USER and GMAIL_APP_PASSWORD in .env');
    throw e;
  }
  const connected = () => client.usable && !lost;
  try {
    await client.mailboxOpen(mailbox, { readOnly: true });
    const result = await work(client);
    // A search that was cut short looks like one that found nothing, so its result doesn't count.
    if (connected()) return result;
  } catch (e) {
    if (connected()) throw e;
    lost ??= e;
  } finally {
    await client.logout().catch(() => {});
  }
  throw new Error(`The connection to Gmail broke off${lost ? ` (${lost.message})` : ''}`);
}
