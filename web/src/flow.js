// The flow in words: what each stage means, whose turn it is there and what comes next. The map, a job's
// panel and "How it works" all take their words from here, so they can't disagree. Pure functions, so
// they can be tested without a page.
//
// `gmail` says whether the hourly Gmail check works. Without it nobody watches for replies, and
// nothing here claims so.

/** The whole flow, one sentence or two per stage: [{ key, who, text }]. */
export function howItWorks({ gmail = true, daily = true, free = false, visa = false } = {}) {
  return [
    {
      key: 'found', who: 'Navlen',
      text: `${daily ? 'Once a day, or when you press Run now,' : 'When you press Run now,'} it reads the new postings, drops what you've ruled out or what is no longer open${visa ? ', looks up which employers can sponsor a visa' : ''} and scores the rest against your resume.${free ? " It runs on Google's free AI quota." : ''}`,
    },
    {
      key: 'ready', who: 'You',
      text: "The best ones come with a letter and a resume written for that job. Check them, then send them on the employer's site.",
    },
    {
      key: 'applied', who: 'Navlen',
      text: gmail
        ? "It watches your Gmail for the answer, and reminds you when it's time to follow up."
        : "It reminds you when it's time to follow up. Connect your Gmail, and it watches for the answer too.",
    },
    {
      key: 'interviewing', who: 'You',
      text: 'Talk to them. Navlen writes the questions they may ask, with answers from your own experience.',
    },
    { key: 'offer', who: 'You', text: 'The decision is yours.' },
    { key: 'closed', who: '', text: 'They said no or never answered, or you skipped it.' },
  ];
}

/**
 * What there is to know about a job besides its buttons, or nothing. `quick` is a job that only had the
 * first look, `needsText` one that can't get more than that before you paste its text, and `gone` one that
 * is no longer open.
 */
export function nextStep(stage, { quick = false, needsText = false, skipped = false, unanswered = false, gone = false } = {}) {
  switch (stage) {
    case 'found':
    case 'ready':
      if (gone) return "They took the posting down, so it isn't on today's route.";
      if (needsText) return 'This one came with only the start of its posting, or none of it. If it sounds right, copy the text of the posting and paste it below to have it scored in full.';
      return stage === 'found' && quick ? 'Navlen has only had a quick look at this one.' : '';
    case 'closed':
      if (skipped) return gone ? 'They took the posting down, so this one is skipped.' : 'You skipped this one.';
      return unanswered ? 'They never answered this one.' : 'They said no to this one.';
    default:
      return '';
  }
}
