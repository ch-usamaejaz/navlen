// Keeps calls inside a limit per minute. Each model has a line; a call waits in it until it fits.
const MINUTE = 61_000; // a little over, because Google's clock isn't ours

export const realClock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

export function createPace(clock = realClock) {
  const lines = new Map(); // model → { sent: [{ at, tokens }], last }

  /** How long until a call of this size fits. */
  function wait(sent, tokens, { rpm, tpm }) {
    const now = clock.now();
    const recent = sent.filter((s) => now - s.at < MINUTE);
    sent.splice(0, sent.length, ...recent);
    if (!recent.length) return 0; // a call larger than the limit goes alone
    if (recent.length >= rpm) return recent[recent.length - rpm].at + MINUTE - now;
    let used = recent.reduce((n, s) => n + s.tokens, 0);
    if (used + tokens <= tpm) return 0;
    for (const s of recent) {
      used -= s.tokens;
      if (used + tokens <= tpm) return s.at + MINUTE - now;
    }
    return recent.at(-1).at + MINUTE - now;
  }

  /** Resolves when a call with this many tokens may go out to this model. First come, first served. */
  return function inTurn(model, tokens, limits) {
    if (!lines.has(model)) lines.set(model, { sent: [], last: Promise.resolve() });
    const line = lines.get(model);
    const turn = line.last.then(async () => {
      for (let ms = wait(line.sent, tokens, limits); ms > 0; ms = wait(line.sent, tokens, limits)) await clock.sleep(ms);
      line.sent.push({ at: clock.now(), tokens });
    });
    line.last = turn;
    return turn;
  };
}
