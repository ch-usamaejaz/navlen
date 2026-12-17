// Downloads the official lists of visa sponsors now and looks up every job's employer on them. The
// daily run does this by itself: the UK's, the Dutch and the Irish list weekly, the others monthly.
//   npm run refresh:sponsor-lists
import { closeDb } from '../src/db.js';
import { matchSponsors, refreshSponsorLists, sponsorLists } from '../src/sponsors.js';

if (!(await sponsorLists()).length) console.log('Your profile says you need no visa to work abroad, so there is nothing to look up.');
const failed = await refreshSponsorLists({ all: true, log: console.log });
const { jobs, found } = await matchSponsors();
console.log(`Looked up the employer of ${jobs} jobs. It's on a list for ${found}.`);
await closeDb();
if (failed.length) process.exit(1);
