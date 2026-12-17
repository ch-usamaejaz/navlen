// The short message to send when nobody has answered. A template, so it costs no AI call; you can change
// it before you copy it. Pure functions, so they can be tested without a page.
import { daysUntil } from './format.js';

/** Why you are writing again: { subject, text }. `to` is a person you know there, or nobody. */
export function followUpMessage({ job, to = null, name = '', now = new Date() }) {
  const first = (to?.name ?? '').split(' ')[0];
  const hello = first ? `Hi ${first},` : job.company ? `Hello ${job.company} team,` : 'Hello,';
  const days = job.statusUpdatedAt ? -daysUntil(job.statusUpdatedAt, now) : null;
  const sent = days == null || days < 1 ? 'recently' : `on ${new Date(job.statusUpdatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
  const talking = (job.applicationStatus ?? job.status) !== 'applied';
  return {
    subject: talking ? `${job.title}: what comes next` : `My application for ${job.title}`,
    text: [
      hello,
      talking
        ? `Thank you again for the time you took to talk about the ${job.title} role. I'm still very interested in it. Can you tell me what comes next, and when?`
        : `I applied for the ${job.title} role ${sent}, and I'm still very interested in it. Is there any news on your side? I'm glad to send anything else that would help.`,
      ['Kind regards,', name].filter(Boolean).join('\n'),
    ].join('\n\n'),
  };
}

/** A link that opens the message in your mail program. */
export const mailLink = (email, { subject, text }) => `mailto:${email ?? ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\n/g, '\r\n'))}`;
